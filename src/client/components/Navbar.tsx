import React from 'react';
import { Layers, CalendarDays, ShoppingBag, Settings2 } from 'lucide-react';
import { useTranslation } from '../i18n/index.tsx';

export type NavTab = 'dashboard' | 'timeline' | 'shopping' | 'settings';

interface NavbarProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  overdueCount: number;
  restockCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  overdueCount,
  restockCount,
}) => {
  const { t } = useTranslation();

  return (
    <nav
      aria-label="主要導覽"
      className="fixed left-0 right-0 z-40 px-3 pointer-events-none transform-gpu"
      style={{ bottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="max-w-lg mx-auto pointer-events-auto bg-[var(--app-surface)]/95 backdrop-blur-md border border-[var(--app-border)] shadow-[0_8px_24px_rgba(15,23,42,0.12)] rounded-2xl flex items-center justify-around min-h-[3.75rem] sm:min-h-[4rem] p-1.5 gap-1">
        {/* 1. Dashboard Tab */}
        <button
          onClick={() => onSelectTab('dashboard')}
          aria-label={t('navDashboard')}
          aria-current={currentTab === 'dashboard' ? 'page' : undefined}
          className={`app-nav-item relative flex flex-col items-center justify-center flex-1 min-h-11 max-w-[6.2rem] rounded-xl py-1 transition-all tactile-press ${
            currentTab === 'dashboard'
              ? 'bg-[#17324D] text-white dark:bg-[#FFB010] dark:text-[#1F1A10] font-bold shadow-xs'
              : 'text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium'
          }`}
        >
          <div className="relative">
            <Layers className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5" />
            {overdueCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-4.5 h-4.5 px-1 bg-rose-600 text-white ring-2 ring-[var(--app-surface)] rounded-full flex items-center justify-center font-bold text-xs leading-none shadow-sm tabular-nums">
                {overdueCount > 9 ? '9+' : overdueCount}
              </span>
            )}
          </div>
          <span className="text-xs tracking-normal leading-tight">{t('navDashboard')}</span>
        </button>

        {/* 2. Timeline Tab */}
        <button
          onClick={() => onSelectTab('timeline')}
          aria-label={t('navCalendar')}
          aria-current={currentTab === 'timeline' ? 'page' : undefined}
          className={`app-nav-item relative flex flex-col items-center justify-center flex-1 min-h-11 max-w-[6.2rem] rounded-xl py-1 transition-all tactile-press ${
            currentTab === 'timeline'
              ? 'bg-[#17324D] text-white dark:bg-[#FFB010] dark:text-[#1F1A10] font-bold shadow-xs'
              : 'text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium'
          }`}
        >
          <CalendarDays className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5" />
          <span className="text-xs tracking-normal leading-tight">{t('navCalendar')}</span>
        </button>

        {/* 3. Shopping / Stock Tab */}
        <button
          onClick={() => onSelectTab('shopping')}
          aria-label={t('navShopping')}
          aria-current={currentTab === 'shopping' ? 'page' : undefined}
          className={`app-nav-item relative flex flex-col items-center justify-center flex-1 min-h-11 max-w-[6.2rem] rounded-xl py-1 transition-all tactile-press ${
            currentTab === 'shopping'
              ? 'bg-[#17324D] text-white dark:bg-[#FFB010] dark:text-[#1F1A10] font-bold shadow-xs'
              : 'text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium'
          }`}
        >
          <div className="relative">
            <ShoppingBag className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5" />
            {restockCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-4.5 h-4.5 px-1 bg-[#FFB010] text-[#1F1A10] ring-2 ring-[var(--app-surface)] rounded-full flex items-center justify-center font-bold text-xs leading-none shadow-sm tabular-nums">
                {restockCount > 9 ? '9+' : restockCount}
              </span>
            )}
          </div>
          <span className="text-xs tracking-normal leading-tight">{t('navShopping')}</span>
        </button>

        {/* 4. Settings Tab */}
        <button
          onClick={() => onSelectTab('settings')}
          aria-label={t('navSettings')}
          aria-current={currentTab === 'settings' ? 'page' : undefined}
          className={`app-nav-item relative flex flex-col items-center justify-center flex-1 min-h-11 max-w-[6.2rem] rounded-xl py-1 transition-all tactile-press ${
            currentTab === 'settings'
              ? 'bg-[#17324D] text-white dark:bg-[#FFB010] dark:text-[#1F1A10] font-bold shadow-xs'
              : 'text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium'
          }`}
        >
          <Settings2 className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5" />
          <span className="text-xs tracking-normal leading-tight">{t('navSettings')}</span>
        </button>
      </div>
    </nav>
  );
};
