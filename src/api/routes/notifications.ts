import { Hono } from 'hono';
import { eq, isNull } from 'drizzle-orm';
import webpush from 'web-push';
import { HonoEnv } from '../types.ts';
import { requireAuth } from '../middleware/auth.ts';
import { getDb, users, items, notificationSettings, pushSubscriptions, stocks, stockMembers } from '../db/index.ts';
import { computeItemStatus } from '../../shared/lifecycle.ts';
import { TrackingMode } from '../../shared/types.ts';
import { BUSINESS_TIME_ZONE, businessDate } from '../../shared/date.ts';
import { constantTimeEqual } from '../utils/auth.ts';

export const notificationsRouter = new Hono<HonoEnv>();

// HTML escaping helper (SEC-05 Fixed)
function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatNotificationDays(daysRemaining: number): string {
  if (daysRemaining === 0) return '今日到期';
  if (daysRemaining < 0) return `已過期 ${Math.abs(daysRemaining)} 天`;
  return `剩餘 ${daysRemaining} 天`;
}

function currentTaipeiHour(now: Date = new Date()): number {
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: BUSINESS_TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  return parseInt(hourStr, 10);
}

// 1. Get Notification Settings
notificationsRouter.get('/settings', requireAuth, async (c) => {
  const user = c.get('user')!;
  const db = getDb(c.env.DB);

  let settings = await db
    .select()
    .from(notificationSettings)
    .where(eq(notificationSettings.userId, user.id))
    .get();

  if (!settings) {
    const nowIso = new Date().toISOString();
    settings = {
      userId: user.id,
      emailEnabled: 1,
      pushEnabled: 1,
      warningDaysBefore: 3,
      warningDayOf: 1,
      preferredHour: 9,
      cycleExpiryAlert: 1,
      stockLowAlert: 1,
      usageLowAlert: 1,
      expiryWarningDays: 7,
      updatedAt: nowIso,
    };
    try {
      await db.insert(notificationSettings).values(settings);
    } catch {
      // Ignore if row already exists
    }
  }

  return c.json({
    settings: {
      emailEnabled: Boolean(settings.emailEnabled),
      pushEnabled: Boolean(settings.pushEnabled),
      warningDaysBefore: settings.warningDaysBefore ?? 3,
      warningDayOf: Boolean(settings.warningDayOf),
      preferredHour: settings.preferredHour ?? 9,
      cycleExpiryAlert: settings.cycleExpiryAlert !== undefined ? Boolean(settings.cycleExpiryAlert) : true,
      stockLowAlert: settings.stockLowAlert !== undefined ? Boolean(settings.stockLowAlert) : true,
      usageLowAlert: settings.usageLowAlert !== undefined ? Boolean(settings.usageLowAlert) : true,
      expiryWarningDays: settings.expiryWarningDays ?? 7,
    },
  });
});

// 2. Update Notification Settings
notificationsRouter.put('/settings', requireAuth, async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json<{
    emailEnabled?: boolean;
    pushEnabled?: boolean;
    warningDaysBefore?: number;
    warningDayOf?: boolean;
    preferredHour?: number;
    cycleExpiryAlert?: boolean;
    stockLowAlert?: boolean;
    usageLowAlert?: boolean;
    expiryWarningDays?: number;
  }>();

  const db = getDb(c.env.DB);
  const nowIso = new Date().toISOString();
  const clampedHour = body.preferredHour !== undefined
    ? Math.min(23, Math.max(0, Math.floor(Number(body.preferredHour))))
    : undefined;
  const clampedWarningDays = body.warningDaysBefore !== undefined
    ? Math.min(90, Math.max(0, Math.floor(Number(body.warningDaysBefore))))
    : undefined;
  const clampedExpiryDays = body.expiryWarningDays !== undefined
    ? Math.min(180, Math.max(0, Math.floor(Number(body.expiryWarningDays))))
    : undefined;

  await db
    .update(notificationSettings)
    .set({
      emailEnabled: body.emailEnabled !== undefined ? (body.emailEnabled ? 1 : 0) : undefined,
      pushEnabled: body.pushEnabled !== undefined ? (body.pushEnabled ? 1 : 0) : undefined,
      warningDaysBefore: clampedWarningDays,
      warningDayOf: body.warningDayOf !== undefined ? (body.warningDayOf ? 1 : 0) : undefined,
      preferredHour: clampedHour,
      cycleExpiryAlert: body.cycleExpiryAlert !== undefined ? (body.cycleExpiryAlert ? 1 : 0) : undefined,
      stockLowAlert: body.stockLowAlert !== undefined ? (body.stockLowAlert ? 1 : 0) : undefined,
      usageLowAlert: body.usageLowAlert !== undefined ? (body.usageLowAlert ? 1 : 0) : undefined,
      expiryWarningDays: clampedExpiryDays,
      updatedAt: nowIso,
    })
    .where(eq(notificationSettings.userId, user.id));

  return c.json({ success: true, message: '通知偏好已儲存' });
});

// 3. Get VAPID Public Key for Web Push (fail cleanly when unconfigured)
notificationsRouter.get('/vapid-key', async (c) => {
  const vapidPublicKey = c.env.VAPID_PUBLIC_KEY?.trim();
  if (!vapidPublicKey) {
    return c.json({ error: '此環境尚未設定 Web Push VAPID 金鑰', publicKey: null }, 503);
  }
  return c.json({ publicKey: vapidPublicKey });
});

// 4. Register Web Push Subscription (reject cross-user endpoint hijacking)
function normalizePushKey(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed)) return null;
  // Reject mixed standard Base64 and Base64URL alphabets in the same token
  if (/[+/]/.test(trimmed) && /[-_]/.test(trimmed)) return null;
  const standardBase64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  const padded = standardBase64.length % 4 === 0
    ? standardBase64
    : standardBase64 + '='.repeat(4 - (standardBase64.length % 4));
  try {
    const decoded = atob(padded);
    if (decoded.length === 0) return null;
    return trimmed.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  } catch {
    return null;
  }
}

notificationsRouter.post('/push-subscribe', requireAuth, async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json<{
    endpoint?: unknown;
    keys?: {
      p256dh?: unknown;
      auth?: unknown;
    };
  }>();

  if (
    typeof body.endpoint !== 'string' ||
    typeof body.keys?.p256dh !== 'string' ||
    typeof body.keys?.auth !== 'string' ||
    !body.endpoint.trim() ||
    !body.keys.p256dh.trim() ||
    !body.keys.auth.trim()
  ) {
    return c.json({ error: '無效的 Push 訂閱參數' }, 400);
  }

  const endpoint = body.endpoint.trim();
  if (endpoint.length > 2048) {
    return c.json({ error: 'Push endpoint 長度超過限制' }, 400);
  }
  if (body.keys.p256dh.length > 256 || body.keys.auth.length > 128) {
    return c.json({ error: 'Push 訂閱金鑰長度超過限制' }, 400);
  }
  const normalizedP256dh = normalizePushKey(body.keys.p256dh);
  const normalizedAuth = normalizePushKey(body.keys.auth);
  if (!normalizedP256dh || !normalizedAuth) {
    return c.json({ error: 'Push 訂閱金鑰格式無效' }, 400);
  }

  try {
    const parsedEndpoint = new URL(endpoint);
    if (parsedEndpoint.protocol !== 'https:') {
      return c.json({ error: 'Push endpoint 必須使用 HTTPS' }, 400);
    }
  } catch {
    return c.json({ error: '無效的 Push endpoint URL' }, 400);
  }

  const db = getDb(c.env.DB);
  const nowIso = new Date().toISOString();

  const existing = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, endpoint))
    .get();

  if (existing) {
    if (existing.userId !== user.id) {
      return c.json({ error: '此推播訂閱端點已被其他帳戶使用' }, 403);
    }
    await db
      .update(pushSubscriptions)
      .set({
        p256dh: normalizedP256dh,
        auth: normalizedAuth,
      })
      .where(eq(pushSubscriptions.endpoint, endpoint));
  } else {
    await db.insert(pushSubscriptions).values({
      id: crypto.randomUUID(),
      userId: user.id,
      endpoint,
      p256dh: normalizedP256dh,
      auth: normalizedAuth,
      createdAt: nowIso,
    });
  }

  return c.json({ success: true, message: 'Web Push 裝置訂閱成功' });
});

// 5. Scheduled Cron Notification Dispatcher (bulk preloaded, no O(U×I) scans)
export async function dispatchScheduledNotifications(
  env: HonoEnv['Bindings'],
  options?: { ignorePreferredHour?: boolean }
) {
  const db = getDb(env.DB);
  const now = new Date();
  const todayStr = businessDate(now);
  const taipeiHour = currentTaipeiHour(now);

  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(
      env.VAPID_SUBJECT || 'mailto:support@afterbuy.app',
      env.VAPID_PUBLIC_KEY,
      env.VAPID_PRIVATE_KEY
    );
  }

  // Bulk preload all required data once
  const [allUsers, allSettings, allMemberships, allItems, allPushSubs] = await Promise.all([
    db.select().from(users).all(),
    db.select().from(notificationSettings).all(),
    (db as any)
      .select({
        userId: stockMembers.userId,
        stockId: stockMembers.stockId,
        stockName: stocks.name,
      })
      .from(stockMembers)
      .innerJoin(stocks, eq(stockMembers.stockId, stocks.id))
      .where(isNull(stocks.deletedAt))
      .all(),
    db.select().from(items).where(isNull(items.deletedAt)).all(),
    db.select().from(pushSubscriptions).all(),
  ]);

  const settingsByUser = new Map<string, (typeof allSettings)[number]>();
  for (const s of allSettings) settingsByUser.set(s.userId, s);

  const stockAccessByUser = new Map<string, Map<string, string>>();
  for (const m of allMemberships) {
    let userStocks = stockAccessByUser.get(m.userId);
    if (!userStocks) {
      userStocks = new Map<string, string>();
      stockAccessByUser.set(m.userId, userStocks);
    }
    userStocks.set(m.stockId, m.stockName);
  }

  const itemsByStock = new Map<string, typeof allItems>();
  const orphanItemsByUser = new Map<string, typeof allItems>();
  for (const it of allItems) {
    if (it.stockId) {
      const list = itemsByStock.get(it.stockId) || [];
      list.push(it);
      itemsByStock.set(it.stockId, list);
    } else {
      const list = orphanItemsByUser.get(it.userId) || [];
      list.push(it);
      orphanItemsByUser.set(it.userId, list);
    }
  }

  const subsByUser = new Map<string, typeof allPushSubs>();
  for (const sub of allPushSubs) {
    const list = subsByUser.get(sub.userId) || [];
    list.push(sub);
    subsByUser.set(sub.userId, list);
  }

  for (const u of allUsers) {
    const settings = settingsByUser.get(u.id);
    const preferredHour = settings?.preferredHour ?? 9;

    // Respect preferredHour when running on hourly cron (manual triggers can opt out)
    if (!options?.ignorePreferredHour && preferredHour !== taipeiHour) {
      continue;
    }

    const cycleExpiryAlert = settings?.cycleExpiryAlert !== undefined ? Boolean(settings.cycleExpiryAlert) : true;
    const stockLowAlert = settings?.stockLowAlert !== undefined ? Boolean(settings.stockLowAlert) : true;
    const usageLowAlert = settings?.usageLowAlert !== undefined ? Boolean(settings.usageLowAlert) : true;
    const warningDays = settings?.warningDaysBefore ?? 3;
    const warningDayOf = settings?.warningDayOf !== undefined ? Boolean(settings.warningDayOf) : true;
    const expiryWarningDays = settings?.expiryWarningDays ?? 7;
    const emailEnabled = settings ? Boolean(settings.emailEnabled) : true;
    const pushEnabled = settings ? Boolean(settings.pushEnabled) : true;

    const stockNameMap = stockAccessByUser.get(u.id) || new Map<string, string>();
    const userItems: typeof allItems = [];
    for (const stockId of stockNameMap.keys()) {
      const stockItems = itemsByStock.get(stockId);
      if (stockItems) userItems.push(...stockItems);
    }
    const orphanItems = orphanItemsByUser.get(u.id);
    if (orphanItems) userItems.push(...orphanItems);

    const cycleExpiryItems: Array<{ item: typeof items.$inferSelect; daysRemaining: number; nextDue: string; stockName: string }> = [];
    const lowStockItems: Array<{ item: typeof items.$inferSelect; backupStock: number; minStock: number; stockName: string }> = [];
    const lowUsageItems: Array<{ item: typeof items.$inferSelect; remainingQty: number; remainingDays: number; stockName: string; unit: string }> = [];

    for (const item of userItems) {
      const stockName = (item.stockId && stockNameMap.get(item.stockId)) || '甜蜜的家';

      // Dimension 2: Backup stock alert
      if (stockLowAlert) {
        const minStock = item.minStockAlert ?? 1;
        if (item.backupStock < minStock) {
          lowStockItems.push({
            item,
            backupStock: item.backupStock,
            minStock,
            stockName,
          });
        }
      }

      const status = computeItemStatus(
        {
          trackingMode: item.trackingMode as TrackingMode,
          startDate: item.startDate,
          cycleDays: item.cycleDays,
          paoMonths: item.paoMonths,
          expiryDate: item.expiryDate,
          warrantyDate: item.warrantyDate,
          initialQuantity: item.initialQuantity,
          currentQuantity: item.currentQuantity,
          dailyUsage: item.dailyUsage,
          quantityUnit: item.quantityUnit,
          activeUnits: item.activeUnits,
          activeUnitsData: item.activeUnitsData,
          backupStock: item.backupStock,
          minStockAlert: item.minStockAlert,
          isStored: Boolean(item.isStored),
          snoozeUntil: item.snoozeUntil,
          updatedAt: item.updatedAt,
          quantityUpdatedAt: item.quantityUpdatedAt,
        },
        now
      );

      // Dimension 3: Quantity depletion alert (uses calibrated computeItemStatus)
      if (item.trackingMode === 'quantity') {
        if (usageLowAlert && !item.isStored && (!item.snoozeUntil || item.snoozeUntil <= todayStr)) {
          const remainingQty = status.remainingQuantity ?? 0;
          const remainingDays = status.remainingDays;
          const isDueTodayBlocked = remainingDays === 0 && !warningDayOf && remainingQty > 0;
          if (!isDueTodayBlocked && (remainingDays <= warningDays || remainingQty <= 0)) {
            lowUsageItems.push({
              item,
              remainingQty: Math.round(remainingQty * 10) / 10,
              remainingDays,
              stockName,
              unit: item.quantityUnit || '顆',
            });
          }
        }
      } else {
        // Dimension 1: Cycle / PAO / Expiry / Warranty alert
        if (cycleExpiryAlert) {
          if (item.isStored && item.trackingMode !== 'expiry' && item.trackingMode !== 'warranty') continue;
          if (item.snoozeUntil && item.snoozeUntil > todayStr) continue;

          const daysRemaining = status.remainingDays;
          const thresholdDays = item.trackingMode === 'expiry' ? expiryWarningDays : warningDays;
          if (daysRemaining === 0 && !warningDayOf) continue;

          if (daysRemaining <= thresholdDays) {
            cycleExpiryItems.push({ item, daysRemaining, nextDue: status.nextDueDate, stockName });
          }
        }
      }
    }

    const totalUrgent = cycleExpiryItems.length + lowStockItems.length + lowUsageItems.length;
    if (totalUrgent === 0) continue;

    // A. Send Web Push
    if (pushEnabled && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
      const subs = subsByUser.get(u.id) || [];
      for (const sub of subs) {
        try {
          const parts: string[] = [];
          if (cycleExpiryItems.length > 0) parts.push(`${cycleExpiryItems.length} 項到期`);
          if (lowStockItems.length > 0) parts.push(`${lowStockItems.length} 項缺備品`);
          if (lowUsageItems.length > 0) parts.push(`${lowUsageItems.length} 項用量偏低`);

          let title = `【補貨日記】您有 ${totalUrgent} 項生活提醒（${parts.join('、')}）`;
          if (totalUrgent === 1) {
            if (cycleExpiryItems[0]) title = `【到期】[${cycleExpiryItems[0].stockName}] ${cycleExpiryItems[0].item.name} 該換了！`;
            else if (lowStockItems[0]) title = `【缺備品】[${lowStockItems[0].stockName}] ${lowStockItems[0].item.name} 備品不足需補貨！`;
            else if (lowUsageItems[0]) title = `【用量告急】[${lowUsageItems[0].stockName}] ${lowUsageItems[0].item.name} 即將用完！`;
          }

          const bodyParts: string[] = [];
          cycleExpiryItems.slice(0, 2).forEach((i) => bodyParts.push(`⏳ ${i.item.name} (${formatNotificationDays(i.daysRemaining)})`));
          lowStockItems.slice(0, 2).forEach((i) => bodyParts.push(`📦 ${i.item.name} (剩 ${i.backupStock} 備品)`));
          lowUsageItems.slice(0, 2).forEach((i) => bodyParts.push(`💧 ${i.item.name} (剩 ${i.remainingQty} ${i.unit})`));
          const body = bodyParts.join(' · ');

          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            JSON.stringify({
              title,
              body,
              url: env.APP_ORIGIN || 'https://afterbuy.app',
            })
          );
        } catch (err: any) {
          if (err.statusCode === 410 || err.statusCode === 404) {
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).run();
          }
        }
      }
    }

    // B. Send Email Digest
    if (emailEnabled && env.RESEND_API_KEY) {
      try {
        const sectionsHtml: string[] = [];

        if (cycleExpiryItems.length > 0) {
          const rows = cycleExpiryItems.map((i) => `
            <tr style="border-bottom: 1px solid #334155;">
              <td style="padding: 10px 8px; font-weight: 600; color: #f8fafc;">
                <span style="font-size: 11px; background: #334155; color: #FB923C; padding: 2px 6px; border-radius: 4px; margin-right: 6px;">${escapeHtml(i.stockName)}</span>
                ${escapeHtml(i.item.name)}
              </td>
              <td style="padding: 10px 8px; color: ${i.daysRemaining <= 0 ? '#f43f5e' : '#f59e0b'};">
                ${i.daysRemaining === 0 ? '🔥 今日到期' : i.daysRemaining < 0 ? `🔥 已過期 ${Math.abs(i.daysRemaining)} 天` : `⏳ 剩餘 ${i.daysRemaining} 天`}
              </td>
              <td style="padding: 10px 8px; color: #94a3b8;">備品: ${i.item.backupStock}</td>
            </tr>
          `).join('');

          sectionsHtml.push(`
            <div style="margin-bottom: 20px;">
              <h3 style="color: #f59e0b; margin: 0 0 10px 0; font-size: 14px; font-weight: bold; border-bottom: 1px solid #334155; padding-bottom: 6px;">
                📅 到期更換提醒 (${cycleExpiryItems.length} 項)
              </h3>
              <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
                <tbody>${rows}</tbody>
              </table>
            </div>
          `);
        }

        if (lowStockItems.length > 0) {
          const rows = lowStockItems.map((i) => `
            <tr style="border-bottom: 1px solid #334155;">
              <td style="padding: 10px 8px; font-weight: 600; color: #f8fafc;">
                <span style="font-size: 11px; background: #334155; color: #38bdf8; padding: 2px 6px; border-radius: 4px; margin-right: 6px;">${escapeHtml(i.stockName)}</span>
                ${escapeHtml(i.item.name)}
              </td>
              <td style="padding: 10px 8px; color: #f43f5e; font-weight: bold;">
                現存備品: ${i.backupStock}
              </td>
              <td style="padding: 10px 8px; color: #94a3b8;">安全庫存門檻: ${i.minStock} (請補貨)</td>
            </tr>
          `).join('');

          sectionsHtml.push(`
            <div style="margin-bottom: 20px;">
              <h3 style="color: #38bdf8; margin: 0 0 10px 0; font-size: 14px; font-weight: bold; border-bottom: 1px solid #334155; padding-bottom: 6px;">
                📦 備品庫存提醒 (${lowStockItems.length} 項低於安全庫存)
              </h3>
              <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
                <tbody>${rows}</tbody>
              </table>
            </div>
          `);
        }

        if (lowUsageItems.length > 0) {
          const rows = lowUsageItems.map((i) => `
            <tr style="border-bottom: 1px solid #334155;">
              <td style="padding: 10px 8px; font-weight: 600; color: #f8fafc;">
                <span style="font-size: 11px; background: #334155; color: #a78bfa; padding: 2px 6px; border-radius: 4px; margin-right: 6px;">${escapeHtml(i.stockName)}</span>
                ${escapeHtml(i.item.name)}
              </td>
              <td style="padding: 10px 8px; color: #a78bfa; font-weight: bold;">
                剩餘 ${i.remainingQty} ${escapeHtml(i.unit)}
              </td>
              <td style="padding: 10px 8px; color: #94a3b8;">預估可用: ${i.remainingDays} 天</td>
            </tr>
          `).join('');

          sectionsHtml.push(`
            <div style="margin-bottom: 20px;">
              <h3 style="color: #a78bfa; margin: 0 0 10px 0; font-size: 14px; font-weight: bold; border-bottom: 1px solid #334155; padding-bottom: 6px;">
                💧 用量快用完提醒 (${lowUsageItems.length} 項即將用罄)
              </h3>
              <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
                <tbody>${rows}</tbody>
              </table>
            </div>
          `);
        }

        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: env.EMAIL_FROM || '補貨日記 <notifications@vip.david888.com>',
            to: [u.email],
            subject: `【補貨日記 晨間提醒】您有 ${totalUrgent} 項耗材、備品或用量提醒`,
            html: `
              <div style="font-family: sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; background: #0f172a; color: #f8fafc; border-radius: 12px;">
                <h2 style="color: #FB923C; margin-bottom: 8px;">補貨日記 晨間更換與庫存提醒</h2>
                <p style="color: #94a3b8; font-size: 14px; margin-bottom: 20px;">早安！以下是您所屬倉庫中需要注意的耗材更換、備品不足與用量預警：</p>
                ${sectionsHtml.join('')}
                <div style="text-align: center; margin-top: 24px;">
                  <a href="${env.APP_ORIGIN || 'https://afterbuy.app'}" style="display: inline-block; background: #FB923C; color: #0f172a; font-weight: bold; padding: 12px 24px; border-radius: 8px; text-decoration: none;">開啟 補貨日記 處理</a>
                </div>
              </div>
            `,
          }),
        });
      } catch (err) {
        console.error('Failed to send daily digest email:', err);
      }
    }
  }
}

// 6. Cron trigger HTTP endpoint (fail-closed + constant-time comparison)
notificationsRouter.post('/cron-trigger', async (c) => {
  const expectedSecret = c.env.CRON_SECRET?.trim();
  if (!expectedSecret) {
    return c.json({ error: '伺服器未設定 CRON_SECRET' }, 503);
  }

  const authHeader = c.req.header('Authorization') || '';
  const expectedBearer = `Bearer ${expectedSecret}`;
  if (!constantTimeEqual(authHeader, expectedBearer)) {
    return c.json({ error: '401 Unauthorized' }, 401);
  }

  await dispatchScheduledNotifications(c.env, { ignorePreferredHour: true });
  return c.json({ success: true, message: '排程通知處理完畢' });
});

