import React, { useEffect, useState } from 'react';
import { X, History, RotateCcw, Loader2, AlertCircle } from 'lucide-react';
import { ItemResponse, ItemHistoryRecord } from '../../shared/types.ts';
import { api } from '../api.ts';
import { businessDate } from '../../shared/date.ts';
import { useDialog } from '../hooks/useDialog.ts';

interface HistoryModalProps {
  item: ItemResponse | null;
  onClose: () => void;
}

export const HistoryModal: React.FC<HistoryModalProps> = ({ item, onClose }) => {
  const [historyList, setHistoryList] = useState<ItemHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isGuestItem = Boolean(item && (item.userId === 'guest' || item.id.startsWith('demo-') || item.id.startsWith('guest-')));
  const { containerRef } = useDialog({ isOpen: Boolean(item), onClose });

  useEffect(() => {
    if (!item) return;
    if (isGuestItem) {
      setHistoryList([]);
      setErrorMessage(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    api.getItemHistory(item.id)
      .then((res) => setHistoryList(res.history))
      .catch((err) => {
        console.error(err);
        setErrorMessage(err?.message || '讀取更換紀錄失敗，請稍後再試。');
      })
      .finally(() => setLoading(false));
  }, [item, isGuestItem]);

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm modal-backdrop-animate"
      onClick={onClose}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-modal-title"
        className="app-surface border border-[var(--app-border)] rounded-2xl w-full max-w-md p-5 shadow-2xl flex flex-col max-h-[80dvh] overflow-hidden modal-content-animate"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--app-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="app-primary-soft w-9 h-9 rounded-xl border flex items-center justify-center shrink-0">
              <History className="w-4 h-4 text-[var(--app-accent-strong)]" />
            </div>
            <div className="min-w-0">
              <h2 id="history-modal-title" className="ui-section-title text-[var(--app-text)] truncate">{item.name}</h2>
              <p className="ui-meta text-[var(--app-muted)]">更換與庫存扣減履歷</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉履歷視窗"
            className="app-control ui-button min-h-11 min-w-11 -mr-2 flex items-center justify-center rounded-xl border hover:border-[var(--app-accent)] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto py-4 space-y-3">
          {loading ? (
            <div className="flex justify-center py-8 text-[var(--app-muted)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--app-accent)]" />
            </div>
          ) : isGuestItem ? (
            <div className="text-center py-10 text-[var(--app-muted)] ui-body">
              <p>試用／示範物品不會保存雲端更換履歷。</p>
              <p className="ui-meta mt-1 text-[var(--app-muted-low)]">登入帳號後，每次「今天已換」與備品扣減都會完整紀錄。</p>
            </div>
          ) : errorMessage ? (
            <div role="alert" className="rounded-xl border border-rose-300/60 bg-rose-50 dark:bg-rose-950/40 p-4 text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          ) : historyList.length === 0 ? (
            <div className="text-center py-10 text-[var(--app-muted)] ui-body">
              <p>目前尚無更換紀錄。</p>
              <p className="ui-meta mt-1 text-[var(--app-muted-low)]">點擊卡片上的「今天已換」即可記錄更換歷程！</p>
            </div>
          ) : (
            historyList.map((record) => (
              <div
                key={record.id}
                className="app-surface-subtle border border-[var(--app-border)] p-3.5 rounded-xl flex items-start gap-3"
              >
                <div className="app-primary-soft w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5">
                  <RotateCcw className="w-4 h-4 text-[var(--app-accent-strong)]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2 mb-1">
                    <span className="ui-item-title text-[var(--app-text)]">已完成更換</span>
                    <span className="ui-meta text-[var(--app-muted)] tabular-nums">
                      {businessDate(new Date(record.replacedAt))}
                    </span>
                  </div>
                  <div className="ui-meta text-[var(--app-muted)] space-y-0.5">
                    <p>前次啟用日: <span className="tabular-nums font-medium text-[var(--app-text)]">{record.previousStartDate}</span></p>
                    <p>更換後備品庫存: <span className="font-semibold text-[var(--app-text)] tabular-nums">{record.stockAfterReplace}</span></p>
                    {record.notes && <p className="text-[var(--app-muted-low)] italic">{record.notes}</p>}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
