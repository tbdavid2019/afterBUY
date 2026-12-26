import React, { useState, useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useDialog } from '../hooks/useDialog.ts';
import { useImeGuard } from '../utils/ime.ts';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  /** When set, user must type this exact text to confirm (replaces window.prompt). */
  requireMatchText?: string;
  matchPlaceholder?: string;
  /** Alert-only mode (single OK button, no cancel). */
  hideCancel?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  confirmLabel = '確定',
  cancelLabel = '取消',
  tone = 'primary',
  requireMatchText,
  matchPlaceholder,
  hideCancel = false,
  onConfirm,
  onCancel,
}) => {
  const [typedText, setTypedText] = useState('');
  const ime = useImeGuard();
  const { containerRef } = useDialog({ isOpen, onClose: onCancel });

  useEffect(() => {
    if (isOpen) setTypedText('');
  }, [isOpen]);

  if (!isOpen) return null;

  const canConfirm = !requireMatchText || typedText.trim() === requireMatchText.trim();

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#17324D]/60 backdrop-blur-xs"
      onClick={onCancel}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="w-full max-w-sm rounded-2xl bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] shadow-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {tone === 'danger' && (
              <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
            )}
            <h2 id="confirm-dialog-title" className="text-lg font-bold leading-snug text-[var(--app-text)]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="關閉對話框"
            className="p-1.5 rounded-lg text-[var(--app-muted)] hover:bg-[var(--app-surface-subtle)] min-h-9 min-w-9 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {description && (
          <p className="mt-3 text-sm leading-relaxed text-[var(--app-muted)] whitespace-pre-line">
            {description}
          </p>
        )}

        {requireMatchText && (
          <div className="mt-4">
            <input
              type="text"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder={matchPlaceholder || requireMatchText}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-base focus:outline-hidden focus:ring-2 focus:ring-rose-500"
              onCompositionStart={ime.onCompositionStart}
              onCompositionEnd={ime.onCompositionEnd}
              onBlur={ime.onBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !ime.isBlocking(e.nativeEvent) && canConfirm) {
                  onConfirm();
                }
              }}
            />
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2.5">
          {!hideCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-11 px-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            disabled={!canConfirm}
            onClick={onConfirm}
            className={`min-h-11 px-4 rounded-xl text-sm font-semibold transition-opacity disabled:opacity-40 ${
              tone === 'danger'
                ? 'bg-rose-700 hover:bg-rose-800 text-white'
                : 'app-primary'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
