import type { ItemResponse } from '../../shared/types.ts';

export type SortKey = 'due' | 'stock' | 'name' | 'startDate' | 'price';
export type SortDirection = 'asc' | 'desc';

export function sortDashboardItems(
  items: ItemResponse[],
  sortKey: SortKey,
  sortDir: SortDirection
): ItemResponse[] {
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    if (sortKey === 'due') {
      const aStored = Boolean(a.isStored || a.healthStatus === 'stored');
      const bStored = Boolean(b.isStored || b.healthStatus === 'stored');
      if (aStored !== bStored) return aStored ? 1 : -1;

      const dayDiff = (a.remainingDays ?? 0) - (b.remainingDays ?? 0);
      if (dayDiff !== 0) return dayDiff * dir;

      const dateDiff = (a.nextDueDate || '').localeCompare(b.nextDueDate || '');
      if (dateDiff !== 0) return dateDiff * dir;

      return a.name.localeCompare(b.name, 'zh-Hant-TW');
    }

    if (sortKey === 'stock') {
      const stockDiff = (a.backupStock ?? 0) - (b.backupStock ?? 0);
      if (stockDiff !== 0) return stockDiff * dir;
      return (a.remainingDays ?? 0) - (b.remainingDays ?? 0);
    }

    if (sortKey === 'name') {
      const nameDiff = a.name.localeCompare(b.name, 'zh-Hant-TW');
      if (nameDiff !== 0) return nameDiff * dir;
      return (a.remainingDays ?? 0) - (b.remainingDays ?? 0);
    }

    if (sortKey === 'startDate') {
      const startDiff = (a.startDate || '').localeCompare(b.startDate || '');
      if (startDiff !== 0) return startDiff * dir;
      return a.name.localeCompare(b.name, 'zh-Hant-TW');
    }

    if (sortKey === 'price') {
      const aHasPrice = a.price !== null && a.price !== undefined;
      const bHasPrice = b.price !== null && b.price !== undefined;
      if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;
      if (!aHasPrice && !bHasPrice) return a.name.localeCompare(b.name, 'zh-Hant-TW');
      const priceDiff = (a.price ?? 0) - (b.price ?? 0);
      if (priceDiff !== 0) return priceDiff * dir;
      return a.name.localeCompare(b.name, 'zh-Hant-TW');
    }

    return 0;
  });
}
