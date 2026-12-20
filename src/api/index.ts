import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { HonoEnv } from './types.ts';
import { authRouter } from './routes/auth.ts';
import { itemsRouter } from './routes/items.ts';
import { calendarRouter } from './routes/calendar.ts';
import { notificationsRouter, dispatchScheduledNotifications } from './routes/notifications.ts';
import { uploadRouter } from './routes/upload.ts';
import { stocksRouter } from './routes/stocks.ts';
import { apiKeysRouter } from './routes/apiKeys.ts';
import { agentApiRouter } from './routes/agentApi.ts';
import { LLMS_TXT, LLMS_FULL_TXT, SKILL_MD } from './docs/skillDoc.ts';

const app = new Hono<HonoEnv>();

app.use('*', logger());
const TRUSTED_PROD_ORIGINS = new Set([
  'https://afterbuy.david888.com',
  'https://afterbuy.create360.ai',
]);

function isAllowedOrigin(origin: string, appOrigin?: string): boolean {
  if (appOrigin) {
    try {
      if (origin === new URL(appOrigin).origin) return true;
    } catch {
      // ignore invalid configured APP_ORIGIN
    }
  }
  if (TRUSTED_PROD_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

app.use(
  '*',
  cors({
    origin: (origin, c) => {
      if (!origin) return null;
      return isAllowedOrigin(origin, c.env.APP_ORIGIN) ? origin : null;
    },
    credentials: true,
  })
);

// Serve llmstxt.org specification
app.get('/llms.txt', (c) => {
  return c.text(LLMS_TXT, 200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  });
});

app.get('/.well-known/llms.txt', (c) => {
  return c.text(LLMS_TXT, 200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  });
});

// Serve full LLM system documentation
app.get('/llms-full.txt', (c) => {
  return c.text(LLMS_FULL_TXT, 200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  });
});

app.get('/.well-known/llms-full.txt', (c) => {
  return c.text(LLMS_FULL_TXT, 200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  });
});

// Serve Agent Skill specification
app.get('/skill.md', (c) => {
  return c.text(SKILL_MD, 200, {
    'Content-Type': 'text/markdown; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  });
});

app.get('/.well-known/skill.md', (c) => {
  return c.text(SKILL_MD, 200, {
    'Content-Type': 'text/markdown; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  });
});

// Mount API routes
app.route('/api/auth', authRouter);
app.route('/api/keys', apiKeysRouter);
app.route('/api/v1', agentApiRouter);
app.route('/api/stocks', stocksRouter);
app.route('/api/items', itemsRouter);
app.route('/api/calendar', calendarRouter);
app.route('/api/notifications', notificationsRouter);
app.route('/api', uploadRouter);

// Global Error Handler (Guarantees CORS headers and clean JSON error response without leaking internals)
app.onError((err, c) => {
  console.error('Unhandled API Error:', err);
  const isHttpError = err.name === 'HTTPException' && typeof (err as { status?: number }).status === 'number';
  const status = isHttpError ? ((err as unknown as { status: number }).status as 400 | 401 | 403 | 404 | 500) : 500;
  return c.json(
    { error: isHttpError ? (err.message || '請求錯誤') : '伺服器內部錯誤' },
    status
  );
});

// Respond to WebMCP inspector calls gracefully (prevents 404 in client console)
app.all('/mcp', async (c) => {
  let reqId: string | number | null = null;
  try {
    const body = await c.req.json<{ id?: string | number | null }>();
    if (body && (typeof body.id === 'string' || typeof body.id === 'number' || body.id === null)) {
      reqId = body.id;
    }
  } catch {
    reqId = null;
  }
  return c.json({ jsonrpc: '2.0', id: reqId, result: { tools: [] } });
});

// Root health check
app.get('/api/health', (c) => {
  return c.json({ status: 'ok', name: 'afterBUY API', timestamp: new Date().toISOString() });
});

// Cloudflare Workers entry with Scheduled Cron Handler
export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledEvent, env: HonoEnv['Bindings'], ctx: ExecutionContext) {
    ctx.waitUntil(dispatchScheduledNotifications(env));
  },
};
