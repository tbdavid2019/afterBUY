export function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export interface DailyDigestEmailInput {
  cycleExpiryItems: Array<{ item: { name: string; backupStock: number }; daysRemaining: number; stockName: string }>;
  lowStockItems: Array<{ item: { name: string }; backupStock: number; minStock: number; stockName: string }>;
  lowUsageItems: Array<{ item: { name: string }; remainingQty: number; remainingDays: number; stockName: string; unit: string }>;
  appOrigin?: string;
}

export function buildDailyDigestEmail({
  cycleExpiryItems,
  lowStockItems,
  lowUsageItems,
  appOrigin = 'https://afterbuy.app',
}: DailyDigestEmailInput): { subject: string; html: string } {
  const totalUrgent = cycleExpiryItems.length + lowStockItems.length + lowUsageItems.length;
  const stockNames = Array.from(
    new Set([
      ...cycleExpiryItems.map((i) => i.stockName),
      ...lowStockItems.map((i) => i.stockName),
      ...lowUsageItems.map((i) => i.stockName),
    ])
  );
  const singleStockName = stockNames.length === 1 ? stockNames[0] : null;
  const renderItemCell = (name: string, stockName: string) =>
    singleStockName
      ? escapeHtml(name)
      : `${escapeHtml(name)}<div style="font-size: 11px; color: #94a3b8; font-weight: 400; margin-top: 2px;">${escapeHtml(stockName)}</div>`;

  const sectionsHtml: string[] = [];

  if (cycleExpiryItems.length > 0) {
    const rows = cycleExpiryItems.map((i) => `
      <tr style="border-bottom: 1px solid #243244;">
        <td style="padding: 10px 8px 10px 0; font-weight: 600; color: #FFF9E8;">
          ${renderItemCell(i.item.name, i.stockName)}
        </td>
        <td style="padding: 10px 8px; white-space: nowrap; color: ${i.daysRemaining <= 0 ? '#fda4af' : '#FFD166'}; font-weight: 600;">
          ${i.daysRemaining === 0 ? '今日到期' : i.daysRemaining < 0 ? `逾期 ${Math.abs(i.daysRemaining)} 天` : `${i.daysRemaining} 天後`}
        </td>
        <td style="padding: 10px 0 10px 8px; text-align: right; white-space: nowrap; color: #D0C4A8;">${i.item.backupStock}</td>
      </tr>
    `).join('');

    sectionsHtml.push(`
      <div style="margin-bottom: 20px;">
        <h3 style="color: #FFD166; margin: 0 0 8px 0; font-size: 13px; font-weight: 700;">
          到期更換 (${cycleExpiryItems.length})
        </h3>
        <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
          <thead>
            <tr style="border-bottom: 1px solid #2E3F54; color: #94a3b8; font-size: 11px;">
              <th style="padding: 6px 8px 6px 0; font-weight: 500;">品項</th>
              <th style="padding: 6px 8px; font-weight: 500; white-space: nowrap;">狀態</th>
              <th style="padding: 6px 0 6px 8px; font-weight: 500; text-align: right; white-space: nowrap;">備品</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `);
  }

  if (lowStockItems.length > 0) {
    const rows = lowStockItems.map((i) => `
      <tr style="border-bottom: 1px solid #243244;">
        <td style="padding: 10px 8px 10px 0; font-weight: 600; color: #FFF9E8;">
          ${renderItemCell(i.item.name, i.stockName)}
        </td>
        <td style="padding: 10px 8px; white-space: nowrap; color: #fda4af; font-weight: 700; text-align: right;">
          ${i.backupStock}
        </td>
        <td style="padding: 10px 0 10px 8px; white-space: nowrap; color: #94a3b8; text-align: right;">
          ${i.minStock}
        </td>
      </tr>
    `).join('');

    sectionsHtml.push(`
      <div style="margin-bottom: 20px;">
        <h3 style="color: #7dd3fc; margin: 0 0 8px 0; font-size: 13px; font-weight: 700;">
          備品不足 (${lowStockItems.length})
        </h3>
        <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
          <thead>
            <tr style="border-bottom: 1px solid #2E3F54; color: #94a3b8; font-size: 11px;">
              <th style="padding: 6px 8px 6px 0; font-weight: 500;">品項</th>
              <th style="padding: 6px 8px; font-weight: 500; text-align: right; white-space: nowrap;">現有</th>
              <th style="padding: 6px 0 6px 8px; font-weight: 500; text-align: right; white-space: nowrap;">門檻</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `);
  }

  if (lowUsageItems.length > 0) {
    const rows = lowUsageItems.map((i) => `
      <tr style="border-bottom: 1px solid #243244;">
        <td style="padding: 10px 8px 10px 0; font-weight: 600; color: #FFF9E8;">
          ${renderItemCell(i.item.name, i.stockName)}
        </td>
        <td style="padding: 10px 8px; white-space: nowrap; color: #c4b5fd; font-weight: 600;">
          ${i.remainingQty} ${escapeHtml(i.unit)}
        </td>
        <td style="padding: 10px 0 10px 8px; white-space: nowrap; color: #94a3b8; text-align: right;">
          ${i.remainingDays} 天
        </td>
      </tr>
    `).join('');

    sectionsHtml.push(`
      <div style="margin-bottom: 20px;">
        <h3 style="color: #c4b5fd; margin: 0 0 8px 0; font-size: 13px; font-weight: 700;">
          即將用完 (${lowUsageItems.length})
        </h3>
        <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
          <thead>
            <tr style="border-bottom: 1px solid #2E3F54; color: #94a3b8; font-size: 11px;">
              <th style="padding: 6px 8px 6px 0; font-weight: 500;">品項</th>
              <th style="padding: 6px 8px; font-weight: 500; white-space: nowrap;">剩餘</th>
              <th style="padding: 6px 0 6px 8px; font-weight: 500; text-align: right; white-space: nowrap;">可用</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `);
  }

  return {
    subject: `【補貨日記】今日 ${totalUrgent} 項待處理`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang TC', sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #182230; color: #FFF9E8; border-radius: 14px; border: 1px solid #2E3F54;">
        <h2 style="color: #FFB010; margin: 0 0 4px 0; font-size: 18px;">補貨日記</h2>
        <p style="color: #D0C4A8; font-size: 13px; margin: 0 0 20px 0;">${singleStockName ? `${escapeHtml(singleStockName)}，` : ''}共 ${totalUrgent} 項待處理</p>
        ${sectionsHtml.join('')}
        <div style="text-align: center; margin-top: 20px;">
          <a href="${escapeHtml(appOrigin)}" style="display: inline-block; background: #FFB010; color: #2B251A; font-weight: 700; font-size: 14px; padding: 10px 24px; border-radius: 10px; text-decoration: none;">前往處理</a>
        </div>
      </div>
    `,
  };
}
