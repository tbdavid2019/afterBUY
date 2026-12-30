import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import {
  constantTimeEqual,
  createSessionToken,
  hmacHex,
  isSafeImageUrl,
  verifySessionToken,
} from '../src/api/utils/auth.ts';
import { isValidBusinessDate, parseBusinessDate } from '../src/shared/date.ts';
import { addBusinessMonths, formatRemainingDaysText, parseActiveUnitsData } from '../src/shared/lifecycle.ts';
import {
  applyUnitReplacement,
  getAccessibleItemsForUser,
  normalizeActiveUnitsPayload,
  runAtomicBatch,
} from '../src/api/services/itemsService.ts';
import { buildDailyDigestEmail } from '../src/api/utils/digestEmail.ts';
import { CATEGORIES, ITEM_PRESETS } from '../src/shared/presets.ts';
import { sortDashboardItems } from '../src/client/utils/sortItems.ts';
import { apiKeysRouter, resolvePatExpiration } from '../src/api/routes/apiKeys.ts';
import { requireAuth } from '../src/api/middleware/auth.ts';
import type { HonoEnv } from '../src/api/types.ts';
import type { ItemResponse } from '../src/shared/types.ts';

describe('Security, Date & Service Audit Fixes', () => {
  it('fails closed when SESSION_SECRET is missing', async () => {
    const user = { id: 'u1', email: 'a@example.com', calendarToken: 'cal', isVip: false };
    await assert.rejects(() => createSessionToken(user, undefined), /SESSION_SECRET/);
    assert.equal(await verifySessionToken('abc.def', undefined), null);
    assert.equal(await verifySessionToken('abc.def', ''), null);
  });

  it('produces deterministic HMAC hex and compares in constant time', async () => {
    const a = await hmacHex('a@example.com:123456', 'pepper');
    const b = await hmacHex('a@example.com:123456', 'pepper');
    const c = await hmacHex('a@example.com:654321', 'pepper');
    assert.equal(constantTimeEqual(a, b), true);
    assert.equal(constantTimeEqual(a, c), false);
    assert.equal(constantTimeEqual('short', 'longer'), false);
  });

  it('rejects unsafe imageUrl schemes and allows trusted paths', () => {
    assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
    assert.equal(isSafeImageUrl('http://insecure.example/img.png'), false);
    assert.equal(isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isSafeImageUrl('https://cdn.example.com/photo.jpg'), true);
    assert.equal(isSafeImageUrl('/api/media/photos/abc.png'), true);
    assert.equal(isSafeImageUrl('/images/items/tooth.png'), true);
    assert.equal(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
    assert.equal(isSafeImageUrl(null), true);
    assert.equal(isSafeImageUrl(''), true);
  });

  it('validates business dates strictly and rejects invalid calendar dates', () => {
    assert.equal(isValidBusinessDate('2026-02-28'), true);
    assert.equal(isValidBusinessDate('2024-02-29'), true);
    assert.equal(isValidBusinessDate('2026-02-29'), false);
    assert.equal(isValidBusinessDate('2026-13-01'), false);
    assert.equal(isValidBusinessDate('not-a-date'), false);
    assert.equal(Number.isNaN(parseBusinessDate('2026-02-31').getTime()), true);
  });

  it('clamps month-end arithmetic in addBusinessMonths', () => {
    assert.equal(addBusinessMonths('2026-01-31', 1), '2026-02-28');
    assert.equal(addBusinessMonths('2024-01-31', 1), '2024-02-29');
    assert.equal(addBusinessMonths('2026-08-31', 1), '2026-09-30');
  });

  it('normalizes and replaces activeUnitsData consistently', () => {
    assert.deepEqual(parseActiveUnitsData('{bad-json'), []);
    const normalized = normalizeActiveUnitsPayload(
      [
        { id: 'u1', label: '主臥浴室', startDate: '2026-01-10' },
        { id: 'u2', label: '客浴', startDate: '2026-02-01' },
      ],
      '2026-02-05'
    );
    assert.equal(normalized.activeUnits, 2);
    assert.equal(normalized.earliestStartDate, '2026-01-10');

    const replaced = applyUnitReplacement(normalized.activeUnitsDataJson, undefined, '2026-03-01');
    assert.equal(replaced.isMultiUnit, true);
    assert.equal(replaced.replacedUnitLabel, '主臥浴室');
    assert.equal(replaced.newStartDate, '2026-02-01');
  });

  it('denies getAccessibleItemsForUser when requested stockId is not accessible', async () => {
    let queried = false;
    const fakeDb = {
      select() {
        queried = true;
        throw new Error('Should not query database for inaccessible stockId');
      },
    };
    const result = await getAccessibleItemsForUser(fakeDb, 'u1', ['stock-a'], {
      stockId: 'stock-removed',
    });
    assert.deepEqual(result, []);
    assert.equal(queried, false);
  });

  it('executes .run() inside transaction in runAtomicBatch non-D1 fallback', async () => {
    const calls: string[] = [];
    const fakeDb = {
      $client: {
        transaction(fn: () => void) {
          return () => {
            calls.push('begin');
            fn();
            calls.push('commit');
          };
        },
      },
    };
    const stmt1 = { run: () => calls.push('stmt1') };
    const stmt2 = { run: () => calls.push('stmt2') };
    await runAtomicBatch(fakeDb, [stmt1, stmt2]);
    assert.deepEqual(calls, ['begin', 'stmt1', 'stmt2', 'commit']);
  });

  it('includes vehicle maintenance and dry-cell battery placement presets', () => {
    assert.equal(CATEGORIES.vehicle.label, '汽機車保養');
    const ids = new Set(ITEM_PRESETS.map((p) => p.id));
    for (const expectedId of [
      'motorcycle-oil',
      'motorcycle-gear-oil',
      'motorcycle-tire',
      'motorcycle-battery',
      'motorcycle-air-filter',
      'motorcycle-brake-pad',
      'car-oil',
      'car-tire',
      'car-battery',
      'car-wiper',
      'car-cabin-filter',
      'car-brake-fluid',
      'battery-wall-clock',
      'battery-remote-control',
      'battery-smart-lock',
      'battery-wireless-mouse',
      'battery-coin-cell',
    ]) {
      assert.equal(ids.has(expectedId), true, `Missing preset ${expectedId}`);
    }
    const clock = ITEM_PRESETS.find((p) => p.id === 'battery-wall-clock');
    assert.equal(clock?.defaultActiveUnits, 2);
    const remote = ITEM_PRESETS.find((p) => p.id === 'battery-remote-control');
    assert.equal(remote?.defaultActiveUnits, 3);
    const carTire = ITEM_PRESETS.find((p) => p.id === 'car-tire');
    assert.equal(carTire?.category, 'vehicle');
  });

  it('builds concise daily digest emails without repeated row labels or filler copy', () => {
    const singleStock = buildDailyDigestEmail({
      cycleExpiryItems: [{ item: { name: '舌苔刷', backupStock: 12 }, daysRemaining: 0, stockName: '甜蜜的家' }],
      lowStockItems: [],
      lowUsageItems: [
        { item: { name: '抽取式衛生紙 (120抽/包)', }, remainingQty: 0, remainingDays: 0, stockName: '甜蜜的家', unit: '抽' },
        { item: { name: '懸掛式抽取衛生紙 (250抽)' }, remainingQty: 0, remainingDays: 0, stockName: '甜蜜的家', unit: '抽' },
      ],
    });
    assert.equal(singleStock.subject, '【補貨日記】今日 3 項待處理');
    assert.equal(singleStock.html.includes('預估可用'), false);
    assert.equal(singleStock.html.includes('早安！'), false);
    assert.equal(singleStock.html.includes('<th>品項</th>') || singleStock.html.includes('>品項</th>'), true);
    // Single stock appears once in summary header instead of repeated per row
    assert.equal(singleStock.html.match(/甜蜜的家/g)?.length, 1);

    // Multi-stock shows stock subtitle per item and escapes HTML
    const multiStock = buildDailyDigestEmail({
      cycleExpiryItems: [{ item: { name: '<script>x</script>', backupStock: 1 }, daysRemaining: -2, stockName: '倉庫A' }],
      lowStockItems: [{ item: { name: '濾芯' }, backupStock: 0, minStock: 1, stockName: '倉庫B' }],
      lowUsageItems: [],
    });
    assert.equal(multiStock.html.includes('<script>'), false);
    assert.equal(multiStock.html.includes('&lt;script&gt;x&lt;/script&gt;'), true);
    assert.equal(multiStock.html.includes('倉庫A'), true);
    assert.equal(multiStock.html.includes('倉庫B'), true);
    assert.equal(multiStock.html.includes('逾期 2 天'), true);
  });

  it('formats quantity status without duplicate 剩 wording or bullet dots', () => {
    const res = formatRemainingDaysText(14, 'healthy', { remainingQuantity: 28, quantityUnit: '顆' });
    assert.equal(res.text, '剩 28 顆（約 14 天）');
    assert.equal(res.text.includes('·'), false);
  });

  it('sorts dashboard items by due, stock, name, startDate, and price while keeping stored & null prices ordered', () => {
    const makeItem = (overrides: Partial<ItemResponse>): ItemResponse => ({
      id: 'id',
      userId: 'u1',
      stockId: null,
      name: 'Item',
      category: 'general',
      trackingMode: 'cycle',
      startDate: '2026-12-01',
      nextDueDate: '2026-12-31',
      cycleDays: 30,
      backupStock: 1,
      minStockAlert: 1,
      isStored: false,
      isDeleted: false,
      isSnoozed: false,
      snoozedUntil: null,
      notes: null,
      specModel: null,
      location: null,
      price: null,
      currency: 'TWD',
      imageUrl: null,
      initialQuantity: null,
      currentQuantity: null,
      dailyUsage: null,
      quantityUnit: null,
      paoMonths: null,
      expiryDate: null,
      warrantyDate: null,
      activeUnits: 1,
      activeUnitsData: null,
      needsRestock: false,
      remainingDays: 5,
      healthStatus: 'healthy',
      progressPercentage: 50,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      ...overrides,
    });

    const overdue = makeItem({ id: 'overdue', name: '濾芯', remainingDays: -2, nextDueDate: '2026-12-28', backupStock: 3, startDate: '2026-10-01', price: 900 });
    const dueSoon = makeItem({ id: 'soon', name: '牙刷', remainingDays: 2, nextDueDate: '2027-01-01', backupStock: 0, startDate: '2026-12-15', price: 120 });
    const stored = makeItem({ id: 'stored', name: '備用電池', isStored: true, healthStatus: 'stored', remainingDays: 0, nextDueDate: '2026-12-30', backupStock: 5, startDate: '2026-11-01', price: null });

    const byDueAsc = sortDashboardItems([stored, dueSoon, overdue], 'due', 'asc');
    assert.deepEqual(byDueAsc.map((i) => i.id), ['overdue', 'soon', 'stored']);

    const byDueDesc = sortDashboardItems([stored, overdue, dueSoon], 'due', 'desc');
    assert.deepEqual(byDueDesc.map((i) => i.id), ['soon', 'overdue', 'stored']);

    const byStockAsc = sortDashboardItems([overdue, dueSoon, stored], 'stock', 'asc');
    assert.deepEqual(byStockAsc.map((i) => i.id), ['dueSoon'.replace('dueSoon', 'soon'), 'overdue', 'stored']);

    const byNameAsc = sortDashboardItems([dueSoon, overdue, stored], 'name', 'asc');
    assert.equal(byNameAsc.length, 3);

    const byStartDesc = sortDashboardItems([overdue, dueSoon, stored], 'startDate', 'desc');
    assert.deepEqual(byStartDesc.map((i) => i.id), ['soon', 'stored', 'overdue']);

    const byPriceAsc = sortDashboardItems([stored, overdue, dueSoon], 'price', 'asc');
    assert.deepEqual(byPriceAsc.map((i) => i.id), ['soon', 'overdue', 'stored']);
  });

  it('resolves PAT expiration timestamps and validates bounds', () => {
    assert.deepEqual(resolvePatExpiration({ expiresInDays: null }), { ok: true, value: null });
    assert.deepEqual(resolvePatExpiration({ expiresInDays: 0 }), { ok: true, value: null });

    const before = Date.now();
    const thirtyDays = resolvePatExpiration({ expiresInDays: 30 });
    const after = Date.now();
    assert.equal(thirtyDays.ok, true);
    if (thirtyDays.ok && thirtyDays.value) {
      const ms = new Date(thirtyDays.value).getTime();
      assert.equal(ms >= before + 30 * 86_400_000 - 1000 && ms <= after + 30 * 86_400_000 + 1000, true);
    }

    const bizDateExpiry = resolvePatExpiration({ expiresAt: '2027-03-01' });
    assert.deepEqual(bizDateExpiry, { ok: true, value: '2027-03-01T15:59:59.999Z' });

    const negativeDays = resolvePatExpiration({ expiresInDays: -1 });
    assert.equal(negativeDays.ok, false);

    const pastExplicit = resolvePatExpiration({ expiresAt: '2020-01-01T15:59:59.000Z' });
    assert.equal(pastExplicit.ok, false);
  });

  it('enforces multi-agent PAT expiration, renewal, rotation, and self-healing D1 schema', async () => {
    const sqlite = new DatabaseSync(':memory:');
    // Intentionally create api_keys WITHOUT expires_at column to verify self-healing ensureApiKeySchema
    sqlite.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        calendar_token TEXT UNIQUE NOT NULL,
        is_vip INTEGER DEFAULT 0 NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE api_keys (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key_prefix TEXT NOT NULL,
        key_hash TEXT NOT NULL,
        stock_id TEXT,
        scopes TEXT DEFAULT '["read","write"]' NOT NULL,
        created_at TEXT NOT NULL,
        last_used_at TEXT,
        revoked_at TEXT
      );
    `);

    const nowIso = new Date().toISOString();
    const user = { id: 'pat-user-1', email: 'pat@example.com', calendarToken: 'cal-pat', isVip: false };
    sqlite
      .prepare('INSERT INTO users (id, email, calendar_token, is_vip, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)')
      .run(user.id, user.email, user.calendarToken, nowIso, nowIso);

    const d1 = {
      async exec(sql: string) {
        sqlite.exec(sql);
        return { count: 0, duration: 0 };
      },
      prepare(sql: string) {
        let params: unknown[] = [];
        const stmt = {
          bind(...values: unknown[]) {
            params = values;
            return stmt;
          },
          async first() {
            return sqlite.prepare(sql).get(...(params as any[])) ?? null;
          },
          async raw() {
            return sqlite.prepare(sql).all(...(params as any[])).map((r) => Object.values(r));
          },
          async all() {
            return { results: sqlite.prepare(sql).all(...(params as any[])) };
          },
          async run() {
            sqlite.prepare(sql).run(...(params as any[]));
            return { success: true };
          },
        };
        return stmt;
      },
    };

    const app = new Hono<HonoEnv>();
    app.route('/api/keys', apiKeysRouter);
    app.get('/api/v1/ping', requireAuth, (c) => c.json({ ok: true, userId: c.get('user').id }));

    const secret = 'pat-test-secret';
    const sessionToken = await createSessionToken(user, secret);
    const env = { DB: d1 as any, SESSION_SECRET: secret };
    const sessionHeaders = { 'Content-Type': 'application/json', Cookie: `afterbuy_session=${sessionToken}` };

    // 1. Create two separate PATs for Claude and Cursor
    const createClaude = await app.request(
      'http://localhost/api/keys',
      { method: 'POST', headers: sessionHeaders, body: JSON.stringify({ name: 'Claude', expiresInDays: 90 }) },
      env
    );
    assert.equal(createClaude.status, 201);
    const claudeJson = (await createClaude.json()) as { apiKey: { id: string; status: string }; rawKey: string };
    assert.equal(claudeJson.apiKey.status, 'active');

    const createCursor = await app.request(
      'http://localhost/api/keys',
      { method: 'POST', headers: sessionHeaders, body: JSON.stringify({ name: 'Cursor', expiresInDays: null }) },
      env
    );
    assert.equal(createCursor.status, 201);
    const cursorJson = (await createCursor.json()) as { apiKey: { id: string; expiresAt: string | null }; rawKey: string };
    assert.equal(cursorJson.apiKey.expiresAt, null);

    // 2. Active PATs authenticate successfully
    const pingOk = await app.request(
      'http://localhost/api/v1/ping',
      { headers: { Authorization: `Bearer ${claudeJson.rawKey}` } },
      env
    );
    assert.equal(pingOk.status, 200);

    // 3. Expired PAT fails with 401
    sqlite
      .prepare('UPDATE api_keys SET expires_at = ? WHERE id = ?')
      .run('2020-01-01T00:00:00.000Z', claudeJson.apiKey.id);

    const pingExpired = await app.request(
      'http://localhost/api/v1/ping',
      { headers: { Authorization: `Bearer ${claudeJson.rawKey}` } },
      env
    );
    assert.equal(pingExpired.status, 401);

    // 4. Renew expired PAT via PATCH and confirm it works again
    const renewRes = await app.request(
      `http://localhost/api/keys/${claudeJson.apiKey.id}`,
      { method: 'PATCH', headers: sessionHeaders, body: JSON.stringify({ expiresInDays: 30 }) },
      env
    );
    assert.equal(renewRes.status, 200);
    const renewJson = (await renewRes.json()) as { apiKey: { status: string; isExpired: boolean } };
    assert.equal(renewJson.apiKey.status, 'active');
    assert.equal(renewJson.apiKey.isExpired, false);

    const pingRenewed = await app.request(
      'http://localhost/api/v1/ping',
      { headers: { Authorization: `Bearer ${claudeJson.rawKey}` } },
      env
    );
    assert.equal(pingRenewed.status, 200);

    // 5. Rotate secret -> old rawKey gets 401, new rawKey gets 200
    const rotateRes = await app.request(
      `http://localhost/api/keys/${claudeJson.apiKey.id}/rotate`,
      { method: 'POST', headers: sessionHeaders, body: JSON.stringify({}) },
      env
    );
    assert.equal(rotateRes.status, 200);
    const rotateJson = (await rotateRes.json()) as { rawKey: string };
    assert.notEqual(rotateJson.rawKey, claudeJson.rawKey);

    const pingOld = await app.request(
      'http://localhost/api/v1/ping',
      { headers: { Authorization: `Bearer ${claudeJson.rawKey}` } },
      env
    );
    assert.equal(pingOld.status, 401);

    const pingNew = await app.request(
      'http://localhost/api/v1/ping',
      { headers: { Authorization: `Bearer ${rotateJson.rawKey}` } },
      env
    );
    assert.equal(pingNew.status, 200);

    sqlite.close();
  });
});
