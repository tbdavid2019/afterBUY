import React, { useState } from 'react';
import { Fingerprint, Upload, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslation } from '../i18n/index.tsx';

interface Props {
  signedIn: boolean;
  localCount: number;
  storageError: string | null;
  importMessage: string | null;
  importing: boolean;
  destination?: string;
  onLogin: () => void;
  onImport: () => void;
  onRetrySave: () => void;
}

export function GuestStatusBanner({ signedIn, localCount, storageError, importMessage, importing, destination, onLogin, onImport, onRetrySave }: Props) {
  const { locale } = useTranslation();
  const zh = locale === 'zh-TW';
  const [expanded, setExpanded] = useState(false);

  if (signedIn && localCount === 0 && !importMessage) return null;

  const showDetails = expanded || Boolean(storageError) || Boolean(importMessage) || (signedIn && localCount > 0);

  return (
    <section
      aria-label={zh ? '試用與資料儲存狀態' : 'Trial and storage status'}
      className="mb-3 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] px-3.5 py-2.5 text-[var(--app-text)]"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={showDetails}
          className="flex items-center gap-1.5 text-left min-w-0 flex-1 min-h-9"
        >
          <p className="text-sm font-semibold leading-snug text-[var(--app-text)] truncate">
            {signedIn
              ? (localCount > 0
                  ? (zh ? `試用物品尚未帶入 (${localCount})` : `${localCount} trial items waiting to import`)
                  : (zh ? '試用物品已帶入帳號' : 'Trial items imported'))
              : (zh ? `試用模式 · 本機已存 ${localCount} 項自訂物品` : `Trial mode · ${localCount} saved locally`)}
          </p>
          {showDetails ? (
            <ChevronUp className="w-4 h-4 shrink-0 text-[var(--app-muted)]" />
          ) : (
            <ChevronDown className="w-4 h-4 shrink-0 text-[var(--app-muted)]" />
          )}
        </button>

        {!signedIn ? (
          <button
            type="button"
            onClick={onLogin}
            className="app-primary rounded-xl min-h-9 px-3 text-xs font-semibold flex items-center gap-1.5 shrink-0 tactile-press"
          >
            <Fingerprint className="w-3.5 h-3.5" />
            <span>{zh ? '登入同步' : 'Sign in'}</span>
          </button>
        ) : localCount > 0 ? (
          <button
            type="button"
            onClick={onImport}
            disabled={importing || !destination}
            className="app-primary rounded-xl min-h-9 px-3 text-xs font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-60 tactile-press"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{zh ? (importing ? '帶入中…' : '帶入帳號') : (importing ? 'Importing…' : 'Import')}</span>
          </button>
        ) : null}
      </div>

      {showDetails && (
        <div className="mt-2 pt-2 border-t border-[var(--app-border)]/70">
          <p className="text-sm leading-relaxed text-[var(--app-muted)]">
            {signedIn
              ? (zh
                  ? `本機有 ${localCount} 項自訂物品。帶入「${destination || '尚無可編輯空間'}」後會保留目前的週期、剩餘數量、備品與照片。示範物品不會帶入。`
                  : `${localCount} custom items are stored locally. Importing to ${destination || 'an editable stock'} preserves their dates, quantities, spares and photos.`)
              : (zh
                  ? '物品與操作會儲存在此瀏覽器，重新整理仍保留，但尚未同步至帳號；換裝置或清除資料無法取回。清單中的「示範」為範例資料。'
                  : 'Changes are saved in this browser across refreshes, but not synced to an account. Demo items are examples.')}
          </p>
          {storageError && !signedIn && (
            <div role="alert" className="mt-2.5 text-sm text-rose-700 dark:text-rose-300">
              <p className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                {zh ? `最新變更未成功儲存：${storageError} 請保留此頁並重試。` : 'Recent changes could not be saved. Keep this page open and retry.'}
              </p>
              <button
                type="button"
                onClick={onRetrySave}
                className="app-control min-h-10 rounded-xl px-3.5 mt-2 text-xs font-semibold"
              >
                {zh ? '重試本機儲存' : 'Retry local save'}
              </button>
            </div>
          )}
          {importMessage && <p role="status" className="text-sm mt-2 text-[var(--app-text)]">{importMessage}</p>}
        </div>
      )}
    </section>
  );
}

