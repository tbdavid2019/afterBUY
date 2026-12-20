import { and, eq, gte, inArray, isNull, or } from 'drizzle-orm';
import { items, stockMembers, stocks } from '../db/index.ts';
import { computeActiveUnitsStatus, computeItemStatus, parseActiveUnitsData } from '../../shared/lifecycle.ts';
import { isValidBusinessDate } from '../../shared/date.ts';
import type { ActiveUnitInstance, ItemCategory, StockRole, TrackingMode } from '../../shared/types.ts';

export const MAX_ACTIVE_UNITS = 30;
export const MAX_BATCH_ITEMS = 100;

export interface StockMeta {
  id: string;
  name: string;
  icon: string;
  role: StockRole;
}

export interface AccessResult {
  item: any | null;
  role?: StockRole;
  error?: string;
  status: number;
}

/**
 * Fetch all active (non-deleted) stocks a user belongs to.
 */
export async function getAccessibleStocksForUser(db: any, userId: string): Promise<{
  stockIds: string[];
  stockMetaMap: Map<string, StockMeta>;
  memberships: Array<{ stockId: string; role: string; stockName: string; stockIcon: string }>;
}> {
  const memberships = await (db as any)
    .select({
      stockId: stockMembers.stockId,
      role: stockMembers.role,
      stockName: stocks.name,
      stockIcon: stocks.icon,
    })
    .from(stockMembers)
    .innerJoin(stocks, eq(stockMembers.stockId, stocks.id))
    .where(and(eq(stockMembers.userId, userId), isNull(stocks.deletedAt)))
    .all();

  const stockMetaMap = new Map<string, StockMeta>();
  const stockIds: string[] = [];

  for (const m of memberships) {
    stockIds.push(m.stockId);
    stockMetaMap.set(m.stockId, {
      id: m.stockId,
      name: m.stockName,
      icon: m.stockIcon,
      role: m.role as StockRole,
    });
  }

  return { stockIds, stockMetaMap, memberships };
}

/**
 * Tenant-scoped SQL query for items accessible to a user.
 * Avoids full-table scans across all tenants.
 */
export async function getAccessibleItemsForUser(
  db: any,
  userId: string,
  accessibleStockIds: string[],
  options?: {
    stockId?: string;
    includeDeletedSince?: string;
  }
): Promise<any[]> {
  const deletedFilter = options?.includeDeletedSince
    ? or(isNull(items.deletedAt), gte(items.deletedAt, options.includeDeletedSince))
    : isNull(items.deletedAt);

  if (options?.stockId) {
    if (!accessibleStockIds.includes(options.stockId)) {
      return [];
    }
    return db
      .select()
      .from(items)
      .where(and(eq(items.stockId, options.stockId), deletedFilter))
      .all();
  }

  const ownershipFilter =
    accessibleStockIds.length > 0
      ? or(
          inArray(items.stockId, accessibleStockIds),
          and(isNull(items.stockId), eq(items.userId, userId))
        )
      : and(isNull(items.stockId), eq(items.userId, userId));

  return db
    .select()
    .from(items)
    .where(and(ownershipFilter, deletedFilter))
    .all();
}

/**
 * Strict RBAC access check for a single item.
 * Once an item belongs to a stock, membership in that stock is mandatory
 * (removed members immediately lose access, even if they originally created the item).
 */
export async function checkItemAccessStrict(
  db: any,
  itemId: string,
  userId: string,
  requiredAction: 'view' | 'edit' | 'delete' = 'view',
  scopedStockId?: string | null
): Promise<AccessResult> {
  const item = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), isNull(items.deletedAt)))
    .get();

  if (!item) {
    return { item: null, error: '找不到該物品或該物品已被刪除', status: 404 };
  }

  if (scopedStockId && item.stockId !== scopedStockId) {
    return { item: null, error: '無權限存取該空間的物品', status: 403 };
  }

  if (item.stockId) {
    const member = await db
      .select()
      .from(stockMembers)
      .where(and(eq(stockMembers.stockId, item.stockId), eq(stockMembers.userId, userId)))
      .get();

    if (!member) {
      return { item: null, error: '無權限存取此倉庫的物品', status: 403 };
    }

    const role = member.role as StockRole;
    if (requiredAction === 'edit' && role === 'viewer') {
      return { item: null, error: '僅檢視者角色無權編輯或更換此空間物品', status: 403 };
    }
    if (requiredAction === 'delete') {
      if (role === 'viewer') {
        return { item: null, error: '僅檢視者角色無權刪除此空間物品', status: 403 };
      }
      if (role === 'member' && item.createdByUserId !== userId && item.userId !== userId) {
        return { item: null, error: '一般成員僅能刪除自己建立的物品', status: 403 };
      }
    }

    return { item, role, status: 200 };
  }

  if (item.userId !== userId) {
    return { item: null, error: '無權限存取此物品', status: 403 };
  }

  return { item, role: 'owner', status: 200 };
}

/**
 * Normalize activeUnitsData payload, clamping count to MAX_ACTIVE_UNITS and
 * deriving the earliest valid startDate across instances.
 */
export function normalizeActiveUnitsPayload(
  raw: ActiveUnitInstance[] | string | null | undefined,
  fallbackStartDate: string,
  requestedCount?: number
): {
  activeUnits: number;
  activeUnitsDataJson: string | null;
  activeUnitsList: ActiveUnitInstance[] | null;
  earliestStartDate: string;
} {
  const parsed = parseActiveUnitsData(raw);
  if (parsed.length > 0) {
    const bounded = parsed.slice(0, MAX_ACTIVE_UNITS).map((u, idx) => ({
      id: typeof u.id === 'string' && u.id.trim() ? u.id.trim() : `u-${crypto.randomUUID().slice(0, 8)}`,
      label: typeof u.label === 'string' && u.label.trim() ? u.label.trim() : `位置 ${idx + 1}`,
      startDate: isValidBusinessDate(u.startDate) ? u.startDate : fallbackStartDate,
    }));
    const sortedDates = bounded.map((u) => u.startDate).sort();
    return {
      activeUnits: bounded.length,
      activeUnitsDataJson: JSON.stringify(bounded),
      activeUnitsList: bounded,
      earliestStartDate: sortedDates[0] || fallbackStartDate,
    };
  }

  const count = requestedCount
    ? Math.min(MAX_ACTIVE_UNITS, Math.max(1, Math.floor(Number(requestedCount) || 1)))
    : 1;

  if (count > 1) {
    const generated = Array.from({ length: count }, (_, idx) => ({
      id: `u-${crypto.randomUUID().slice(0, 8)}`,
      label: `位置 ${idx + 1}`,
      startDate: fallbackStartDate,
    }));
    return {
      activeUnits: count,
      activeUnitsDataJson: JSON.stringify(generated),
      activeUnitsList: generated,
      earliestStartDate: fallbackStartDate,
    };
  }

  return {
    activeUnits: 1,
    activeUnitsDataJson: null,
    activeUnitsList: null,
    earliestStartDate: fallbackStartDate,
  };
}

/**
 * Update the targeted unit (or earliest/most overdue unit if omitted) to todayStr
 * and compute the resulting earliest startDate.
 */
export function applyUnitReplacement(
  rawUnitsData: ActiveUnitInstance[] | string | null | undefined,
  unitId: string | undefined,
  todayStr: string
): {
  replacedUnitLabel: string | null;
  isMultiUnit: boolean;
  units: ActiveUnitInstance[];
  updatedUnitsDataJson: string | null;
  newStartDate: string;
} {
  const existingUnits = parseActiveUnitsData(rawUnitsData).map((u) => ({ ...u }));
  if (existingUnits.length === 0) {
    return {
      replacedUnitLabel: null,
      isMultiUnit: false,
      units: [],
      updatedUnitsDataJson: null,
      newStartDate: todayStr,
    };
  }

  let targetIndex = -1;
  if (unitId) {
    targetIndex = existingUnits.findIndex((u) => u.id === unitId);
  }
  if (targetIndex === -1) {
    const sorted = existingUnits
      .map((u, i) => ({ u, i }))
      .sort((a, b) => (a.u.startDate || '').localeCompare(b.u.startDate || ''));
    targetIndex = sorted[0]?.i ?? 0;
  }

  const replacedUnitLabel = existingUnits[targetIndex]?.label ?? null;
  existingUnits[targetIndex] = {
    ...existingUnits[targetIndex],
    startDate: todayStr,
  };

  const sortedDates = existingUnits
    .map((u) => u.startDate)
    .filter(Boolean)
    .sort();

  return {
    replacedUnitLabel,
    isMultiUnit: existingUnits.length > 1,
    units: existingUnits,
    updatedUnitsDataJson: JSON.stringify(existingUnits),
    newStartDate: sortedDates[0] || todayStr,
  };
}

/**
 * Compute enriched item fields (activeUnitsData statuses + top-level lifecycle status).
 */
export function computeEnrichedItem(item: any, now: Date, stockMeta?: StockMeta) {
  const rawUnits = parseActiveUnitsData(item.activeUnitsData);
  const statusInput = {
    startDate: item.startDate,
    trackingMode: item.trackingMode as TrackingMode,
    cycleDays: item.cycleDays,
    paoMonths: item.paoMonths,
    expiryDate: item.expiryDate,
    warrantyDate: item.warrantyDate,
    initialQuantity: item.initialQuantity,
    currentQuantity: item.currentQuantity,
    dailyUsage: item.dailyUsage,
    quantityUnit: item.quantityUnit,
    activeUnits: item.activeUnits,
    backupStock: item.backupStock,
    minStockAlert: item.minStockAlert,
    isStored: Boolean(item.isStored),
    snoozeUntil: item.snoozeUntil,
    updatedAt: item.updatedAt,
    quantityUpdatedAt: item.quantityUpdatedAt,
  };

  const computedUnits =
    rawUnits.length > 0
      ? computeActiveUnitsStatus({ ...statusInput, activeUnitsData: rawUnits }, now)
      : null;

  const status = computeItemStatus(
    { ...statusInput, activeUnitsData: computedUnits },
    now
  );

  return {
    ...item,
    stockName: stockMeta?.name || '甜蜜的家',
    stockIcon: stockMeta?.icon || '🏠',
    category: item.category as ItemCategory,
    trackingMode: item.trackingMode as TrackingMode,
    activeUnitsData: computedUnits,
    isStored: Boolean(item.isStored),
    ...status,
  };
}

/**
 * Execute multiple Drizzle mutations atomically via D1 batch when available,
 * or invoke each builder's .run() in sequence for better-sqlite3 / local drivers.
 */
export async function runAtomicBatch(db: any, statements: any[]): Promise<void> {
  if (statements.length === 0) return;
  if (typeof db.batch === 'function') {
    await db.batch(statements);
    return;
  }
  const execAll = () => {
    for (const stmt of statements) {
      if (stmt && typeof stmt.run === 'function') {
        stmt.run();
      } else {
        throw new Error('Unsupported non-executable statement in runAtomicBatch fallback');
      }
    }
  };
  if (db.$client && typeof db.$client.transaction === 'function') {
    db.$client.transaction(execAll)();
    return;
  }
  for (const stmt of statements) {
    if (stmt && typeof stmt.run === 'function') {
      await stmt.run();
    } else {
      await stmt;
    }
  }
}
