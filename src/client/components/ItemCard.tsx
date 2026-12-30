import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  RotateCcw,
  Plus,
  Minus,
  MoreVertical,
  Package,
  History,
  Trash2,
  Edit2,
  Clock,
  Check,
  Moon,
  MapPin,
  Play,
} from 'lucide-react';
import { ItemResponse, ActiveUnitInstance } from '../../shared/types.ts';
import { CATEGORIES } from '../utils/category.ts';
import { formatRemainingDaysText } from '../../shared/lifecycle.ts';
import { CategoryIcon } from './CategoryIcon.tsx';
import { ItemBrandBadge } from './ItemBrandBadge.tsx';
import { CircularProgressRing } from './CircularProgressRing.tsx';
import { DEMO_ITEM_IDS } from '../utils/guestStorage.ts';
import { useSwipeGesture } from '../hooks/useSwipeGesture.ts';

interface ItemCardProps {
  item: ItemResponse;
  onReplace: (id: string, unitId?: string) => void | Promise<void>;
  onAdjustStock: (id: string, delta: number) => void | Promise<void>;
  onEdit: (item: ItemResponse) => void;
  onDelete: (id: string) => boolean | Promise<boolean | void> | void;
  onViewHistory: (item: ItemResponse) => void;
  onStartUsing?: (id: string) => void | Promise<void>;
  onSnooze?: (id: string, days: number) => void | Promise<void>;
  onConsume?: (id: string, amount: number) => void | Promise<void>;
  selectable?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (id: string) => void;
  viewMode?: 'grid' | 'list';
  isCompact?: boolean;
  showStockName?: boolean;
}

export const ItemCard: React.FC<ItemCardProps> = ({
  item,
  onReplace,
  onAdjustStock,
  onEdit,
  onDelete,
  onViewHistory,
  onStartUsing,
  onSnooze,
  onConsume,
  selectable,
  isSelected,
  onToggleSelect,
  viewMode = 'list',
  isCompact = false,
  showStockName = false,
}) => {
  const [showMenu, setShowMenu] = useState(false);
  const [showSnoozeMenu, setShowSnoozeMenu] = useState(false);

  useEffect(() => {
    if (!showMenu && !showSnoozeMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowMenu(false);
        setShowSnoozeMenu(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showMenu, showSnoozeMenu]);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [expandedDetails, setExpandedDetails] = useState(false);
  const lastUnitContextMenu = useRef<{ id: string; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const categoryMeta = CATEGORIES[item.category] || CATEGORIES.general;
  const statusInfo = formatRemainingDaysText(
    item.remainingDays,
    item.healthStatus,
    {
      remainingQuantity: item.remainingQuantity,
      quantityUnit: item.quantityUnit,
      daysUntilStart: item.daysUntilStart,
    }
  );
  const isStored = item.isStored || item.healthStatus === 'stored';
  const isQuantityMode = item.trackingMode === 'quantity';
  const dateOnly = item.trackingMode === 'expiry' || item.trackingMode === 'warranty';

  const activeUnitsList: ActiveUnitInstance[] = useMemo(() => {
    if (Array.isArray(item.activeUnitsData)) return item.activeUnitsData;
    if (typeof item.activeUnitsData === 'string' && item.activeUnitsData.trim()) {
      try {
        const parsed = JSON.parse(item.activeUnitsData);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // ignore
      }
    }
    return [];
  }, [item.activeUnitsData]);

  const hasMultiUnits = activeUnitsList.length > 1;

  const runAction = async (action: () => any, successMessage?: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await action();
      if (successMessage) setFeedback(successMessage);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : '操作失敗，請稍後重試');
    } finally {
      setBusy(false);
      window.setTimeout(() => setFeedback(null), 2200);
    }
  };

  const swipe = useSwipeGesture({
    disabled: Boolean(selectable || busy || showMenu || showSnoozeMenu),
    onSwipe(direction) {
      if (direction === 'left') setShowMenu(true);
      if (direction === 'right' && !isStored && !dateOnly) void runAction(() => onReplace(item.id));
    },
  });
  const swipeStyle = { touchAction: 'pan-y pinch-zoom', transform: swipe.offset ? `translateX(${swipe.offset}px)` : undefined };
  const swipeHint = swipe.offset !== 0 && <span className="absolute top-2 left-3 right-3 ui-meta text-[var(--app-accent-strong)] bg-[var(--app-surface)] rounded-lg px-2 py-1 pointer-events-none z-10">{swipe.offset < 0 ? '繼續左滑，更多操作' : (isStored || dateOnly ? '此物品不適用今天已換' : '繼續右滑，今天已換')}</span>;

  const progressColor = item.healthStatus === 'overdue'
    ? 'bg-rose-500'
    : item.healthStatus === 'due_soon'
      ? 'bg-amber-500'
      : 'bg-emerald-500';

  const frequencyTag = isQuantityMode
    ? '每日扣減'
    : item.trackingMode === 'cycle'
      ? `${item.cycleDays || 90} 天週期`
      : item.trackingMode === 'pao'
        ? `${item.paoMonths || 6} 月開封`
        : item.trackingMode === 'warranty'
          ? '原廠保固'
          : '有效期限';

  const renderActiveUnit = (unit: ActiveUnitInstance, compact = false) => {
    const remainingDays = unit.remainingDays ?? 0;
    const remainingText = remainingDays < 0
      ? `已逾期 ${Math.abs(remainingDays)} 天`
      : remainingDays === 0 ? '今日該換' : `剩 ${remainingDays} 天`;
    const dotClass = remainingDays < 0
      ? 'bg-rose-500'
      : remainingDays <= 7
        ? 'bg-amber-500'
        : 'bg-emerald-500';
    const statusClass = remainingDays < 0
      ? 'text-rose-600 dark:text-rose-400'
      : remainingDays <= 7
        ? 'text-[#A9471D] dark:text-amber-300'
        : 'text-emerald-700 dark:text-emerald-300';

    return (
      <div
        key={unit.id}
        className={`flex items-center justify-between gap-3 ${
          compact
            ? 'rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)]/50 px-2.5 py-2'
            : 'px-4 py-2.5 md:pl-14 hover:bg-[var(--app-surface-subtle)]/50 transition-colors'
        }`}
      >
        <div className="min-w-0 flex items-center gap-2.5">
          <span className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`} />
          <div className="min-w-0">
            <div className="text-sm font-medium text-[var(--app-text)] truncate">{unit.label}</div>
            <div className="text-xs text-[var(--app-muted)] tabular-nums flex flex-wrap items-center gap-x-2">
              <span className={`font-semibold ${statusClass}`}>{remainingText}</span>
              <span>已用 {unit.elapsedDays ?? 0} 天</span>
              {!compact && <span>{unit.startDate} 啟用</span>}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            void runAction(() => onReplace(item.id, unit.id), `已換新【${unit.label}】`);
          }}
          className="shrink-0 px-2.5 py-1 text-xs font-semibold rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] text-[var(--app-text)] disabled:opacity-60 tactile-press"
        >
          換新
        </button>
      </div>
    );
  };

  // -------------------------------------------------------------
  // GRID VIEW (Uniform Card Grid)
  // -------------------------------------------------------------
  if (viewMode === 'grid') {
    return (
      <article
        {...swipe.handlers}
        style={swipeStyle}
        data-swipe-surface="item"
        onClick={selectable ? () => onToggleSelect?.(item.id) : undefined}
        className={`relative rounded-xl border overflow-hidden flex flex-col justify-between transition-all duration-200 ${
          isSelected
            ? 'bg-[var(--app-surface)] border-[var(--app-accent)] ring-2 ring-[var(--app-accent)]/30 shadow-md'
            : 'bg-[var(--app-surface)] border-[var(--app-border)] shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:shadow-md'
        } ${selectable ? 'cursor-pointer select-none' : ''}`}
      >
        {swipeHint}
        <div className="p-3.5 sm:p-4 flex-1 flex flex-col">
          {/* Top: Thumbnail + Tag + More Menu */}
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <ItemBrandBadge
              name={item.name}
              category={item.category}
              imageUrl={item.imageUrl}
              specModel={item.specModel}
              size="sm"
            />

            <div className="flex items-center gap-1 min-w-0 shrink-0">
              <span className="text-xs font-medium text-[var(--app-muted)] bg-[var(--app-surface-subtle)] px-2 py-0.5 rounded-md border border-[var(--app-border-subtle)] truncate max-w-[92px] sm:max-w-[120px]">
                {frequencyTag}
              </span>
              <div className="relative shrink-0">
                <button
                  type="button"
                  aria-label="更多操作"
                  onClick={(e) => { e.stopPropagation(); setShowMenu(!showMenu); }}
                  className="w-7 h-7 -mr-1 flex items-center justify-center rounded-lg text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)]"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
                {showMenu && (
                  <>
                    <button aria-label="關閉" className="fixed inset-0 z-20 cursor-default" onClick={() => setShowMenu(false)} />
                    <div className="absolute right-0 top-8 z-30 w-40 overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 shadow-lg popover-animate text-sm font-medium">
                      <button type="button" onClick={(e) => { e.stopPropagation(); setShowMenu(false); onEdit(item); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)]"><Edit2 className="w-4 h-4" />編輯內容</button>
                      <button type="button" onClick={(e) => { e.stopPropagation(); setShowMenu(false); onViewHistory(item); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)]"><History className="w-4 h-4 text-blue-500" />更換記錄</button>
                      <button type="button" onClick={(e) => { e.stopPropagation(); setShowMenu(false); void runAction(() => onDelete(item.id)); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"><Trash2 className="w-4 h-4" />刪除物品</button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Item Title */}
          <div className="mt-2.5 min-w-0">
            <h3 className="text-base font-bold text-[var(--app-text)] leading-snug tracking-tight line-clamp-2" title={item.name}>
              {item.name}
            </h3>
            {(DEMO_ITEM_IDS.has(item.id) || item.location) && (
              <div className="flex items-center gap-2 text-xs text-[var(--app-muted)] mt-1 truncate">
                {DEMO_ITEM_IDS.has(item.id) && <span>示範</span>}
                {item.location && (
                  <span className="flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">{item.location}</span>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Unified Metric Display */}
          <div className="mt-auto pt-3 border-t border-[var(--app-border)]">
            {isStored ? (
              <div className="flex items-center justify-between gap-1">
                <span className="text-sm font-semibold text-[var(--app-text)] whitespace-nowrap">未拆封</span>
                <span className="text-xs text-[var(--app-muted)] truncate">啟用後起算</span>
              </div>
            ) : isQuantityMode ? (
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-sm font-semibold text-[var(--app-text)] whitespace-nowrap tabular-nums">
                  剩 {item.remainingQuantity ?? 0} {item.quantityUnit || '顆'}
                </span>
                <span className="text-xs font-medium text-[var(--app-muted)] whitespace-nowrap tabular-nums">
                  約 {item.remainingDays} 天
                </span>
              </div>
            ) : dateOnly ? (
              <div className="flex items-baseline justify-between gap-1">
                <span className={`text-sm font-semibold whitespace-nowrap tabular-nums ${item.remainingDays < 0 ? 'text-rose-700 dark:text-rose-400' : item.remainingDays <= 30 ? 'text-[#A9471D] dark:text-amber-300' : 'text-[var(--app-text)]'}`}>
                  {item.remainingDays < 0 ? `逾期 ${Math.abs(item.remainingDays)} 天` : `剩餘 ${item.remainingDays} 天`}
                </span>
                <span className="text-xs font-medium text-[var(--app-muted)] whitespace-nowrap tabular-nums">
                  {item.nextDueDate.slice(5)}
                </span>
              </div>
            ) : item.daysUntilStart && item.daysUntilStart > 0 ? (
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-sm font-semibold text-[#17324D] dark:text-[#FFD166] whitespace-nowrap tabular-nums">
                  距啟用 {item.daysUntilStart} 天
                </span>
                <span className="text-xs font-medium text-[var(--app-muted)] whitespace-nowrap tabular-nums">
                  {item.startDate.slice(5)} 起
                </span>
              </div>
            ) : (
              <div className="flex items-baseline justify-between gap-1">
                <span className={`text-sm font-semibold whitespace-nowrap tabular-nums ${
                  item.healthStatus === 'overdue'
                    ? 'text-rose-600 dark:text-rose-400'
                    : item.healthStatus === 'due_soon'
                      ? 'text-[#A9471D] dark:text-amber-300'
                      : 'text-[var(--app-text)]'
                }`}>
                  {item.healthStatus === 'overdue'
                    ? `逾期 ${Math.abs(item.remainingDays)} 天`
                    : item.remainingDays === 0
                      ? '今天該換'
                      : `剩餘 ${item.remainingDays} 天`}
                </span>
                <span className="text-xs font-medium text-[var(--app-muted)] whitespace-nowrap tabular-nums">
                  已用 {item.elapsedDays ?? 0} 天
                </span>
              </div>
            )}

            {/* Slim Progress Bar */}
            {!dateOnly && !isStored && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--app-surface-subtle)]">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${progressColor}`}
                  style={{
                    width: item.healthStatus === 'overdue'
                      ? '100%'
                      : `${Math.max(6, Math.min(100, item.percentageRemaining ?? 100))}%`,
                  }}
                />
              </div>
            )}
          </div>

          {/* Multi-Unit List in Grid View */}
          {hasMultiUnits && !isStored && !dateOnly && (
            <div className="mt-2.5 pt-2 border-t border-[var(--app-border-subtle)] space-y-1.5">
              {isCompact && !expandedDetails ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedDetails(true);
                  }}
                  className="w-full flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-[var(--app-surface-subtle)] text-[var(--app-muted)] hover:text-[var(--app-text)] font-medium transition-colors min-w-0"
                >
                  <span className="truncate">
                    <strong className="text-[var(--app-accent-strong)]">{activeUnitsList.length} 處：</strong>
                    {activeUnitsList.map((u) => u.label).join('、')}
                  </span>
                  <span className="text-xs text-[var(--app-accent-strong)] shrink-0 ml-1">▼</span>
                </button>
              ) : (
                <>
                  <div className="text-xs font-semibold text-[var(--app-muted)] flex items-center justify-between">
                    <span>使用位置 ({activeUnitsList.length})</span>
                    {isCompact && (
                      <button
                        type="button"
                        aria-label="收合明細"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedDetails(false);
                        }}
                        className="text-xs font-semibold text-[var(--app-accent-strong)] px-1.5 py-0.5 rounded hover:underline"
                      >
                        收合 ▲
                      </button>
                    )}
                  </div>
                  {activeUnitsList.map((unit) => renderActiveUnit(unit, true))}
                </>
              )}
            </div>
          )}
        </div>

        {/* Bottom: Stock Count & Quick Action */}
        <div className="px-3.5 sm:px-4 py-2.5 bg-[var(--app-surface-subtle)]/50 border-t border-[var(--app-border)] flex items-center justify-between gap-1.5">
          <div className="flex items-center text-xs text-[var(--app-muted)] font-medium whitespace-nowrap shrink-0">
            <span>備品</span>
            <span className={`ml-1 text-sm font-bold tabular-nums ${item.backupStock === 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--app-text)]'}`}>
              {item.backupStock}
            </span>
          </div>

          {isStored ? (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => { e.stopPropagation(); if (onStartUsing) void runAction(() => onStartUsing(item.id), '已開始使用'); }}
              className="border border-[#17324D]/25 bg-[#17324D]/5 hover:bg-[#17324D]/10 text-[#17324D] dark:border-[#FFD166]/30 dark:bg-[#FFD166]/10 dark:text-[#FFD166] px-2.5 py-1.5 text-xs font-semibold rounded-lg tactile-press flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span>啟用</span>
            </button>
          ) : dateOnly ? (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onEdit(item); }}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] tactile-press whitespace-nowrap shrink-0"
            >
              編輯
            </button>
          ) : isQuantityMode ? (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                void runAction(() => onReplace(item.id), '已開啟新備品');
              }}
              className={`${
                item.healthStatus === 'overdue'
                  ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-2xs'
                  : item.healthStatus === 'due_soon'
                    ? 'app-primary shadow-2xs'
                    : 'border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-[var(--app-text)]'
              } px-2.5 py-1.5 text-xs font-bold rounded-lg tactile-press flex items-center gap-1 whitespace-nowrap shrink-0`}
              title={hasMultiUnits ? `目前 ${item.activeUnits} 處在用。可針對上方各處個別換新，或在此換新最急處` : '開新備品：已用完，重設滿容量並扣減備品庫存'}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>開新</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => { e.stopPropagation(); void runAction(() => onReplace(item.id), '已更新更換！'); }}
              className={`${
                item.healthStatus === 'overdue'
                  ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-2xs'
                  : item.healthStatus === 'due_soon'
                    ? 'app-primary shadow-2xs'
                    : 'border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-[var(--app-text)]'
              } px-2.5 py-1.5 text-xs font-bold rounded-lg tactile-press flex items-center gap-1 whitespace-nowrap shrink-0`}
              title={hasMultiUnits ? `目前 ${item.activeUnits} 處在用。可針對上方各處個別換新，或在此換新最急處` : '記錄更換'}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>換新</span>
            </button>
          )}
        </div>
      </article>
    );
  }

  // -------------------------------------------------------------
  // LIST VIEW (Enterprise Column-Aligned Row + Responsive Mobile Row)
  // -------------------------------------------------------------
  const shortStatusText = isStored
    ? '未拆封'
    : dateOnly
      ? (item.remainingDays < 0 ? `過期 ${Math.abs(item.remainingDays)} 天` : `剩 ${item.remainingDays} 天`)
      : item.daysUntilStart && item.daysUntilStart > 0
        ? `${item.daysUntilStart} 天後啟用`
        : isQuantityMode
          ? ((item.remainingQuantity ?? 0) <= 0
              ? '已用盡'
              : `剩 ${item.remainingQuantity} ${item.quantityUnit || '顆'}`)
          : item.healthStatus === 'overdue'
            ? `逾期 ${Math.abs(item.remainingDays)} 天`
            : item.remainingDays === 0
              ? '今天該換'
              : `剩 ${item.remainingDays} 天`;

  const schedulePrimary = isStored
    ? '啟用後起算'
    : dateOnly
      ? item.nextDueDate
      : item.nextDueDate;

  const scheduleSecondary = isStored
    ? '備品庫存中'
    : dateOnly
      ? (item.trackingMode === 'warranty' ? '原廠保固' : '有效期限')
      : isQuantityMode
        ? `剩 ${item.remainingQuantity ?? 0}/${item.initialQuantity || 60} ${item.quantityUnit || '顆'}（日 ${item.dailyUsage || 1}）`
        : item.trackingMode === 'pao'
          ? `已用 ${item.elapsedDays} 天（開封 ${item.paoMonths || 6} 月）`
          : `已用 ${item.elapsedDays} / ${item.cycleDays || 90} 天`;

  const primaryActionLabel = isStored
    ? '開始使用'
    : dateOnly
      ? '編輯日期'
      : isQuantityMode
        ? '開新備品'
        : hasMultiUnits
          ? '換新最急處'
          : '今天已換';

  const primaryActionClass = dateOnly
    ? 'border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-[var(--app-text)]'
    : isStored
      ? 'border border-[#17324D]/25 bg-[#17324D]/5 hover:bg-[#17324D]/10 text-[#17324D] dark:border-[#FFD166]/30 dark:bg-[#FFD166]/10 dark:text-[#FFD166]'
      : item.healthStatus === 'overdue'
        ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-2xs'
        : item.healthStatus === 'due_soon'
          ? 'app-primary shadow-2xs'
          : 'border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-[var(--app-text)]';

  const handlePrimaryAction = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (isStored) {
      if (onStartUsing) void runAction(() => onStartUsing(item.id), '已開始使用');
      return;
    }
    if (dateOnly) {
      onEdit(item);
      return;
    }
    if (isQuantityMode) {
      void runAction(() => onReplace(item.id), '已開啟新備品');
      return;
    }
    void runAction(() => onReplace(item.id), '耗材已完成更換');
  };

  const renderOverflowMenu = (align: 'top' | 'bottom' = 'top') => (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label={`開啟 ${item.name} 的更多操作`}
        aria-expanded={showMenu}
        onClick={(event) => { event.stopPropagation(); setShowMenu((open) => !open); }}
        className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] transition-colors"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {showMenu && (
        <>
          <button aria-label="關閉選單" className="fixed inset-0 z-20 cursor-default" onClick={() => setShowMenu(false)} />
          <div
            className={`absolute right-0 ${align === 'bottom' ? 'bottom-9' : 'top-9'} z-30 w-44 overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 shadow-lg popover-animate text-sm font-medium`}
            style={{ '--transform-origin': align === 'bottom' ? 'bottom right' : 'top right' } as React.CSSProperties}
          >
            {isQuantityMode && !isStored && onConsume && (item.remainingQuantity ?? 1) > 0 && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setShowMenu(false);
                  void runAction(() => onConsume(item.id, item.dailyUsage || 1), `已手動扣減 ${item.dailyUsage || 1} ${item.quantityUnit || '顆'}`);
                }}
                className="flex min-h-9 w-full items-center gap-2.5 px-3.5 text-left text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)]"
              >
                <Minus className="h-4 w-4 text-[var(--app-muted)]" />
                <span>手動扣減 {item.dailyUsage || 1} {item.quantityUnit || '顆'}</span>
              </button>
            )}
            {!isStored && !dateOnly && (item.healthStatus === 'overdue' || item.healthStatus === 'due_soon') && onSnooze && (
              <>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setShowMenu(false);
                    void runAction(() => onSnooze(item.id, 3), '提醒已延後 3 天');
                  }}
                  className="flex min-h-9 w-full items-center gap-2.5 px-3.5 text-left text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)]"
                >
                  <Moon className="h-4 w-4 text-[var(--app-muted)]" />
                  <span>延後 3 天</span>
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setShowMenu(false);
                    void runAction(() => onSnooze(item.id, 7), '提醒已延後 7 天');
                  }}
                  className="flex min-h-9 w-full items-center gap-2.5 px-3.5 text-left text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)]"
                >
                  <Moon className="h-4 w-4 text-[var(--app-muted)]" />
                  <span>延後 7 天</span>
                </button>
              </>
            )}
            {((isQuantityMode && !isStored && onConsume && (item.remainingQuantity ?? 1) > 0) || (!isStored && !dateOnly && (item.healthStatus === 'overdue' || item.healthStatus === 'due_soon') && onSnooze)) && (
              <div className="my-1 border-t border-[var(--app-border-subtle)]" />
            )}
            <button type="button" onClick={(event) => { event.stopPropagation(); setShowMenu(false); onEdit(item); }} className="flex min-h-9 w-full items-center gap-2.5 px-3.5 text-left text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)]"><Edit2 className="h-4 w-4 text-[var(--app-muted)]" />編輯內容</button>
            <button type="button" onClick={(event) => { event.stopPropagation(); setShowMenu(false); onViewHistory(item); }} className="flex min-h-9 w-full items-center gap-2.5 px-3.5 text-left text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)]"><History className="h-4 w-4 text-blue-500" />更換記錄</button>
            <div className="my-1 border-t border-[var(--app-border-subtle)]" />
            <button type="button" onClick={(event) => { event.stopPropagation(); setShowMenu(false); void runAction(() => onDelete(item.id)); }} className="flex min-h-9 w-full items-center gap-2.5 px-3.5 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"><Trash2 className="h-4 w-4" />刪除物品</button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <article
      {...swipe.handlers}
      style={swipeStyle}
      data-swipe-surface="item"
      onClick={selectable ? () => onToggleSelect?.(item.id) : undefined}
      className={`relative transition-colors ${
        isSelected
          ? 'bg-[var(--app-accent-soft)]/50'
          : 'bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)]/35'
      } ${selectable ? 'cursor-pointer select-none' : ''}`}
    >
      {swipeHint}

      {/* Desktop Enterprise Table Row */}
      <div className="hidden md:grid md:grid-cols-[minmax(0,2.2fr)_140px_190px_124px_156px] items-center gap-3 px-4 py-3">
        {/* Col 1: Identity & Specs */}
        <div className="min-w-0 flex items-center gap-3">
          {selectable && (
            <button
              type="button"
              aria-label={isSelected ? '取消選取' : '選取物品'}
              onClick={(event) => { event.stopPropagation(); onToggleSelect?.(item.id); }}
              className="shrink-0"
            >
              <span className={`w-4 h-4 rounded flex items-center justify-center border ${isSelected ? 'app-primary border-transparent' : 'border-[var(--app-border)]'}`}>
                {isSelected && <Check className="w-3 h-3" />}
              </span>
            </button>
          )}
          <ItemBrandBadge
            name={item.name}
            category={item.category}
            imageUrl={item.imageUrl}
            specModel={item.specModel}
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-base font-bold text-[var(--app-text)] leading-snug truncate" title={item.name}>
                {item.name}
              </h3>
              {DEMO_ITEM_IDS.has(item.id) && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-[var(--app-surface-subtle)] text-xs font-medium text-[var(--app-muted)]">
                  示範
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--app-muted)]">
              <span className="font-medium">{categoryMeta.label}</span>
              {showStockName && item.stockName && (
                <span className="truncate max-w-[110px]">{item.stockName}</span>
              )}
              {item.location && (
                <span className="inline-flex items-center gap-1 truncate max-w-[120px]">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate">{item.location}</span>
                </span>
              )}
              {item.specModel && <span className="truncate max-w-[180px]">{item.specModel}</span>}
              {item.price !== null && item.price !== undefined && (
                <span className="tabular-nums font-medium">NT$ {item.price.toLocaleString()}</span>
              )}
              {hasMultiUnits && !isStored && !dateOnly && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedDetails((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--app-accent-strong)] hover:underline"
                >
                  <span>{activeUnitsList.length} 處使用中</span>
                  <span>{expandedDetails ? '▲' : '▼'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Col 2: Status */}
        <div className="min-w-0">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border whitespace-nowrap ${statusInfo.badge}`}>
            <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${statusInfo.dot || 'bg-current'}`} />
            <span>{shortStatusText}</span>
          </span>
          {item.healthStatus === 'snoozed' && item.snoozeUntil && (
            <div className="text-xs text-[var(--app-muted)] mt-0.5 tabular-nums">延至 {item.snoozeUntil.slice(5)}</div>
          )}
        </div>

        {/* Col 3: Schedule & Usage */}
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--app-text)] tabular-nums truncate">
            {schedulePrimary}
          </div>
          <div className="text-xs text-[var(--app-muted)] tabular-nums truncate mt-0.5">
            {scheduleSecondary}
          </div>
          {!isCompact && !dateOnly && !isStored && (
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--app-surface-subtle)]">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${progressColor}`}
                style={{
                  width: item.healthStatus === 'overdue'
                    ? '100%'
                    : `${Math.max(6, Math.min(100, item.percentageRemaining ?? 100))}%`,
                }}
              />
            </div>
          )}
        </div>

        {/* Col 4: Stock Stepper */}
        <div className="flex justify-center">
          <div className="inline-flex items-center border border-[var(--app-border)] rounded-lg bg-[var(--app-surface-subtle)]/60 p-0.5 whitespace-nowrap">
            <button
              type="button"
              disabled={busy || item.backupStock <= 0}
              aria-label={`減少 ${item.name} 備品庫存`}
              onClick={(event) => { event.stopPropagation(); void runAction(() => onAdjustStock(item.id, -1)); }}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--app-text)] hover:bg-[var(--app-surface)] disabled:opacity-30 active:scale-95 transition-all"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className={`text-sm font-bold tabular-nums min-w-7 text-center px-1 ${item.backupStock === 0 ? 'text-rose-700 dark:text-rose-400' : 'text-[var(--app-text)]'}`}>
              {item.backupStock}
            </span>
            <button
              type="button"
              disabled={busy}
              aria-label={`增加 ${item.name} 備品庫存`}
              onClick={(event) => { event.stopPropagation(); void runAction(() => onAdjustStock(item.id, 1)); }}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--app-text)] hover:bg-[var(--app-surface)] disabled:opacity-30 active:scale-95 transition-all"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Col 5: Actions */}
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={handlePrimaryAction}
            className={`${primaryActionClass} min-h-8 px-3 py-1.5 text-xs font-bold rounded-lg disabled:opacity-60 active:scale-[0.98] transition-all tactile-press whitespace-nowrap`}
          >
            {primaryActionLabel}
          </button>
          {renderOverflowMenu('top')}
        </div>
      </div>

      {/* Mobile Compact Structured Row */}
      <div className="md:hidden p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5">
            {selectable && (
              <button
                type="button"
                aria-label={isSelected ? '取消選取' : '選取物品'}
                onClick={(event) => { event.stopPropagation(); onToggleSelect?.(item.id); }}
                className="shrink-0"
              >
                <span className={`w-4 h-4 rounded flex items-center justify-center border ${isSelected ? 'app-primary border-transparent' : 'border-[var(--app-border)]'}`}>
                  {isSelected && <Check className="w-3 h-3" />}
                </span>
              </button>
            )}
            <ItemBrandBadge
              name={item.name}
              category={item.category}
              imageUrl={item.imageUrl}
              specModel={item.specModel}
              size="sm"
            />
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[var(--app-text)] leading-snug truncate">{item.name}</h3>
              <div className="text-xs text-[var(--app-muted)] flex flex-wrap items-center gap-x-2">
                <span>{categoryMeta.label}</span>
                {showStockName && item.stockName && <span className="truncate">{item.stockName}</span>}
                {item.specModel && <span className="truncate">{item.specModel}</span>}
                {item.price !== null && item.price !== undefined && <span className="tabular-nums">NT$ {item.price.toLocaleString()}</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${statusInfo.badge}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dot || 'bg-current'}`} />
              <span>{shortStatusText}</span>
            </span>
            {renderOverflowMenu('top')}
          </div>
        </div>

        {/* Divided Info Strip */}
        <div className="grid grid-cols-2 divide-x divide-[var(--app-border)] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)]/60">
          <div className="px-3 py-2 min-w-0">
            <div className="text-xs text-[var(--app-muted)]">{dateOnly ? (item.trackingMode === 'warranty' ? '保固到期' : '有效期限') : isQuantityMode ? '預計用盡' : '下次更換'}</div>
            <div className="text-sm font-semibold text-[var(--app-text)] tabular-nums truncate mt-0.5">{schedulePrimary}</div>
          </div>
          <div className="px-3 py-2 min-w-0">
            <div className="text-xs text-[var(--app-muted)]">{isQuantityMode ? '剩餘 / 用量' : '週期進度'}</div>
            <div className="text-sm font-semibold text-[var(--app-text)] tabular-nums truncate mt-0.5">{scheduleSecondary}</div>
          </div>
        </div>

        {hasMultiUnits && !isStored && !dateOnly && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpandedDetails((v) => !v);
            }}
            className="w-full flex items-center justify-between text-xs px-3 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)]/40 text-[var(--app-muted)] hover:text-[var(--app-text)] font-medium"
          >
            <span className="truncate">
              <strong className="text-[var(--app-accent-strong)]">{activeUnitsList.length} 處：</strong>
              {activeUnitsList.map((u) => u.label).join('、')}
            </span>
            <span className="shrink-0 ml-2 text-[var(--app-accent-strong)] font-semibold">{expandedDetails ? '收合 ▲' : '展開 ▼'}</span>
          </button>
        )}

        {/* Mobile Footer Action Row */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="inline-flex items-center border border-[var(--app-border)] rounded-lg bg-[var(--app-surface-subtle)]/60 p-0.5">
            <span className="text-xs text-[var(--app-muted)] pl-2 pr-1 font-medium">備品</span>
            <button
              type="button"
              disabled={busy || item.backupStock <= 0}
              aria-label={`減少 ${item.name} 備品庫存`}
              onClick={(event) => { event.stopPropagation(); void runAction(() => onAdjustStock(item.id, -1)); }}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--app-text)] hover:bg-[var(--app-surface)] disabled:opacity-30"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className={`text-sm font-bold tabular-nums min-w-6 text-center px-1 ${item.backupStock === 0 ? 'text-rose-700 dark:text-rose-400' : 'text-[var(--app-text)]'}`}>
              {item.backupStock}
            </span>
            <button
              type="button"
              disabled={busy}
              aria-label={`增加 ${item.name} 備品庫存`}
              onClick={(event) => { event.stopPropagation(); void runAction(() => onAdjustStock(item.id, 1)); }}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--app-text)] hover:bg-[var(--app-surface)] disabled:opacity-30"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handlePrimaryAction}
            className={`${primaryActionClass} min-h-9 px-3.5 py-1.5 text-sm font-bold rounded-lg disabled:opacity-60 active:scale-[0.98] transition-all tactile-press whitespace-nowrap`}
          >
            {primaryActionLabel}
          </button>
        </div>
      </div>

      {/* Expanded Multi-Unit Sub-Table */}
      {hasMultiUnits && !isStored && !dateOnly && (!isCompact || expandedDetails) && (
        <div className="border-t border-[var(--app-border)] bg-[var(--app-surface-subtle)]/45 divide-y divide-[var(--app-border-subtle)]">
          {activeUnitsList.map((unit) => renderActiveUnit(unit))}
        </div>
      )}

      {feedback && (
        <div role="status" className={`px-4 pb-2.5 flex items-center justify-end gap-1.5 text-xs font-semibold ${feedback.includes('失敗') ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
          {!feedback.includes('失敗') && <Check className="h-3.5 w-3.5 shrink-0" />}
          <span>{feedback}</span>
        </div>
      )}
    </article>
  );
};
