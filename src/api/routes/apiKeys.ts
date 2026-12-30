import { Hono } from 'hono';
import { eq, and, desc, isNull } from 'drizzle-orm';
import type { HonoEnv } from '../types.ts';
import { requireAuth } from '../middleware/auth.ts';
import { getDb, ensureApiKeySchema, apiKeys, stockMembers } from '../db/index.ts';
import { generateApiKey } from '../utils/apiKey.ts';

const app = new Hono<HonoEnv>();

const VALID_SCOPE_TOKENS = new Set(['read', 'write', 'read_only', 'read_write']);

function normalizeScopes(raw?: string | string[]): string | null {
  if (raw === undefined || raw === null || raw === '') return 'read,write';
  const tokens = (Array.isArray(raw) ? raw : String(raw).split(','))
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return 'read,write';
  if (tokens.some((t) => !VALID_SCOPE_TOKENS.has(t))) return null;
  if (tokens.includes('read_only') && !tokens.includes('write') && !tokens.includes('read_write')) {
    return 'read';
  }
  const hasWrite = tokens.includes('write') || tokens.includes('read_write');
  return hasWrite ? 'read,write' : 'read';
}

export function resolvePatExpiration(input: {
  expiresInDays?: number | null;
  expiresAt?: string | null;
}): { ok: true; value: string | null } | { ok: false; error: string } {
  if (input.expiresAt !== undefined) {
    if (input.expiresAt === null || input.expiresAt === '') {
      return { ok: true, value: null };
    }
    const raw = String(input.expiresAt).trim();
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? new Date(`${raw}T15:59:59.999Z`)
      : new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, error: '無效的到期時間格式' };
    }
    if (parsed.getTime() <= Date.now()) {
      return { ok: false, error: '到期時間必須晚於目前時間' };
    }
    return { ok: true, value: parsed.toISOString() };
  }

  if (input.expiresInDays === undefined || input.expiresInDays === null || input.expiresInDays === 0) {
    return { ok: true, value: null };
  }

  const days = Number(input.expiresInDays);
  if (!Number.isFinite(days) || !Number.isInteger(days) || days < 1 || days > 3650) {
    return { ok: false, error: '有效天數須為 1~3650 天的整數，或設為 0 / null 代表永不過期' };
  }
  return { ok: true, value: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString() };
}

function serializePatKey(k: any) {
  const isRevoked = Boolean(k.revokedAt);
  const isExpired = Boolean(!isRevoked && k.expiresAt && new Date(k.expiresAt).getTime() <= Date.now());
  const status: 'active' | 'expired' | 'revoked' = isRevoked
    ? 'revoked'
    : isExpired
      ? 'expired'
      : 'active';

  return {
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    stockId: k.stockId,
    scopes: String(k.scopes).split(',').map((s) => s.trim()).filter(Boolean),
    createdAt: k.createdAt,
    expiresAt: k.expiresAt || null,
    lastUsedAt: k.lastUsedAt,
    revokedAt: k.revokedAt || null,
    isRevoked,
    isExpired,
    status,
  };
}

app.use('*', requireAuth);
app.use('*', async (c, next) => {
  if (c.get('apiKey')) {
    return c.json({ error: 'PAT Token 無權限管理權杖，請使用瀏覽器登入進行權杖管理' }, 403);
  }
  await ensureApiKeySchema(c.env.DB);
  await next();
});

/**
 * List all PAT tokens (active, expired, and optionally revoked) for the authenticated user
 */
app.get('/', async (c) => {
  const user = c.get('user')!;
  const db = getDb(c.env.DB);
  const includeRevoked = c.req.query('includeRevoked') !== 'false';

  const rawKeys = await (db as any)
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      stockId: apiKeys.stockId,
      scopes: apiKeys.scopes,
      createdAt: apiKeys.createdAt,
      expiresAt: apiKeys.expiresAt,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
    })
    .from(apiKeys)
    .where(includeRevoked ? eq(apiKeys.userId, user.id) : and(eq(apiKeys.userId, user.id), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt))
    .all();

  const keys = rawKeys.map(serializePatKey);
  return c.json({ keys, apiKeys: keys });
});

/**
 * Create a new PAT token.
 * Returns the plaintext `rawKey` ONLY in this response!
 */
app.post('/', async (c) => {
  const user = c.get('user')!;
  const db = getDb(c.env.DB);

  let body: {
    name?: string;
    stockId?: string | null;
    scopes?: string | string[];
    expiresInDays?: number | null;
    expiresAt?: string | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: '無效的 JSON 請求內容' }, 400);
  }

  const name = body.name?.trim();
  if (!name || name.length > 64) {
    return c.json({ error: '請輸入 1~64 字元的 PAT 識別名稱（如 Claude、ChatGPT、Cursor）' }, 400);
  }

  const stockId = body.stockId?.trim() || null;
  if (stockId) {
    const [member] = await db
      .select()
      .from(stockMembers)
      .where(and(eq(stockMembers.stockId, stockId), eq(stockMembers.userId, user.id)))
      .limit(1);

    if (!member) {
      return c.json({ error: '指定的倉庫不存在或您沒有存取權限' }, 403);
    }
  }

  const scopes = normalizeScopes(body.scopes);
  if (!scopes) {
    return c.json({ error: '無效的 PAT 權限範圍（僅支援 read、write、read_only）' }, 400);
  }

  const expiry = resolvePatExpiration({ expiresInDays: body.expiresInDays, expiresAt: body.expiresAt });
  if (!expiry.ok) {
    return c.json({ error: expiry.error }, 400);
  }

  const { rawKey, keyPrefix, keyHash } = await generateApiKey();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.insert(apiKeys).values({
    id,
    userId: user.id,
    name,
    keyPrefix,
    keyHash,
    stockId,
    scopes,
    createdAt: now,
    expiresAt: expiry.value,
    lastUsedAt: null,
    revokedAt: null,
  });

  const apiKey = serializePatKey({
    id,
    name,
    keyPrefix,
    stockId,
    scopes,
    createdAt: now,
    expiresAt: expiry.value,
    lastUsedAt: null,
    revokedAt: null,
  });

  return c.json(
    {
      apiKey,
      rawKey, // IMPORTANT: Shown once!
      message: 'PAT Token 建立成功，請立即複製保存，明文金鑰將不再顯示。',
    },
    201
  );
});

/**
 * Update PAT token metadata (name, scopes, stockId, or extend/update expiration)
 */
app.patch('/:id', async (c) => {
  const user = c.get('user')!;
  const db = getDb(c.env.DB);
  const keyId = c.req.param('id');

  const [existing] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)))
    .limit(1);

  if (!existing) {
    return c.json({ error: '找不到該 PAT Token 或無權限操作' }, 404);
  }
  if (existing.revokedAt) {
    return c.json({ error: '已撤銷的 PAT Token 無法修改，請重新建立' }, 400);
  }

  let body: {
    name?: string;
    stockId?: string | null;
    scopes?: string | string[];
    expiresInDays?: number | null;
    expiresAt?: string | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: '無效的 JSON 請求內容' }, 400);
  }

  const updates: Partial<typeof apiKeys.$inferInsert> = {};

  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name || name.length > 64) {
      return c.json({ error: '請輸入 1~64 字元的 PAT 識別名稱' }, 400);
    }
    updates.name = name;
  }

  if (body.stockId !== undefined) {
    const stockId = body.stockId?.trim() || null;
    if (stockId) {
      const [member] = await db
        .select()
        .from(stockMembers)
        .where(and(eq(stockMembers.stockId, stockId), eq(stockMembers.userId, user.id)))
        .limit(1);
      if (!member) {
        return c.json({ error: '指定的倉庫不存在或您沒有存取權限' }, 403);
      }
    }
    updates.stockId = stockId;
  }

  if (body.scopes !== undefined) {
    const scopes = normalizeScopes(body.scopes);
    if (!scopes) {
      return c.json({ error: '無效的 PAT 權限範圍' }, 400);
    }
    updates.scopes = scopes;
  }

  if (body.expiresInDays !== undefined || body.expiresAt !== undefined) {
    const expiry = resolvePatExpiration({ expiresInDays: body.expiresInDays, expiresAt: body.expiresAt });
    if (!expiry.ok) {
      return c.json({ error: expiry.error }, 400);
    }
    updates.expiresAt = expiry.value;
  }

  if (Object.keys(updates).length > 0) {
    await db
      .update(apiKeys)
      .set(updates)
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)));
  }

  const [updated] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)))
    .limit(1);

  return c.json({ apiKey: serializePatKey(updated) });
});

/**
 * Rotate a PAT token secret (invalidates previous secret immediately, returns new rawKey once)
 */
app.post('/:id/rotate', async (c) => {
  const user = c.get('user')!;
  const db = getDb(c.env.DB);
  const keyId = c.req.param('id');

  const [existing] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)))
    .limit(1);

  if (!existing) {
    return c.json({ error: '找不到該 PAT Token 或無權限操作' }, 404);
  }
  if (existing.revokedAt) {
    return c.json({ error: '已撤銷的 PAT Token 無法輪替，請建立新的權杖' }, 400);
  }

  let body: { expiresInDays?: number | null; expiresAt?: string | null } = {};
  try {
    const raw = await c.req.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return c.json({ error: '無效的 JSON 請求內容' }, 400);
  }

  let nextExpiresAt = existing.expiresAt || null;
  if (body.expiresInDays !== undefined || body.expiresAt !== undefined) {
    const expiry = resolvePatExpiration({ expiresInDays: body.expiresInDays, expiresAt: body.expiresAt });
    if (!expiry.ok) {
      return c.json({ error: expiry.error }, 400);
    }
    nextExpiresAt = expiry.value;
  }

  const { rawKey, keyPrefix, keyHash } = await generateApiKey();
  await db
    .update(apiKeys)
    .set({
      keyPrefix,
      keyHash,
      expiresAt: nextExpiresAt,
    })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)));

  const [updated] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)))
    .limit(1);

  return c.json({
    apiKey: serializePatKey(updated),
    rawKey,
    message: 'PAT Token 已輪替，舊金鑰已立即失效，請複製保存新金鑰。',
  });
});

/**
 * Revoke (soft delete) or permanently delete a PAT token
 */
app.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const db = getDb(c.env.DB);
  const keyId = c.req.param('id');
  const permanent = c.req.query('permanent') === 'true';

  const [existing] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)))
    .limit(1);

  if (!existing) {
    return c.json({ error: '找不到該 PAT Token 或無權限操作' }, 404);
  }

  if (permanent || existing.revokedAt) {
    await db
      .delete(apiKeys)
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)));
    return c.json({ success: true, deleted: true, message: 'PAT Token 紀錄已移除' });
  }

  const now = new Date().toISOString();
  await db
    .update(apiKeys)
    .set({ revokedAt: now })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id)));

  return c.json({ success: true, revokedAt: now, message: 'PAT Token 已成功撤銷' });
});

export const apiKeysRouter = app;
export default app;
