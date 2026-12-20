import { Hono } from 'hono';
import { eq, and, isNull, desc } from 'drizzle-orm';
import { HonoEnv } from '../types.ts';
import { requireAuth } from '../middleware/auth.ts';
import { getDb, items, itemHistory, stockMembers, users } from '../db/index.ts';
import { computeItemStatus } from '../../shared/lifecycle.ts';
import { ItemCategory, TrackingMode, HealthStatus, ActiveUnitInstance } from '../../shared/types.ts';
import { ensureUserDefaultStock } from './stocks.ts';
import { addBusinessDays, businessDate, isValidBusinessDate } from '../../shared/date.ts';
import { hashString, isSafeImageUrl } from '../utils/auth.ts';
import {
  MAX_BATCH_ITEMS,
  applyUnitReplacement,
  checkItemAccessStrict,
  computeEnrichedItem,
  getAccessibleItemsForUser,
  getAccessibleStocksForUser,
  normalizeActiveUnitsPayload,
} from '../services/itemsService.ts';

export const itemsRouter = new Hono<HonoEnv>();

itemsRouter.use('*', requireAuth);

// 1. List all active items with computed status (Supports ?stockId=... and "all")
itemsRouter.get('/', async (c) => {
  const user = c.get('user')!;
  const db = getDb(c.env.DB);
  const requestedStockId = c.req.query('stockId');

  await ensureUserDefaultStock(db, user);

  const { stockIds: accessibleStockIds, stockMetaMap } = await getAccessibleStocksForUser(db, user.id);

  if (requestedStockId && requestedStockId !== 'all' && !accessibleStockIds.includes(requestedStockId)) {
    return c.json({ error: '您無權訪問此倉庫' }, 403);
  }

  const rawItems = await getAccessibleItemsForUser(db, user.id, accessibleStockIds, {
    stockId: requestedStockId && requestedStockId !== 'all' ? requestedStockId : undefined,
  });

  const now = new Date();
  const computedItems = rawItems.map((item) =>
    computeEnrichedItem(item, now, item.stockId ? stockMetaMap.get(item.stockId) : undefined)
  );

  // Sort by urgency: overdue -> due_soon -> snoozed -> healthy -> stored
  const urgencyWeight: Record<HealthStatus, number> = {
    overdue: 0,
    due_soon: 1,
    snoozed: 2,
    healthy: 3,
    out_of_stock: 4,
    stored: 5,
  };
  computedItems.sort((a, b) => {
    const diff = (urgencyWeight[a.healthStatus as HealthStatus] ?? 3) - (urgencyWeight[b.healthStatus as HealthStatus] ?? 3);
    if (diff !== 0) return diff;
    return a.remainingDays - b.remainingDays;
  });

  c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
  return c.json({ items: computedItems });
});

// 2. Create new item (Scoped to a Stock space)
itemsRouter.post('/', async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json<{
    guestSourceId?: string;
    name: string;
    stockId?: string;
    category?: ItemCategory;
    trackingMode?: TrackingMode;
    cycleDays?: number;
    startDate?: string;
    paoMonths?: number;
    expiryDate?: string;
    warrantyDate?: string;
    initialQuantity?: number;
    currentQuantity?: number;
    dailyUsage?: number;
    quantityUnit?: string;
    activeUnits?: number;
    activeUnitsData?: ActiveUnitInstance[] | string;
    backupStock?: number;
    minStockAlert?: number;
    price?: number;
    specModel?: string;
    location?: string;
    isStored?: boolean;
    snoozeUntil?: string;
    notes?: string;
    imageUrl?: string;
    quantityUpdatedAt?: string | null;
  }>();

  if (!body.name || !body.name.trim()) {
    return c.json({ error: '請輸入物品名稱' }, 400);
  }
  if (body.guestSourceId !== undefined && (typeof body.guestSourceId !== 'string' || !/^guest-[a-zA-Z0-9-]{1,120}$/.test(body.guestSourceId))) {
    return c.json({ error: '試用物品來源識別碼無效' }, 400);
  }
  if (body.imageUrl !== undefined && !isSafeImageUrl(body.imageUrl)) {
    return c.json({ error: '圖片連結格式不合法' }, 400);
  }

  const todayStr = businessDate();
  if (body.startDate !== undefined && body.startDate !== '' && !isValidBusinessDate(body.startDate)) {
    return c.json({ error: '啟用日期格式必須為 YYYY-MM-DD' }, 400);
  }
  if (body.expiryDate && !isValidBusinessDate(body.expiryDate)) {
    return c.json({ error: '有效期限格式必須為 YYYY-MM-DD' }, 400);
  }
  if (body.warrantyDate && !isValidBusinessDate(body.warrantyDate)) {
    return c.json({ error: '保固期限格式必須為 YYYY-MM-DD' }, 400);
  }
  if (body.snoozeUntil && !isValidBusinessDate(body.snoozeUntil)) {
    return c.json({ error: '延後提醒日期格式必須為 YYYY-MM-DD' }, 400);
  }

  const db = getDb(c.env.DB);
  const nowIso = new Date().toISOString();
  const itemId = body.guestSourceId
    ? `guest-import-${await hashString(JSON.stringify([user.id, body.guestSourceId]), 'afterbuy-guest-import')}`
    : crypto.randomUUID();

  // Resolve target Stock ID
  const targetStockId: string = (body.stockId && body.stockId !== 'all')
    ? body.stockId
    : await ensureUserDefaultStock(db, user);

  // Verify permission in target Stock
  const member = await db
    .select()
    .from(stockMembers)
    .where(and(eq(stockMembers.stockId, targetStockId), eq(stockMembers.userId, user.id)))
    .get();

  if (!member || member.role === 'viewer') {
    return c.json({ error: '您無權在此倉庫新增物品' }, 403);
  }

  const isQuantityMode = body.trackingMode === 'quantity';
  const initialQty = isQuantityMode ? Math.max(1, body.initialQuantity ?? 60) : null;
  const dailyRate = isQuantityMode ? Math.max(0.01, body.dailyUsage ?? 1) : null;
  const currentQty = isQuantityMode
    ? (body.currentQuantity !== undefined && body.currentQuantity !== null ? Math.max(0, body.currentQuantity) : null)
    : null;

  const normalizedUnits = normalizeActiveUnitsPayload(
    body.activeUnitsData,
    body.startDate || todayStr,
    body.activeUnits
  );

  const newItem = {
    id: itemId,
    stockId: targetStockId,
    userId: user.id,
    createdByUserId: user.id,
    name: body.name.trim(),
    category: body.category || 'general',
    trackingMode: body.trackingMode || 'cycle',
    cycleDays: body.cycleDays !== undefined && body.cycleDays !== null
      ? Math.max(1, Math.floor(Number(body.cycleDays) || 1))
      : (
          body.trackingMode === 'cycle'
            ? 90
            : isQuantityMode && initialQty && dailyRate
              ? Math.ceil(initialQty / dailyRate)
              : null
        ),
    startDate: normalizedUnits.earliestStartDate,
    paoMonths: body.paoMonths !== undefined && body.paoMonths !== null
      ? Math.max(1, Math.floor(Number(body.paoMonths) || 1))
      : (body.trackingMode === 'pao' ? 6 : null),
    expiryDate: body.expiryDate || null,
    warrantyDate: body.warrantyDate || null,
    initialQuantity: initialQty,
    currentQuantity: currentQty,
    dailyUsage: dailyRate,
    quantityUnit: isQuantityMode ? (body.quantityUnit?.trim() || '顆') : null,
    activeUnits: normalizedUnits.activeUnits,
    activeUnitsData: normalizedUnits.activeUnitsDataJson,
    backupStock: Math.max(0, Math.floor(Number(body.backupStock ?? 0) || 0)),
    minStockAlert: Math.max(0, Math.floor(Number(body.minStockAlert ?? 1) || 0)),
    price: body.price !== undefined && body.price !== null ? Math.max(0, Math.round(body.price)) : null,
    specModel: body.specModel?.trim() || null,
    location: body.location?.trim() || null,
    isStored: body.isStored ? 1 : 0,
    snoozeUntil: body.snoozeUntil || null,
    notes: body.notes?.trim() || null,
    imageUrl: body.imageUrl || null,
    calendarSequence: 0,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    quantityUpdatedAt: body.quantityUpdatedAt || nowIso,
  };

  if (body.guestSourceId) {
    const inserted = await db.insert(items).values(newItem).onConflictDoNothing({ target: items.id }).returning().get();
    if (!inserted) {
      const access = await checkItemAccessStrict(db, itemId, user.id, 'view');
      if (access.status === 403) return c.json({ error: '無權讀取先前帶入的物品' }, 403);
      if (!access.item) return c.json({ error: '先前帶入的物品已刪除，重試不會重新建立' }, 409);
      return c.json({ success: true, item: { ...access.item, isStored: Boolean(access.item.isStored) } });
    }
  } else {
    await db.insert(items).values(newItem);
  }

  return c.json({ success: true, item: { ...newItem, isStored: Boolean(newItem.isStored) } }, 201);
});

// 3. Batch Replace (bounded + multi-unit aware)
itemsRouter.post('/batch-replace', async (c) => {
  const user = c.get('user')!;
  const { itemIds } = await c.req.json<{ itemIds?: string[] }>();
  if (!Array.isArray(itemIds) || itemIds.length === 0) {
    return c.json({ error: '請提供要更換的物品 ID 清單' }, 400);
  }
  if (itemIds.length > MAX_BATCH_ITEMS) {
    return c.json({ error: `單次批次操作最多 ${MAX_BATCH_ITEMS} 筆` }, 400);
  }

  const db = getDb(c.env.DB);
  const nowIso = new Date().toISOString();
  const todayStr = businessDate();
  const updatedItems: any[] = [];

  for (const id of itemIds) {
    const access = await checkItemAccessStrict(db, id, user.id, 'edit');
    if (!access.item) continue;

    const existing = access.item;
    if (existing.isStored || (existing.trackingMode !== 'cycle' && existing.trackingMode !== 'pao' && existing.trackingMode !== 'quantity')) continue;

    const isQuantity = existing.trackingMode === 'quantity';
    const newStock = Math.max(0, existing.backupStock - 1);
    const unitResult = applyUnitReplacement(existing.activeUnitsData, undefined, todayStr);
    const updatedData: any = {
      startDate: unitResult.units.length > 0 ? unitResult.newStartDate : todayStr,
      activeUnitsData: unitResult.units.length > 0 ? unitResult.updatedUnitsDataJson : existing.activeUnitsData,
      backupStock: newStock,
      snoozeUntil: null,
      calendarSequence: existing.calendarSequence + 1,
      updatedAt: nowIso,
    };
    if (isQuantity && !unitResult.isMultiUnit) {
      updatedData.currentQuantity = existing.initialQuantity ?? 60;
      updatedData.quantityUpdatedAt = nowIso;
    }

    await db.update(items).set(updatedData).where(eq(items.id, id));

    await db.insert(itemHistory).values({
      id: crypto.randomUUID(),
      itemId: id,
      userId: user.id,
      replacedByUserId: user.id,
      replacedAt: nowIso,
      previousStartDate: existing.startDate,
      stockAfterReplace: newStock,
      notes: existing.backupStock > 0
        ? (unitResult.replacedUnitLabel ? `批次更換【${unitResult.replacedUnitLabel}】，備品扣減 1` : '批次更換 (Batch Replaced)，備品扣減 1')
        : '批次更換（無備品庫存）',
    });

    updatedItems.push({ ...existing, ...updatedData, isStored: Boolean(existing.isStored) });
  }

  return c.json({ success: true, count: updatedItems.length, items: updatedItems });
});

// 4. Batch Stock Adjustment
itemsRouter.post('/batch-stock', async (c) => {
  const user = c.get('user')!;
  const { itemIds, delta } = await c.req.json<{ itemIds?: string[]; delta?: number }>();
  if (!Array.isArray(itemIds) || itemIds.length === 0 || typeof delta !== 'number' || !Number.isFinite(delta)) {
    return c.json({ error: '請提供物品 ID 清單與庫存調整數值' }, 400);
  }
  if (itemIds.length > MAX_BATCH_ITEMS) {
    return c.json({ error: `單次批次操作最多 ${MAX_BATCH_ITEMS} 筆` }, 400);
  }

  const db = getDb(c.env.DB);
  const nowIso = new Date().toISOString();
  const safeDelta = Math.trunc(delta);
  const updatedItems: any[] = [];

  for (const id of itemIds) {
    const access = await checkItemAccessStrict(db, id, user.id, 'edit');
    if (!access.item) continue;

    const existing = access.item;
    const newStock = Math.max(0, existing.backupStock + safeDelta);
    await db.update(items).set({ backupStock: newStock, updatedAt: nowIso }).where(eq(items.id, id));
    updatedItems.push({ ...existing, backupStock: newStock });
  }

  return c.json({ success: true, count: updatedItems.length, items: updatedItems });
});

// 5. Batch Delete
itemsRouter.post('/batch-delete', async (c) => {
  const user = c.get('user')!;
  const { itemIds } = await c.req.json<{ itemIds?: string[] }>();
  if (!Array.isArray(itemIds) || itemIds.length === 0) {
    return c.json({ error: '請提供要刪除的物品 ID 清單' }, 400);
  }
  if (itemIds.length > MAX_BATCH_ITEMS) {
    return c.json({ error: `單次批次操作最多 ${MAX_BATCH_ITEMS} 筆` }, 400);
  }

  const db = getDb(c.env.DB);
  const nowIso = new Date().toISOString();
  let deletedCount = 0;

  for (const id of itemIds) {
    const access = await checkItemAccessStrict(db, id, user.id, 'delete');
    if (!access.item) continue;

    await db.update(items).set({
      deletedAt: nowIso,
      calendarSequence: access.item.calendarSequence + 1,
      updatedAt: nowIso,
    }).where(eq(items.id, id));
    deletedCount++;
  }

  return c.json({ success: true, count: deletedCount });
});

// 6. Update existing item
itemsRouter.put('/:id', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const body = await c.req.json();
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'edit');
  if (!access.item) return c.json({ error: access.error || '無法修改物品' }, access.status as 403 | 404);

  if (body.imageUrl !== undefined && !isSafeImageUrl(body.imageUrl)) {
    return c.json({ error: '圖片連結格式不合法' }, 400);
  }
  if (body.startDate !== undefined && body.startDate !== '' && !isValidBusinessDate(body.startDate)) {
    return c.json({ error: '啟用日期格式必須為 YYYY-MM-DD' }, 400);
  }
  if (body.expiryDate !== undefined && body.expiryDate !== null && body.expiryDate !== '' && !isValidBusinessDate(body.expiryDate)) {
    return c.json({ error: '有效期限格式必須為 YYYY-MM-DD' }, 400);
  }
  if (body.warrantyDate !== undefined && body.warrantyDate !== null && body.warrantyDate !== '' && !isValidBusinessDate(body.warrantyDate)) {
    return c.json({ error: '保固期限格式必須為 YYYY-MM-DD' }, 400);
  }
  if (body.snoozeUntil !== undefined && body.snoozeUntil !== null && body.snoozeUntil !== '' && !isValidBusinessDate(body.snoozeUntil)) {
    return c.json({ error: '延後提醒日期格式必須為 YYYY-MM-DD' }, 400);
  }

  const existing = access.item;
  const nowIso = new Date().toISOString();

  let activeUnitsCount = body.activeUnits !== undefined ? Math.min(30, Math.max(1, Math.floor(Number(body.activeUnits) || 1))) : (existing.activeUnits ?? 1);
  let finalActiveUnitsDataStr = existing.activeUnitsData;
  let derivedStartDate = body.startDate || existing.startDate;

  if (body.activeUnitsData !== undefined) {
    if (body.activeUnitsData === null) {
      finalActiveUnitsDataStr = null;
    } else {
      const normalized = normalizeActiveUnitsPayload(
        body.activeUnitsData,
        body.startDate || existing.startDate,
        activeUnitsCount
      );
      activeUnitsCount = normalized.activeUnits;
      finalActiveUnitsDataStr = normalized.activeUnitsDataJson;
      if (normalized.activeUnitsList && normalized.activeUnitsList.length > 0) {
        derivedStartDate = normalized.earliestStartDate;
      }
    }
  }

  const updatedData: any = {
    name: body.name !== undefined ? String(body.name).trim() : existing.name,
    category: body.category || existing.category,
    trackingMode: body.trackingMode || existing.trackingMode,
    cycleDays: body.cycleDays !== undefined
      ? (body.cycleDays !== null ? Math.max(1, Math.floor(Number(body.cycleDays) || 1)) : null)
      : existing.cycleDays,
    startDate: derivedStartDate,
    paoMonths: body.paoMonths !== undefined
      ? (body.paoMonths !== null ? Math.max(1, Math.floor(Number(body.paoMonths) || 1)) : null)
      : existing.paoMonths,
    expiryDate: body.expiryDate !== undefined ? body.expiryDate : existing.expiryDate,
    warrantyDate: body.warrantyDate !== undefined ? body.warrantyDate : existing.warrantyDate,
    initialQuantity: body.initialQuantity !== undefined ? (body.initialQuantity !== null ? Math.max(1, Number(body.initialQuantity)) : null) : existing.initialQuantity,
    currentQuantity: body.currentQuantity !== undefined ? (body.currentQuantity !== null ? Math.max(0, Number(body.currentQuantity)) : null) : existing.currentQuantity,
    dailyUsage: body.dailyUsage !== undefined ? (body.dailyUsage !== null ? Math.max(0.01, Number(body.dailyUsage)) : null) : existing.dailyUsage,
    quantityUnit: body.quantityUnit !== undefined ? (body.quantityUnit?.trim() || null) : existing.quantityUnit,
    activeUnits: activeUnitsCount,
    activeUnitsData: finalActiveUnitsDataStr,
    backupStock: body.backupStock !== undefined ? Math.max(0, Math.floor(Number(body.backupStock) || 0)) : existing.backupStock,
    minStockAlert: body.minStockAlert !== undefined ? Math.max(0, Math.floor(Number(body.minStockAlert) || 0)) : existing.minStockAlert,
    price: body.price !== undefined ? (body.price === null ? null : Math.max(0, Math.round(Number(body.price)))) : existing.price,
    specModel: body.specModel !== undefined ? body.specModel?.trim() || null : existing.specModel,
    location: body.location !== undefined ? body.location?.trim() || null : existing.location,
    isStored: body.isStored !== undefined ? (body.isStored ? 1 : 0) : existing.isStored,
    snoozeUntil: body.snoozeUntil !== undefined ? body.snoozeUntil : existing.snoozeUntil,
    notes: body.notes !== undefined ? body.notes?.trim() || null : existing.notes,
    imageUrl: body.imageUrl !== undefined ? body.imageUrl : existing.imageUrl,
    calendarSequence: existing.calendarSequence + 1,
    updatedAt: nowIso,
    quantityUpdatedAt: (body.currentQuantity !== undefined && body.currentQuantity !== existing.currentQuantity)
      ? nowIso
      : (body.quantityUpdatedAt !== undefined ? body.quantityUpdatedAt : existing.quantityUpdatedAt),
  };

  if (body.stockId && body.stockId !== existing.stockId) {
    const targetMember = await db
      .select()
      .from(stockMembers)
      .where(and(eq(stockMembers.stockId, body.stockId), eq(stockMembers.userId, user.id)))
      .get();
    if (!targetMember || targetMember.role === 'viewer') {
      return c.json({ error: '您無權將物品移至目標倉庫' }, 403);
    }
    updatedData.stockId = body.stockId;
  }

  await db.update(items).set(updatedData).where(eq(items.id, itemId));

  return c.json({
    success: true,
    item: {
      ...existing,
      ...updatedData,
      isStored: Boolean(updatedData.isStored),
    },
  });
});

// 7. Start using a stored item
itemsRouter.post('/:id/start-using', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'edit');
  if (!access.item) return c.json({ error: access.error || '無法操作' }, access.status as 403 | 404);

  const existing = access.item;
  const nowIso = new Date().toISOString();
  const todayStr = businessDate();

  await db
    .update(items)
    .set({
      isStored: 0,
      startDate: todayStr,
      snoozeUntil: null,
      calendarSequence: existing.calendarSequence + 1,
      updatedAt: nowIso,
    })
    .where(eq(items.id, itemId));

  return c.json({
    success: true,
    message: '物品已開始使用！計時正式啟動',
    startDate: todayStr,
    isStored: false,
  });
});

// 8. Snooze reminder
itemsRouter.post('/:id/snooze', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const { days = 7 } = await c.req.json<{ days?: number }>();
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'edit');
  if (!access.item) return c.json({ error: access.error || '無法操作' }, access.status as 403 | 404);

  const existing = access.item;
  const safeDays = Math.min(365, Math.max(1, Math.floor(Number(days) || 7)));
  const snoozeUntilStr = addBusinessDays(new Date(), safeDays);
  const nowIso = new Date().toISOString();

  await db
    .update(items)
    .set({
      snoozeUntil: snoozeUntilStr,
      calendarSequence: existing.calendarSequence + 1,
      updatedAt: nowIso,
    })
    .where(eq(items.id, itemId));

  return c.json({
    success: true,
    message: `已延後提醒 ${safeDays} 天`,
    snoozeUntil: snoozeUntilStr,
  });
});

// 9. Soft Delete item
itemsRouter.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'delete');
  if (!access.item) return c.json({ error: access.error || '無法刪除' }, access.status as 403 | 404);

  const existing = access.item;
  const nowIso = new Date().toISOString();
  await db
    .update(items)
    .set({
      deletedAt: nowIso,
      calendarSequence: existing.calendarSequence + 1,
      updatedAt: nowIso,
    })
    .where(eq(items.id, itemId));

  return c.json({ success: true, message: '物品已刪除' });
});

// 10. One-tap "Mark Replaced Today" action (Supports targeted unit replacement via { unitId })
itemsRouter.post('/:id/replace', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const body = await c.req.json<{ unitId?: string }>().catch(() => ({ unitId: undefined }));
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'edit');
  if (!access.item) return c.json({ error: access.error || '無法操作' }, access.status as 403 | 404);

  const existing = access.item;
  if (existing.isStored || (existing.trackingMode !== 'cycle' && existing.trackingMode !== 'pao' && existing.trackingMode !== 'quantity')) {
    return c.json({ error: '只有啟用中的週期、開封保存期或數量耗用物品可以標記更換' }, 400);
  }
  const nowIso = new Date().toISOString();
  const todayStr = businessDate();
  const newStock = Math.max(0, existing.backupStock - 1);
  const unitResult = applyUnitReplacement(existing.activeUnitsData, body?.unitId, todayStr);
  const resetQty = existing.trackingMode === 'quantity'
    ? (unitResult.isMultiUnit ? existing.currentQuantity : (existing.initialQuantity ?? 60))
    : null;

  await db
    .update(items)
    .set({
      startDate: unitResult.newStartDate,
      backupStock: newStock,
      currentQuantity: resetQty,
      activeUnitsData: unitResult.units.length > 0 ? unitResult.updatedUnitsDataJson : existing.activeUnitsData,
      snoozeUntil: null,
      calendarSequence: existing.calendarSequence + 1,
      updatedAt: nowIso,
      quantityUpdatedAt: nowIso,
    })
    .where(eq(items.id, itemId));

  const historyRecord = {
    id: crypto.randomUUID(),
    itemId: existing.id,
    userId: user.id,
    replacedByUserId: user.id,
    replacedAt: nowIso,
    previousStartDate: existing.startDate,
    stockAfterReplace: newStock,
    notes: unitResult.replacedUnitLabel
      ? `已換新【${unitResult.replacedUnitLabel}】（維持 ${existing.activeUnits || unitResult.units.length} 在用），備品扣減 1`
      : (existing.trackingMode === 'quantity'
        ? (existing.backupStock > 0
            ? (existing.activeUnits && existing.activeUnits > 1
                ? `已開啟新備品替換 1 ${existing.quantityUnit === '顆' ? '瓶' : (existing.quantityUnit || '包')}（維持 ${existing.activeUnits} ${existing.quantityUnit || '包'}在用），備品扣減 1`
                : `已開啟新一${existing.quantityUnit === '顆' ? '瓶' : '包'}，備品扣減 1`)
            : '已重置數量，備品已耗盡')
        : (existing.backupStock > 0
            ? (existing.activeUnits && existing.activeUnits > 1
                ? `已開封新備品替換 1 件（維持 ${existing.activeUnits} 件在用），備品扣減 1`
                : '已扣減 1 個備品庫存')
            : '無備品庫存（需採購）')),
  };
  await db.insert(itemHistory).values(historyRecord);

  return c.json({
    success: true,
    message: unitResult.replacedUnitLabel
      ? `已換新【${unitResult.replacedUnitLabel}】！`
      : (existing.activeUnits && existing.activeUnits > 1
          ? (existing.trackingMode === 'quantity' ? `已開啟新備品（維持 ${existing.activeUnits} 在用）！` : `已開封新備品（維持 ${existing.activeUnits} 在用）！`)
          : (existing.trackingMode === 'quantity' ? '已開啟新備品！容量已重置' : '已記錄更換！計時器已重置')),
    newStock,
    startDate: unitResult.newStartDate,
    activeUnitsData: unitResult.units.length > 0 ? unitResult.units : null,
    currentQuantity: resetQty,
  });
});

// 11. Consume quantity (e.g. -2 fish oil pills or -1 trash bag)
itemsRouter.post('/:id/consume', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const body = await c.req.json<{ amount?: number }>().catch(() => ({ amount: undefined }));
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'edit');
  if (!access.item) return c.json({ error: access.error || '無法操作' }, access.status as 403 | 404);

  const existing = access.item;
  if (existing.isStored || existing.trackingMode !== 'quantity') {
    return c.json({ error: '只有啟用中的數量耗用物品可以記錄耗用' }, 400);
  }

  const consumeAmount = Math.max(0.01, body.amount ?? existing.dailyUsage ?? 1);
  const now = new Date();
  const status = computeItemStatus({ ...existing, isStored: Boolean(existing.isStored) }, now);
  const currentRem = status.remainingQuantity ?? existing.initialQuantity ?? 60;
  const newCurrentQuantity = Math.max(0, Math.round((currentRem - consumeAmount) * 100) / 100);
  const nowIso = now.toISOString();

  await db
    .update(items)
    .set({
      currentQuantity: newCurrentQuantity,
      calendarSequence: existing.calendarSequence + 1,
      updatedAt: nowIso,
      quantityUpdatedAt: nowIso,
    })
    .where(eq(items.id, itemId));

  return c.json({
    success: true,
    message: `已記錄耗用 ${consumeAmount} ${existing.quantityUnit || '個'}`,
    currentQuantity: newCurrentQuantity,
  });
});

// 12. Undo replace operation (server-verified against latest replacement history row)
itemsRouter.post('/:id/undo-replace', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const body: {
    previousStartDate?: string;
    previousSnoozeUntil?: string | null;
    previousCurrentQuantity?: number | null;
    previousQuantityUpdatedAt?: string | null;
    previousActiveUnitsData?: string | null;
  } = await c.req.json().catch(() => ({}));
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'edit');
  if (!access.item) return c.json({ error: access.error || '無法操作' }, access.status as 403 | 404);

  const existing = access.item;
  const nowIso = new Date().toISOString();

  // Only roll back the caller's most recent non-restock replacement entry
  const latestHistory = await db
    .select()
    .from(itemHistory)
    .where(eq(itemHistory.itemId, itemId))
    .orderBy(desc(itemHistory.replacedAt))
    .limit(1)
    .get();

  const isRestockLog = Boolean(latestHistory?.notes?.includes('補充備品庫存') || latestHistory?.notes?.includes('調整備品庫存'));
  if (!latestHistory || isRestockLog) {
    return c.json({ error: '找不到可復原的更換紀錄' }, 404);
  }
  if (access.role === 'member' && latestHistory.replacedByUserId && latestHistory.replacedByUserId !== user.id) {
    return c.json({ error: '僅能復原自己最近的更換操作' }, 403);
  }

  // Derive restored stock strictly on the server (never trust client-supplied previousBackupStock)
  const deductedStock = Boolean(
    latestHistory.notes?.includes('備品扣減 1') || latestHistory.notes?.includes('已扣減 1 個備品庫存')
  );
  const restoredStock = deductedStock ? existing.backupStock + 1 : existing.backupStock;
  const restoredStartDate = latestHistory.previousStartDate || (isValidBusinessDate(body.previousStartDate) ? body.previousStartDate : existing.startDate);
  const restoredSnooze = body.previousSnoozeUntil !== undefined
    ? (body.previousSnoozeUntil === null || isValidBusinessDate(body.previousSnoozeUntil) ? body.previousSnoozeUntil : existing.snoozeUntil)
    : existing.snoozeUntil;
  const restoredQuantity = existing.trackingMode === 'quantity' && typeof body.previousCurrentQuantity === 'number' && Number.isFinite(body.previousCurrentQuantity)
    ? Math.max(0, Math.min(existing.initialQuantity ?? 999999, body.previousCurrentQuantity))
    : existing.currentQuantity;
  const restoredQuantityUpdatedAt = body.previousQuantityUpdatedAt !== undefined
    ? body.previousQuantityUpdatedAt
    : existing.quantityUpdatedAt;
  const restoredActiveUnitsData = body.previousActiveUnitsData !== undefined
    ? normalizeActiveUnitsPayload(body.previousActiveUnitsData, restoredStartDate, existing.activeUnits).activeUnitsDataJson
    : existing.activeUnitsData;

  await db
    .update(items)
    .set({
      startDate: restoredStartDate,
      backupStock: restoredStock,
      currentQuantity: restoredQuantity,
      quantityUpdatedAt: restoredQuantityUpdatedAt,
      activeUnitsData: restoredActiveUnitsData,
      snoozeUntil: restoredSnooze,
      calendarSequence: existing.calendarSequence + 1,
      updatedAt: nowIso,
    })
    .where(eq(items.id, itemId));

  await db.delete(itemHistory).where(eq(itemHistory.id, latestHistory.id));

  return c.json({
    success: true,
    message: '已成功復原更換狀態',
    item: {
      ...existing,
      startDate: restoredStartDate,
      backupStock: restoredStock,
      currentQuantity: restoredQuantity,
      quantityUpdatedAt: restoredQuantityUpdatedAt,
      activeUnitsData: restoredActiveUnitsData,
      snoozeUntil: restoredSnooze,
      isStored: Boolean(existing.isStored),
    },
  });
});

// 13. Adjust backup stock count directly
itemsRouter.post('/:id/stock', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const { delta, count } = await c.req.json<{ delta?: number; count?: number }>();
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'edit');
  if (!access.item) return c.json({ error: access.error || '無法操作' }, access.status as 403 | 404);

  const existing = access.item;
  let newStock = existing.backupStock;
  if (count !== undefined && Number.isFinite(count)) {
    newStock = Math.max(0, Math.trunc(count));
  } else if (delta !== undefined && Number.isFinite(delta)) {
    newStock = Math.max(0, existing.backupStock + Math.trunc(delta));
  }

  const nowIso = new Date().toISOString();
  await db
    .update(items)
    .set({
      backupStock: newStock,
      updatedAt: nowIso,
    })
    .where(eq(items.id, itemId));

  return c.json({ success: true, backupStock: newStock });
});

// 14. Get replacement history for an item
itemsRouter.get('/:id/history', async (c) => {
  const user = c.get('user')!;
  const itemId = c.req.param('id');
  const db = getDb(c.env.DB);

  const access = await checkItemAccessStrict(db, itemId, user.id, 'view');
  if (!access.item) return c.json({ error: access.error || '無法讀取' }, access.status as 403 | 404);

  const rawHistory = await (db as any)
    .select({
      id: itemHistory.id,
      itemId: itemHistory.itemId,
      userId: itemHistory.userId,
      replacedByUserId: itemHistory.replacedByUserId,
      replacedAt: itemHistory.replacedAt,
      previousStartDate: itemHistory.previousStartDate,
      stockAfterReplace: itemHistory.stockAfterReplace,
      notes: itemHistory.notes,
      userEmail: users.email,
    })
    .from(itemHistory)
    .leftJoin(users, eq(itemHistory.replacedByUserId, users.id))
    .where(eq(itemHistory.itemId, itemId))
    .orderBy(desc(itemHistory.replacedAt))
    .all();

  const historyList = rawHistory.map((h: any) => ({
    id: h.id,
    itemId: h.itemId,
    userId: h.userId,
    replacedByUserId: h.replacedByUserId,
    replacedByNickname: h.userEmail ? h.userEmail.split('@')[0] : null,
    replacedAt: h.replacedAt,
    previousStartDate: h.previousStartDate,
    stockAfterReplace: h.stockAfterReplace,
    notes: h.notes,
  }));

  return c.json({ history: historyList });
});

