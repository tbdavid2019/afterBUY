import React from 'react';
import { Plus, Fingerprint, Search, X, Sparkles, Camera } from 'lucide-react';
import { UserSession, StockResponse } from '../../shared/types.ts';
import { useTranslation } from '../i18n/index.tsx';
import { StockSwitcher } from './StockSwitcher.tsx';
import { BrandLogo } from './BrandLogo.tsx';

interface HeaderProps {
  user: UserSession | null;
  stocks?: StockResponse[];
  currentStockId?: string;
  onSelectStock?: (stockId: string) => void;
  onOpenStockSettings?: (stockId: string) => void;
  onRefreshStocks?: () => Promise<void> | void;
  onOpenAuth: () => void;
  onOpenNewItem: () => void;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onOpenPresetCatalog?: () => void;
  onOpenBatchPhoto?: () => void;
  /** Kept optional while the shell migrates theme controls to Settings. */
  theme?: unknown;
  onToggleTheme?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  user,
  stocks = [],
  currentStockId = 'all',
  onSelectStock,
  onOpenStockSettings,
  onRefreshStocks,
  onOpenAuth,
  onOpenNewItem,
  searchQuery,
  onSearchChange,
  onOpenPresetCatalog,
  onOpenBatchPhoto,
}) => {
  const { locale, t } = useTranslation();

  return (
    <header className="bg-[var(--app-surface)]/95 backdrop-blur-md border-b border-[var(--app-border)] text-[var(--app-text)] sticky top-0 z-30 pt-safe transition-colors">
      <div className="max-w-3xl md:max-w-4xl lg:max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2.5 sm:gap-3">
        {/* Left: Logo & StockSwitcher */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 md:flex-initial">
          <BrandLogo size="sm" className="shadow-2xs" />
          {user && onSelectStock && onOpenStockSettings && onRefreshStocks ? (
            <StockSwitcher
              variant="title"
              currentStockId={currentStockId}
              stocks={stocks}
              onSelectStock={onSelectStock}
              onOpenStockSettings={onOpenStockSettings}
              onRefreshStocks={onRefreshStocks}
            />
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-[var(--app-text)] truncate">
                {t('appName')}
              </h1>
              <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-muted)] shrink-0">
                {locale === 'zh-TW' ? '試用模式' : 'Trial'}
              </span>
            </div>
          )}
        </div>

        {/* Center: Desktop search bar */}
        {onSearchChange !== undefined && (
          <div className="hidden md:flex flex-1 max-w-sm lg:max-w-md mx-2 items-center relative">
            <Search className="w-4 h-4 text-[var(--app-muted)] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery || ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={locale === 'zh-TW' ? '搜尋品項、規格或位置…' : 'Search items, specs, locations…'}
              className="w-full pl-9 pr-8 py-1.5 text-sm rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)]/70 focus:bg-[var(--app-input-bg)] text-[var(--app-text)] placeholder-[var(--app-muted)] focus:outline-hidden focus:border-[var(--app-accent)] transition-colors"
            />
            {Boolean(searchQuery) && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2.5 text-[var(--app-muted)] hover:text-[var(--app-text)] p-0.5 rounded-full"
                aria-label={locale === 'zh-TW' ? '清除搜尋' : 'Clear search'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenPresetCatalog && (
            <button
              type="button"
              onClick={onOpenPresetCatalog}
              aria-label={locale === 'zh-TW' ? '常用耗材範本庫' : 'Templates'}
              title={locale === 'zh-TW' ? '常用耗材範本庫' : 'Templates'}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-xs font-semibold text-[var(--app-text)] tactile-press transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--app-muted)]" />
              <span>{locale === 'zh-TW' ? '範本庫' : 'Templates'}</span>
            </button>
          )}

          {onOpenBatchPhoto && (
            <button
              type="button"
              onClick={onOpenBatchPhoto}
              aria-label={t('batchIntake')}
              title={t('batchIntake')}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-xs font-semibold text-[var(--app-text)] tactile-press transition-colors"
            >
              <Camera className="w-3.5 h-3.5 text-[var(--app-muted)]" />
              <span>{t('batchIntake')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenNewItem}
            aria-label={locale === 'zh-TW' ? '新增耗材' : t('addItem')}
            className="app-primary min-h-9 px-3.5 flex items-center gap-1.5 rounded-lg shadow-2xs text-sm font-bold tactile-press transition-all"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>{locale === 'zh-TW' ? '新增' : 'Add'}</span>
          </button>
          {!user && (
            <button
              type="button"
              onClick={onOpenAuth}
              aria-label={locale === 'zh-TW' ? '登入／註冊' : 'Sign in / Register'}
              className="min-h-9 px-3 flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-sm font-semibold text-[var(--app-text)] tactile-press transition-colors"
            >
              <Fingerprint className="w-4 h-4 text-[var(--app-muted)]" />
              <span>{locale === 'zh-TW' ? '登入' : 'Sign in'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
