import type { TrackingMode, HealthStatus, ActiveUnitInstance } from './types.ts';
import { addBusinessDays, businessDate, businessDateDiff, isValidBusinessDate, parseBusinessDate } from './date.ts';

/**
 * Safely parse activeUnitsData JSON string or array into ActiveUnitInstance[].
 */
export function parseActiveUnitsData(raw: ActiveUnitInstance[] | string | null | undefined): ActiveUnitInstance[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Add months to a YYYY-MM-DD business date while clamping to month-end
 * (e.g. 2026-01-31 + 1 month => 2026-02-28).
 */
export function addBusinessMonths(value: string, months: number): string {
  const start = parseBusinessDate(value);
  if (Number.isNaN(start.getTime())) return value;
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth() + months;
  const day = start.getUTCDate();
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDayOfMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const due = new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDayOfMonth)));
  return due.toISOString().slice(0, 10);
}

/**
 * Calculates the next due date based on the item's tracking mode and start date.
 */
export function computeNextDueDate(item: {
  trackingMode: TrackingMode;
  startDate: string;
  cycleDays?: number | null;
  paoMonths?: number | null;
  expiryDate?: string | null;
  warrantyDate?: string | null;
  initialQuantity?: number | null;
  dailyUsage?: number | null;
}): string {
  const start = parseBusinessDate(item.startDate);

  if (Number.isNaN(start.getTime())) {
    return isValidBusinessDate(item.expiryDate)
      ? item.expiryDate
      : isValidBusinessDate(item.warrantyDate)
        ? item.warrantyDate
        : item.startDate;
  }

  switch (item.trackingMode) {
    case 'cycle': {
      const days = item.cycleDays || 90;
      return addBusinessDays(item.startDate, days);
    }
    case 'quantity': {
      const initQty = item.initialQuantity || 60;
      const rate = Math.max(0.01, item.dailyUsage || 1);
      const days = item.cycleDays || Math.ceil(initQty / rate);
      return addBusinessDays(item.startDate, days);
    }
    case 'pao': {
      const months = item.paoMonths || 6;
      return addBusinessMonths(item.startDate, months);
    }
    case 'expiry': {
      return item.expiryDate || item.startDate;
    }
    case 'warranty': {
      return item.warrantyDate || item.startDate;
    }
    default:
      return item.startDate;
  }
}

/**
 * Computes health status and remaining days for each individual active unit instance.
 */
export function computeActiveUnitsStatus(
  item: {
    startDate?: string;
    trackingMode: TrackingMode;
    cycleDays?: number | null;
    paoMonths?: number | null;
    expiryDate?: string | null;
    warrantyDate?: string | null;
    initialQuantity?: number | null;
    currentQuantity?: number | null;
    dailyUsage?: number | null;
    quantityUnit?: string | null;
    backupStock: number;
    minStockAlert?: number;
    isStored?: boolean | null;
    snoozeUntil?: string | null;
    activeUnitsData?: ActiveUnitInstance[] | string | null;
    updatedAt?: string | null;
    quantityUpdatedAt?: string | null;
  },
  referenceDate: Date = new Date()
): ActiveUnitInstance[] {
  const units = parseActiveUnitsData(item.activeUnitsData);

  if (units.length === 0) {
    return [];
  }

  const todayStr = businessDate(referenceDate);

  return units.map((u, idx) => {
    const unitStartDate = u.startDate || item.startDate || todayStr;
    const unitStatus = computeItemStatus(
      {
        ...item,
        startDate: unitStartDate,
        activeUnitsData: null,
      },
      referenceDate
    );

    return {
      id: u.id || `u-${idx + 1}`,
      label: u.label || `位置 ${idx + 1}`,
      startDate: unitStartDate,
      nextDueDate: unitStatus.nextDueDate,
      totalDays: unitStatus.totalDays,
      elapsedDays: unitStatus.elapsedDays,
      daysUntilStart: unitStatus.daysUntilStart,
      remainingDays: unitStatus.remainingDays,
      percentageRemaining: unitStatus.percentageRemaining,
      remainingQuantity: unitStatus.remainingQuantity,
      healthStatus: unitStatus.healthStatus,
    };
  });
}

/**
 * Computes health status, remaining days, and percentage of lifespan left.
 */
export function computeItemStatus(
  item: {
    startDate: string;
    trackingMode: TrackingMode;
    cycleDays?: number | null;
    paoMonths?: number | null;
    expiryDate?: string | null;
    warrantyDate?: string | null;
    initialQuantity?: number | null;
    currentQuantity?: number | null;
    dailyUsage?: number | null;
    quantityUnit?: string | null;
    activeUnits?: number | null;
    activeUnitsData?: ActiveUnitInstance[] | string | null;
    backupStock: number;
    minStockAlert?: number;
    isStored?: boolean | null;
    snoozeUntil?: string | null;
    updatedAt?: string | null;
    quantityUpdatedAt?: string | null;
  },
  referenceDate: Date = new Date()
): {
  nextDueDate: string;
  totalDays: number;
  elapsedDays: number;
  daysUntilStart: number;
  remainingDays: number;
  percentageRemaining: number;
  remainingQuantity?: number | null;
  healthStatus: HealthStatus;
  needsRestock: boolean;
} {
  const refDateStr = businessDate(referenceDate);
  const rawElapsed = businessDateDiff(item.startDate, refDateStr);
  const isFuture = rawElapsed < 0;
  let daysUntilStart = isFuture ? Math.abs(rawElapsed) : 0;
  let elapsedDays = Math.max(0, rawElapsed);

  let nextDueDate = computeNextDueDate(item);
  let totalDays = Math.max(1, businessDateDiff(item.startDate, nextDueDate));
  let remainingDays = businessDateDiff(refDateStr, nextDueDate);
  let remainingQuantity: number | null = null;

  if (item.trackingMode === 'quantity') {
    const initQty = item.initialQuantity || 60;
    const rate = Math.max(0.01, item.dailyUsage || 1);
    totalDays = Math.max(1, Math.ceil(initQty / rate));

    if (isFuture) {
      // Future start date: bottle is unopened/pending, full capacity
      remainingQuantity = initQty;
      remainingDays = totalDays + daysUntilStart;
      nextDueDate = addBusinessDays(item.startDate, totalDays);
    } else {
      // Started: Auto-consume based on elapsed days!
      // In AfterBuy, consumables automatically deplete with calendar time.
      const autoConsumed = elapsedDays * rate;
      const autoRemaining = Math.max(0, initQty - autoConsumed);

      if (item.currentQuantity !== null && item.currentQuantity !== undefined && (item.quantityUpdatedAt || item.currentQuantity < initQty)) {
        // If currentQuantity was manually adjusted or calibrated at a certain date:
        // Prioritize quantityUpdatedAt (which only changes when quantity is calibrated or consumed).
        // Fall back to updatedAt only when quantityUpdatedAt is not available.
        const calibrationTimestamp = item.quantityUpdatedAt || item.updatedAt;
        let daysSinceUpdate = 0;
        if (calibrationTimestamp) {
          try {
            const updateDateStr = businessDate(new Date(calibrationTimestamp));
            const updateElapsed = businessDateDiff(item.startDate, updateDateStr);
            if (updateElapsed >= 0) {
              daysSinceUpdate = Math.max(0, businessDateDiff(updateDateStr, refDateStr));
            } else {
              // Calibration timestamp predates startDate (stale timestamp from previous replacement cycle)
              daysSinceUpdate = -1;
            }
          } catch {
            daysSinceUpdate = 0;
          }
        }

        if (daysSinceUpdate === -1) {
          // Stale calibration predates startDate: fallback to autoRemaining from new startDate
          remainingQuantity = Math.round(autoRemaining * 10) / 10;
        } else {
          const consumedSinceUpdate = daysSinceUpdate * rate;
          const remainingFromUpdate = Math.max(0, Math.round((item.currentQuantity - consumedSinceUpdate) * 10) / 10);

          if (item.quantityUpdatedAt) {
            // Explicit calibration timestamp exists: user's manual correction (including upward) is authoritative
            remainingQuantity = remainingFromUpdate;
          } else {
            // Legacy item without dedicated calibration timestamp:
            // Bound by autoRemaining so generic historical updatedAt doesn't inflate stock.
            remainingQuantity = Math.min(remainingFromUpdate, Math.round(autoRemaining * 10) / 10);
          }
        }
      } else {
        remainingQuantity = Math.round(autoRemaining * 10) / 10;
      }

      remainingDays = Math.ceil(remainingQuantity / rate);
      nextDueDate = addBusinessDays(refDateStr, remainingDays);
    }
  } else if (isFuture && (item.trackingMode === 'cycle' || item.trackingMode === 'pao')) {
    remainingDays = totalDays + daysUntilStart;
    nextDueDate = addBusinessDays(item.startDate, totalDays);
  }

  let percentageRemaining = Math.max(0, Math.min(100, Math.round((remainingDays / totalDays) * 100)));
  if (item.trackingMode === 'quantity' && remainingQuantity !== null) {
    const initQty = item.initialQuantity || 60;
    if (initQty > 0) {
      percentageRemaining = Math.max(0, Math.min(100, Math.round((remainingQuantity / initQty) * 100)));
    }
  }

  let healthStatus: HealthStatus = 'healthy';
  if (isFuture) {
    // Scheduled for future activation
    healthStatus = 'healthy';
    percentageRemaining = 100;
  } else if (item.isStored && item.trackingMode !== 'expiry' && item.trackingMode !== 'warranty') {
    healthStatus = 'stored';
    percentageRemaining = 100;
  } else if (item.snoozeUntil && item.snoozeUntil > refDateStr) {
    healthStatus = 'snoozed';
  } else if (remainingDays < 0 || (item.trackingMode === 'quantity' && remainingQuantity !== null && remainingQuantity <= 0)) {
    healthStatus = 'overdue';
    percentageRemaining = 0;
  } else if (remainingDays <= 7 || percentageRemaining <= 15) {
    healthStatus = 'due_soon';
  } else {
    healthStatus = 'healthy';
  }

  if (item.activeUnitsData && !item.isStored) {
    const computedUnits = computeActiveUnitsStatus(item, referenceDate);
    if (computedUnits.length > 0) {
      const sorted = [...computedUnits].sort((a, b) => (a.remainingDays ?? 0) - (b.remainingDays ?? 0));
      const mostUrgent = sorted[0];
      if (mostUrgent) {
        nextDueDate = mostUrgent.nextDueDate ?? nextDueDate;
        totalDays = mostUrgent.totalDays ?? totalDays;
        elapsedDays = mostUrgent.elapsedDays ?? elapsedDays;
        daysUntilStart = mostUrgent.daysUntilStart ?? daysUntilStart;
        remainingDays = mostUrgent.remainingDays ?? remainingDays;
        percentageRemaining = mostUrgent.percentageRemaining ?? percentageRemaining;
        healthStatus = mostUrgent.healthStatus ?? healthStatus;
        if (mostUrgent.remainingQuantity !== undefined) {
          remainingQuantity = mostUrgent.remainingQuantity;
        }
      }
    }
  }

  const minStock = item.minStockAlert ?? 1;
  const needsRestock = item.backupStock < minStock;

  return {
    nextDueDate,
    totalDays,
    elapsedDays,
    daysUntilStart,
    remainingDays,
    percentageRemaining,
    remainingQuantity,
    healthStatus,
    needsRestock,
  };
}

/**
 * Returns a human-friendly description of days remaining.
 */
export function formatRemainingDaysText(
  remainingDays: number,
  healthStatus?: HealthStatus,
  quantityMeta?: { remainingQuantity?: number | null; quantityUnit?: string | null; daysUntilStart?: number }
): { text: string; color: string; badge: string; dot: string } {
  const daysUntilStart = quantityMeta?.daysUntilStart ?? 0;
  const hasRemainingQty = quantityMeta?.remainingQuantity !== null && quantityMeta?.remainingQuantity !== undefined;
  const qtyText = hasRemainingQty
    ? `${quantityMeta.remainingQuantity} ${quantityMeta.quantityUnit || '個'}`
    : '';

  if (daysUntilStart > 0) {
    return {
      text: hasRemainingQty ? `${qtyText}（距啟用 ${daysUntilStart} 天）` : `距啟用 ${daysUntilStart} 天`,
      color: 'text-[#17324D] dark:text-[#FFD166] font-semibold',
      badge: 'bg-[#17324D]/10 text-[#17324D] border-[#17324D]/25 dark:bg-[#FFD166]/15 dark:text-[#FFD166] dark:border-[#FFD166]/30',
      dot: 'bg-[#17324D] dark:bg-[#FFD166]',
    };
  }

  if (healthStatus === 'stored') {
    return {
      text: '存放中（未拆封）',
      color: 'text-[var(--app-muted)]',
      badge: 'bg-[var(--app-surface-subtle)] text-[var(--app-muted)] border-[var(--app-border)]',
      dot: 'bg-[#655A43] dark:bg-[#ADA082]',
    };
  }
  if (healthStatus === 'snoozed') {
    return {
      text: '延後提醒中',
      color: 'text-[#17324D] dark:text-[#8AB4F8]',
      badge: 'bg-[#17324D]/10 text-[#17324D] border-[#17324D]/25 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60',
      dot: 'bg-[#17324D] dark:bg-sky-400',
    };
  }
  // Depleted quantity items should explicitly indicate they are used up
  if (hasRemainingQty && quantityMeta.remainingQuantity! <= 0) {
    return {
      text: `已用盡（需開新備品）`,
      color: 'text-rose-700 dark:text-rose-400 font-semibold',
      badge: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
      dot: 'bg-rose-500',
    };
  }
  if (remainingDays < 0) {
    const days = Math.abs(remainingDays);
    return {
      text: hasRemainingQty ? `剩 ${qtyText}（已過期）` : `已過期 ${days} 天`,
      color: 'text-rose-700 dark:text-rose-400 font-semibold',
      badge: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
      dot: 'bg-rose-500',
    };
  }
  if (remainingDays === 0) {
    return {
      text: hasRemainingQty ? `剩 ${qtyText}（今日用盡）` : '今天該換',
      color: 'text-[#A9471D] dark:text-amber-300 font-bold',
      badge: 'bg-[#A9471D]/12 text-[#A9471D] border-[#A9471D]/30 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60 font-semibold',
      dot: 'bg-[#A9471D] dark:bg-amber-400',
    };
  }
  if (remainingDays <= 7) {
    return {
      text: hasRemainingQty ? `剩 ${qtyText}（約 ${remainingDays} 天）` : `剩餘 ${remainingDays} 天`,
      color: 'text-[#A9471D] dark:text-amber-300 font-semibold',
      badge: 'bg-[#A9471D]/12 text-[#A9471D] border-[#A9471D]/30 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      dot: 'bg-[#A9471D] dark:bg-amber-400',
    };
  }
  return {
    text: hasRemainingQty ? `剩 ${qtyText}（約 ${remainingDays} 天）` : `剩餘 ${remainingDays} 天`,
    color: 'text-emerald-700 dark:text-emerald-400',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
    dot: 'bg-emerald-500',
  };
}
