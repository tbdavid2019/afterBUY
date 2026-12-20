import { Hono } from 'hono';
import { HonoEnv } from '../types.ts';
import { requireAuth } from '../middleware/auth.ts';

export const uploadRouter = new Hono<HonoEnv>();

const MAX_FILE_SIZE = 5 * 1024 * 1024;

// Allowed safe image MIME types and trusted extensions
const ALLOWED_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function matchesImageMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    );
  }
  if (mimeType === 'image/gif') {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  if (mimeType === 'image/webp') {
    return (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    );
  }
  return false;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function storeValidatedImage(
  file: File,
  r2?: R2Bucket
): Promise<{ url?: string; error?: string }> {
  if (file.size > MAX_FILE_SIZE) {
    return { error: '圖片大小不能超過 5MB' };
  }
  const mimeType = file.type?.toLowerCase() || '';
  const safeExt = ALLOWED_MIME_TYPES[mimeType];
  if (!safeExt) {
    return { error: '僅支援 JPG, PNG, WEBP, GIF 格式圖片' };
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (!matchesImageMagicBytes(bytes, mimeType)) {
    return { error: '圖片檔案內容格式不符，請上傳真實圖片' };
  }

  const fileKey = `photos/${crypto.randomUUID()}.${safeExt}`;
  if (r2) {
    await r2.put(fileKey, arrayBuffer, {
      httpMetadata: { contentType: mimeType },
    });
    return { url: `/api/media/${fileKey}` };
  }

  return { url: `data:${mimeType};base64,${bytesToBase64(bytes)}` };
}

// Upload image to Cloudflare R2
uploadRouter.post('/upload', requireAuth, async (c) => {
  const body = await c.req.parseBody();
  const file = body['file'];

  if (!file || !(file instanceof File)) {
    return c.json({ error: '請提供有效的圖片檔案' }, 400);
  }

  const result = await storeValidatedImage(file, c.env.R2);
  if (result.error || !result.url) {
    return c.json({ error: result.error || '圖片上傳失敗' }, 400);
  }

  return c.json({ success: true, url: result.url });
});

// Batch Upload multiple images to Cloudflare R2
uploadRouter.post('/upload/batch', requireAuth, async (c) => {
  const formData = await c.req.formData();
  const fileEntries = formData.getAll('files').filter((f): f is File => f instanceof File);

  if (fileEntries.length === 0) {
    const single = formData.get('file');
    if (single instanceof File) {
      fileEntries.push(single);
    }
  }

  if (fileEntries.length === 0) {
    return c.json({ error: '請提供至少一張圖片檔案' }, 400);
  }

  if (fileEntries.length > 10) {
    return c.json({ error: '單次批次上傳最多 10 張圖片' }, 400);
  }

  const uploadedUrls: string[] = [];

  for (const file of fileEntries) {
    const result = await storeValidatedImage(file, c.env.R2);
    if (result.url) {
      uploadedUrls.push(result.url);
    }
  }

  return c.json({
    success: true,
    count: uploadedUrls.length,
    urls: uploadedUrls,
  });
});

// Serve media from Cloudflare R2 with strict key prefix and hardened headers
uploadRouter.get('/media/*', async (c) => {
  const key = c.req.path.replace(/^\/api\/media\//, '');
  if (!key || !key.startsWith('photos/') || key.includes('..') || !c.env.R2) {
    return c.notFound();
  }

  const object = await c.env.R2.get(key);
  if (!object) {
    return c.notFound();
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('Cache-Control', 'private, max-age=86400');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");

  return new Response(object.body, { headers });
});

