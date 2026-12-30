import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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
});
