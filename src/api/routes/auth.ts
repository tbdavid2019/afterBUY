import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { eq, and } from 'drizzle-orm';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL, isoUint8Array } from '@simplewebauthn/server/helpers';
import { HonoEnv } from '../types.ts';
import { getDb, users, passkeyCredentials, notificationSettings } from '../db/index.ts';
import {
  generateOTP,
  generateRandomToken,
  hmacHex,
  constantTimeEqual,
  createSessionToken,
  verifySessionToken,
} from '../utils/auth.ts';
import { UserSession } from '../../shared/types.ts';

export const authRouter = new Hono<HonoEnv>();

const TRUSTED_WEBAUTHN_ORIGINS = new Set([
  'https://afterbuy.david888.com',
]);

function isAllowedWebAuthnOrigin(origin: string, appOrigin?: string): boolean {
  if (appOrigin) {
    try {
      if (origin === new URL(appOrigin).origin) return true;
    } catch {
      // ignore invalid APP_ORIGIN
    }
  }
  if (TRUSTED_WEBAUTHN_ORIGINS.has(origin)) return true;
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

// Helper to resolve verified origin and RP ID from an explicit allowlist
function getRPInfo(c: any): { rpID: string; origin: string; rpName: string } | null {
  const configuredOrigin = c.env.APP_ORIGIN;
  const reqOrigin = c.req.header('origin');
  let candidateOrigin = reqOrigin || configuredOrigin;

  if (!candidateOrigin) {
    const host = c.req.header('host') || '';
    if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
      candidateOrigin = `http://${host}`;
    } else {
      return null;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateOrigin);
  } catch {
    return null;
  }

  if (!isAllowedWebAuthnOrigin(parsed.origin, configuredOrigin)) {
    return null;
  }

  return {
    rpID: parsed.hostname,
    origin: parsed.origin,
    rpName: c.env.APP_NAME || '補貨日記 | After Buy',
  };
}

function getCookieSecureFlag(c: any): boolean {
  const host = c.req.header('host') || '';
  return !host.startsWith('localhost') && !host.startsWith('127.0.0.1');
}

async function getAuthenticatedSessionUser(c: any): Promise<{ user: UserSession | null; error?: string; status?: number }> {
  const sessionToken = getCookie(c, 'afterbuy_session');
  if (!sessionToken) return { user: null, error: '請先登入', status: 401 };
  if (!c.env.SESSION_SECRET) return { user: null, error: '伺服器未設定 SESSION_SECRET', status: 503 };
  const user = await verifySessionToken(sessionToken, c.env.SESSION_SECRET);
  if (!user) return { user: null, error: '登入已過期', status: 401 };
  return { user };
}

// 1. Send Email OTP
authRouter.post('/otp/send', async (c) => {
  const { email } = await c.req.json<{ email?: string }>();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return c.json({ error: '請輸入有效的 Email 地址' }, 400);
  }

  const kv = c.env.KV;
  const sessionSecret = c.env.SESSION_SECRET;
  if (!kv || !sessionSecret) {
    return c.json({ error: '認證服務尚未完成設定（缺少 KV 或 SESSION_SECRET）' }, 503);
  }

  const normalizedEmail = email.trim().toLowerCase();

  // Rate limit: 1 per 60s, max 5 per day
  const minLock = await kv.get(`rate:otp:min:${normalizedEmail}`);
  if (minLock) {
    return c.json({ error: '發送過於頻繁，請於 60 秒後再試' }, 429);
  }
  const dayCountStr = await kv.get(`rate:otp:day:${normalizedEmail}`);
  const dayCount = dayCountStr ? parseInt(dayCountStr, 10) : 0;
  if (dayCount >= 5) {
    return c.json({ error: '今日驗證碼發送次數已達上限 (5次)' }, 429);
  }

  const otp = generateOTP();

  // Send email via Resend first so delivery failures do not consume quota
  if (c.env.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${c.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: c.env.EMAIL_FROM || '補貨日記 <notifications@vip.david888.com>',
          to: [normalizedEmail],
          subject: `【補貨日記】登入驗證碼 ${otp}`,
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang TC', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #182230; color: #FFF9E8; border-radius: 14px; border: 1px solid #2E3F54;">
              <h2 style="color: #FFB010; margin: 0 0 8px 0; font-size: 18px;">補貨日記</h2>
              <p style="font-size: 14px; line-height: 1.6; color: #D0C4A8; margin: 0 0 20px 0;">登入驗證碼（10 分鐘內有效）：</p>
              <div style="text-align: center; margin: 20px 0;">
                <span style="display: inline-block; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #FFB010; background: #111822; padding: 12px 24px; border-radius: 10px; border: 1px solid #2E3F54;">${otp}</span>
              </div>
              <p style="font-size: 12px; color: #94a3b8; margin: 0;">若非本人操作請忽略。</p>
            </div>
          `,
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        console.error('Failed to send Resend email:', res.status, errText);
        return c.json({ error: '驗證碼信件寄送失敗，請稍後再試' }, 502);
      }
    } catch (err) {
      console.error('Failed to send Resend email:', err);
      return c.json({ error: '驗證碼信件寄送失敗，請稍後再試' }, 502);
    }
  } else {
    // Only allow console OTP when running locally without Resend key
    const host = c.req.header('host') || '';
    if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
      console.log(`[DEV OTP] Verification code for ${normalizedEmail} is: ${otp}`);
    } else {
      return c.json({ error: '郵件服務尚未設定' }, 503);
    }
  }

  const otpHashed = await hmacHex(`${normalizedEmail}:${otp}`, sessionSecret);

  // Store peppered OTP hash and reset brute-force counter
  await kv.put(`otp:${normalizedEmail}`, otpHashed, { expirationTtl: 600 });
  await kv.delete(`otp:attempts:${normalizedEmail}`);
  await kv.put(`rate:otp:min:${normalizedEmail}`, '1', { expirationTtl: 60 });
  await kv.put(`rate:otp:day:${normalizedEmail}`, (dayCount + 1).toString(), { expirationTtl: 86400 });

  return c.json({
    success: true,
    message: '驗證碼已寄出',
  });
});

// 2. Verify Email OTP & Session Issuance (fail-closed with attempt lockout)
authRouter.post('/otp/verify', async (c) => {
  const { email, code } = await c.req.json<{ email?: string; code?: string }>();
  if (!email || !code) {
    return c.json({ error: '請輸入 Email 與 6 位數驗證碼' }, 400);
  }

  const kv = c.env.KV;
  const sessionSecret = c.env.SESSION_SECRET;
  if (!kv || !sessionSecret) {
    return c.json({ error: '認證服務尚未完成設定（缺少 KV 或 SESSION_SECRET）' }, 503);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedCode = code.trim();
  if (!/^\d{6}$/.test(normalizedCode)) {
    return c.json({ error: '驗證碼格式錯誤（須為 6 位數字）' }, 400);
  }

  const attemptsKey = `otp:attempts:${normalizedEmail}`;
  const attemptsStr = await kv.get(attemptsKey);
  const attempts = attemptsStr ? parseInt(attemptsStr, 10) : 0;
  if (attempts >= 5) {
    await kv.delete(`otp:${normalizedEmail}`);
    return c.json({ error: '驗證碼錯誤次數過多，請重新取得驗證碼' }, 429);
  }

  const storedHash = await kv.get(`otp:${normalizedEmail}`);
  const inputHash = await hmacHex(`${normalizedEmail}:${normalizedCode}`, sessionSecret);

  if (!storedHash || !constantTimeEqual(storedHash, inputHash)) {
    const nextAttempts = attempts + 1;
    if (nextAttempts >= 5) {
      await kv.delete(`otp:${normalizedEmail}`);
      await kv.delete(attemptsKey);
      return c.json({ error: '驗證碼錯誤次數過多，請重新取得驗證碼' }, 429);
    }
    await kv.put(attemptsKey, String(nextAttempts), { expirationTtl: 600 });
    return c.json({ error: '驗證碼錯誤或已過期' }, 400);
  }

  await kv.delete(`otp:${normalizedEmail}`);
  await kv.delete(attemptsKey);

  const db = getDb(c.env.DB);
  const now = new Date().toISOString();

  // Find or provision user
  let userRecord = await db.select().from(users).where(eq(users.email, normalizedEmail)).get();

  if (!userRecord) {
    const newUserId = crypto.randomUUID();
    const calendarToken = generateRandomToken(32);
    userRecord = {
      id: newUserId,
      email: normalizedEmail,
      calendarToken,
      isVip: 0,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(users).values(userRecord);

    // Create default notification settings (aligned with schema default preferredHour: 9)
    await db.insert(notificationSettings).values({
      userId: newUserId,
      emailEnabled: 1,
      pushEnabled: 1,
      warningDaysBefore: 3,
      warningDayOf: 1,
      preferredHour: 9,
      updatedAt: now,
    });
  }

  const userSession: UserSession = {
    id: userRecord.id,
    email: userRecord.email,
    calendarToken: userRecord.calendarToken,
    isVip: Boolean(userRecord.isVip),
  };

  const sessionToken = await createSessionToken(userSession, sessionSecret);
  setCookie(c, 'afterbuy_session', sessionToken, {
    httpOnly: true,
    secure: getCookieSecureFlag(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });

  return c.json({ success: true, user: userSession });
});

// 3. Passkey Registration Options
authRouter.get('/passkey/register-options', async (c) => {
  const auth = await getAuthenticatedSessionUser(c);
  if (!auth.user) return c.json({ error: auth.error || '請先登入以綁定 Passkey' }, (auth.status || 401) as 401 | 503);
  const user = auth.user;

  if (!c.env.KV) return c.json({ error: '認證服務尚未完成設定（缺少 KV）' }, 503);

  const rpInfo = getRPInfo(c);
  if (!rpInfo) return c.json({ error: '不允許的來源網域' }, 403);

  const db = getDb(c.env.DB);
  const existingCreds = await db
    .select()
    .from(passkeyCredentials)
    .where(eq(passkeyCredentials.userId, user.id))
    .all();

  const options = await generateRegistrationOptions({
    rpName: rpInfo.rpName,
    rpID: rpInfo.rpID,
    userID: isoUint8Array.fromUTF8String(user.id),
    userName: user.email,
    userDisplayName: user.email.split('@')[0],
    attestationType: 'none',
    excludeCredentials: existingCreds.map((cred) => ({
      id: cred.id,
      transports: cred.transports ? JSON.parse(cred.transports) : undefined,
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
  });

  await c.env.KV.put(`challenge:passkey:reg:${user.id}`, options.challenge, { expirationTtl: 300 });
  return c.json(options);
});

// 4. Passkey Registration Verify
authRouter.post('/passkey/register-verify', async (c) => {
  const auth = await getAuthenticatedSessionUser(c);
  if (!auth.user) return c.json({ error: auth.error || '請先登入以綁定 Passkey' }, (auth.status || 401) as 401 | 503);
  const user = auth.user;

  if (!c.env.KV) return c.json({ error: '認證服務尚未完成設定（缺少 KV）' }, 503);

  const rpInfo = getRPInfo(c);
  if (!rpInfo) return c.json({ error: '不允許的來源網域' }, 403);

  const body = await c.req.json();
  const { response, deviceName } = body;

  const expectedChallenge = await c.env.KV.get(`challenge:passkey:reg:${user.id}`);
  if (!expectedChallenge) {
    return c.json({ error: 'Passkey 註冊逾時，請重試' }, 400);
  }

  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: rpInfo.origin,
    expectedRPID: rpInfo.rpID,
  });

  if (!verification.verified || !verification.registrationInfo) {
    return c.json({ error: 'Passkey 驗證失敗' }, 400);
  }

  const { credential } = verification.registrationInfo;
  const db = getDb(c.env.DB);
  const now = new Date().toISOString();

  await db.insert(passkeyCredentials).values({
    id: credential.id,
    userId: user.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    deviceName: String(deviceName || 'Touch ID / Face ID 裝置').trim().slice(0, 64),
    transports: response.response.transports ? JSON.stringify(response.response.transports) : null,
    createdAt: now,
    lastUsedAt: now,
  });

  await c.env.KV.delete(`challenge:passkey:reg:${user.id}`);
  return c.json({ success: true, message: 'Passkey 綁定成功！' });
});

// 5. Passkey Authentication Options (1-Click Login)
authRouter.post('/passkey/auth-options', async (c) => {
  if (!c.env.KV) return c.json({ error: '認證服務尚未完成設定（缺少 KV）' }, 503);
  const rpInfo = getRPInfo(c);
  if (!rpInfo) return c.json({ error: '不允許的來源網域' }, 403);

  const challengeId = generateRandomToken(16);
  const options = await generateAuthenticationOptions({
    rpID: rpInfo.rpID,
    userVerification: 'preferred',
  });

  await c.env.KV.put(`challenge:passkey:auth:${challengeId}`, options.challenge, { expirationTtl: 300 });
  return c.json({ options, challengeId });
});

// 6. Passkey Authentication Verify
authRouter.post('/passkey/auth-verify', async (c) => {
  if (!c.env.KV || !c.env.SESSION_SECRET) {
    return c.json({ error: '認證服務尚未完成設定' }, 503);
  }
  const rpInfo = getRPInfo(c);
  if (!rpInfo) return c.json({ error: '不允許的來源網域' }, 403);

  const { response, challengeId } = await c.req.json();
  if (!challengeId) return c.json({ error: '無效的認證請求' }, 400);

  const expectedChallenge = await c.env.KV.get(`challenge:passkey:auth:${challengeId}`);
  if (!expectedChallenge) {
    return c.json({ error: '登入挑戰已逾時，請重試' }, 400);
  }

  const db = getDb(c.env.DB);
  const credRecord = await db
    .select()
    .from(passkeyCredentials)
    .where(eq(passkeyCredentials.id, response.id))
    .get();

  if (!credRecord) {
    return c.json({ error: '找不到此裝置的 Passkey 憑證' }, 400);
  }

  const userRecord = await db.select().from(users).where(eq(users.id, credRecord.userId)).get();
  if (!userRecord) {
    return c.json({ error: '用戶不存在' }, 400);
  }

  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: rpInfo.origin,
    expectedRPID: rpInfo.rpID,
    credential: {
      id: credRecord.id,
      publicKey: isoBase64URL.toBuffer(credRecord.publicKey),
      counter: credRecord.counter,
    },
  });

  if (!verification.verified) {
    return c.json({ error: '生物辨識驗證失敗' }, 400);
  }

  const now = new Date().toISOString();
  await db
    .update(passkeyCredentials)
    .set({
      counter: verification.authenticationInfo.newCounter,
      lastUsedAt: now,
    })
    .where(eq(passkeyCredentials.id, credRecord.id));

  await c.env.KV.delete(`challenge:passkey:auth:${challengeId}`);

  const userSession: UserSession = {
    id: userRecord.id,
    email: userRecord.email,
    calendarToken: userRecord.calendarToken,
    isVip: Boolean(userRecord.isVip),
  };

  const sessionToken = await createSessionToken(userSession, c.env.SESSION_SECRET);
  setCookie(c, 'afterbuy_session', sessionToken, {
    httpOnly: true,
    secure: getCookieSecureFlag(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });

  return c.json({ success: true, user: userSession });
});

// 7. Get Current User Session & Passkey devices (freshens calendarToken/isVip from DB)
authRouter.get('/me', async (c) => {
  const sessionToken = getCookie(c, 'afterbuy_session');
  if (!sessionToken || !c.env.SESSION_SECRET) return c.json({ user: null });

  const sessionUser = await verifySessionToken(sessionToken, c.env.SESSION_SECRET);
  if (!sessionUser) return c.json({ user: null });

  const db = getDb(c.env.DB);
  const userRecord = await db.select().from(users).where(eq(users.id, sessionUser.id)).get();
  if (!userRecord) return c.json({ user: null });

  const freshUser: UserSession = {
    id: userRecord.id,
    email: userRecord.email,
    calendarToken: userRecord.calendarToken,
    isVip: Boolean(userRecord.isVip),
  };

  const allCreds = await db
    .select()
    .from(passkeyCredentials)
    .where(eq(passkeyCredentials.userId, freshUser.id))
    .all();

  const devices = allCreds.map(cred => ({
    id: cred.id,
    deviceName: cred.deviceName,
    createdAt: cred.createdAt,
    lastUsedAt: cred.lastUsedAt,
  }));

  return c.json({ user: freshUser, devices });
});

// 8. Delete a Passkey Credential (Scoped by userId to prevent IDOR)
authRouter.delete('/passkey/:id', async (c) => {
  const auth = await getAuthenticatedSessionUser(c);
  if (!auth.user) return c.json({ error: auth.error || '請先登入' }, (auth.status || 401) as 401 | 503);

  const credId = c.req.param('id');
  const db = getDb(c.env.DB);

  await db
    .delete(passkeyCredentials)
    .where(and(eq(passkeyCredentials.id, credId), eq(passkeyCredentials.userId, auth.user.id)))
    .run();

  return c.json({ success: true, message: 'Passkey 憑證已刪除' });
});

// 9. Logout
authRouter.post('/logout', async (c) => {
  deleteCookie(c, 'afterbuy_session', { path: '/' });
  return c.json({ success: true, message: '已安全登出' });
});

