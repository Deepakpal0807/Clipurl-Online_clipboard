import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'firebase-applet-config.json');
if (!fs.existsSync(configPath)) {
  throw new Error('Missing firebase-applet-config.json in project root.');
}
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });

const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;
const FILE_ID_REGEX = /^[a-zA-Z0-9_-]{12,64}$/;
const RESERVED_SLUGS = new Set([
  'api',
  'raw',
  'assets',
  'static',
  'health',
  'admin',
  'login',
  'signin',
  'favicon',
  'robots',
]);
const GUEST_ALLOWED_MODES = new Set(['text', 'code', 'markdown']);
const GUEST_ALLOWED_LANGUAGES = new Set([
  'plaintext',
  'javascript',
  'typescript',
  'python',
  'json',
  'html',
  'css',
  'bash',
  'sql',
  'go',
  'rust',
  'yaml',
  'markdown',
]);
const GUEST_EXPIRY_MS = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};
const GUEST_MAX_TEXT_CHARS = 100000;
const GUEST_MAX_TEXT_BYTES = 150000;
const GUEST_RATE_WINDOW_MS = 10 * 60 * 1000;
const GUEST_RATE_MAX = 20;
const guestRateMap = new Map();

function checkGuestRateLimit(ip) {
  const now = Date.now();
  const key = String(ip || 'unknown');
  if (guestRateMap.size > 5000) {
    for (const [k, hits] of guestRateMap) {
      const fresh = hits.filter((t) => now - t < GUEST_RATE_WINDOW_MS);
      if (fresh.length === 0) guestRateMap.delete(k);
      else guestRateMap.set(k, fresh);
    }
  }
  const hits = (guestRateMap.get(key) || []).filter((t) => now - t < GUEST_RATE_WINDOW_MS);
  if (hits.length >= GUEST_RATE_MAX) {
    guestRateMap.set(key, hits);
    return false;
  }
  hits.push(now);
  guestRateMap.set(key, hits);
  return true;
}

const SAFE_INLINE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'video/mp4',
  'video/webm',
]);

function isExpired(expiresAt) {
  if (!expiresAt) return false;
  const ms =
    typeof expiresAt.toMillis === 'function'
      ? expiresAt.toMillis()
      : expiresAt instanceof Date
        ? expiresAt.getTime()
        : Number(expiresAt);
  return Number.isFinite(ms) && ms <= Date.now();
}

function sanitizeFilename(name) {
  return String(name || 'download')
    .replace(/[\r\n"\\/:*?<>|]+/g, '_')
    .slice(0, 180) || 'download';
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'clipurl' });
});

const ALLOWED_MAX_VIEWS = new Set([1, 3, 5, 10, 15, 20, 40, 50, 100, 200]);

function parseGuestMaxViews(raw) {
  if (raw === null || raw === undefined || raw === '' || raw === 'none' || raw === 0 || raw === '0') {
    return { value: null };
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || !ALLOWED_MAX_VIEWS.has(n)) {
    return { error: 'View limit must be No limit or one of: 1, 3, 5, 10, 15, 20, 40, 50, 100, 200.' };
  }
  return { value: n };
}

const accessRateMap = new Map();
function checkAccessRateLimit(ip) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxHits = 60;
  const key = String(ip || 'unknown');
  if (accessRateMap.size > 5000) {
    for (const [k, hits] of accessRateMap) {
      const fresh = hits.filter((t) => now - t < windowMs);
      if (fresh.length === 0) accessRateMap.delete(k);
      else accessRateMap.set(k, fresh);
    }
  }
  const hits = (accessRateMap.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= maxHits) {
    accessRateMap.set(key, hits);
    return false;
  }
  hits.push(now);
  accessRateMap.set(key, hits);
  return true;
}

function serializeExpiresAtMs(expiresAt) {
  if (!expiresAt) return null;
  if (typeof expiresAt.toMillis === 'function') return expiresAt.toMillis();
  if (expiresAt instanceof Date) return expiresAt.getTime();
  const n = Number(expiresAt);
  return Number.isFinite(n) ? n : null;
}

app.post('/api/clips/guest', express.json({ limit: '200kb' }), async (req, res) => {
  if (!checkGuestRateLimit(req.ip)) {
    return res.status(429).json({
      error: 'Too many guest clips created recently. Please wait a few minutes or sign in.',
    });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const slug = String(body.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug) || RESERVED_SLUGS.has(slug)) {
    return res.status(400).json({
      error: 'Choose a valid URL slug (3–48 lowercase letters, numbers, or hyphens).',
    });
  }

  const title = String(body.title || '').trim().slice(0, 140);
  const text = String(body.text || '');
  if (!text.trim() && !title) {
    return res.status(400).json({ error: 'Add some text before saving.' });
  }
  if (text.length > GUEST_MAX_TEXT_CHARS || Buffer.byteLength(text, 'utf8') > GUEST_MAX_TEXT_BYTES) {
    return res.status(413).json({
      error: 'Guest clips are limited to 100,000 characters. Sign in for larger clips.',
    });
  }

  const parsedLimit = parseGuestMaxViews(body.maxViews);
  if (parsedLimit.error) {
    return res.status(400).json({ error: parsedLimit.error });
  }
  const maxViews = parsedLimit.value;

  const contentMode = GUEST_ALLOWED_MODES.has(body.contentMode) ? body.contentMode : 'text';
  const codeLanguage = GUEST_ALLOWED_LANGUAGES.has(body.codeLanguage)
    ? body.codeLanguage
    : 'plaintext';
  const expiryId = Object.hasOwn(GUEST_EXPIRY_MS, body.expiryId) ? body.expiryId : '24h';
  const expiresAt = new Date(Date.now() + GUEST_EXPIRY_MS[expiryId]);
  const totalBytes = Buffer.byteLength(text, 'utf8');

  try {
    await db.collection('clips').doc(slug).create({
      slug,
      ownerId: 'guest',
      ownerName: 'Guest',
      title,
      text,
      contentMode,
      codeLanguage,
      fileIds: [],
      attachmentCount: 0,
      totalBytes,
      isPublic: true,
      maxViews,
      viewCount: 0,
      expiresAt,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return res.status(201).json({
      slug,
      title,
      text,
      contentMode,
      codeLanguage,
      fileIds: [],
      attachmentCount: 0,
      totalBytes,
      isPublic: true,
      maxViews,
      viewCount: 0,
      viewsRemaining: maxViews,
      expiresAtMs: expiresAt.getTime(),
      ownerName: 'Guest',
      isGuest: true,
    });
  } catch (err) {
    const code = err?.code;
    if (code === 6 || code === 'ALREADY_EXISTS' || /already exists/i.test(String(err?.message || ''))) {
      return res.status(409).json({
        error: 'That URL slug is already taken. Pick another or click random.',
      });
    }
    console.error('Guest clip creation failed:', err?.message || err);
    return res.status(500).json({ error: 'Could not save clip. Please try again.' });
  }
});

app.get('/api/clips/:slug/status', async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug)) {
    return res.status(400).json({ slug, valid: false, exists: false });
  }
  try {
    const snap = await db.collection('clips').doc(slug).get();
    if (!snap.exists) {
      return res.json({ slug, valid: true, exists: false });
    }
    const data = snap.data() || {};
    const expired = isExpired(data.expiresAt);
    const isPublic = data.isPublic === true;
    const maxViews = Number.isInteger(data.maxViews) && data.maxViews >= 1 ? data.maxViews : null;
    const currentViews = Number.isInteger(data.viewCount) && data.viewCount >= 0 ? data.viewCount : 0;
    const hasViewLimit = maxViews !== null;
    if (hasViewLimit && isPublic && !expired) {
      const viewsRemaining = Math.max(0, maxViews - currentViews);
      if (viewsRemaining <= 0) {
        return res.json({ slug, valid: true, exists: false });
      }
      return res.json({
        slug,
        valid: true,
        exists: true,
        isPublic: true,
        expired: false,
        hasViewLimit: true,
        maxViews,
        viewsRemaining,
      });
    }
    return res.json({
      slug,
      valid: true,
      exists: true,
      isPublic,
      expired,
      hasViewLimit: false,
      ...(isPublic && !expired && data.title ? { title: String(data.title).slice(0, 140) } : {}),
    });
  } catch (err) {
    console.error('Status check failed:', err?.message || err);
    return res.status(500).json({ error: 'Unable to check URL status' });
  }
});

app.post('/api/clips/:slug/access', async (req, res) => {
  if (!checkAccessRateLimit(req.ip)) {
    return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
  }
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug) || RESERVED_SLUGS.has(slug)) {
    return res.status(400).json({ error: 'Invalid URL slug.' });
  }

  const clipRef = db.collection('clips').doc(slug);
  res.setHeader('Cache-Control', 'no-store');

  try {
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(clipRef);
      if (!snap.exists) {
        return { status: 404, body: { error: 'This clip was not found or has already been auto-deleted.' } };
      }
      const data = snap.data() || {};
      if (data.isPublic !== true) {
        return { status: 403, body: { error: 'This clip is private.' } };
      }
      if (isExpired(data.expiresAt)) {
        tx.delete(clipRef);
        return { status: 410, body: { error: 'This clip has expired.' } };
      }

      const maxViews = Number.isInteger(data.maxViews) && data.maxViews >= 1 ? data.maxViews : null;
      const baseClip = {
        slug: data.slug || slug,
        ownerId: data.ownerId || 'guest',
        ownerName: data.ownerName || 'Guest',
        title: String(data.title || ''),
        text: String(data.text || ''),
        contentMode: GUEST_ALLOWED_MODES.has(data.contentMode) ? data.contentMode : 'text',
        codeLanguage: GUEST_ALLOWED_LANGUAGES.has(data.codeLanguage) ? data.codeLanguage : 'plaintext',
        fileIds: [],
        attachmentCount: 0,
        totalBytes: Number(data.totalBytes) || 0,
        isPublic: true,
        expiresAtMs: serializeExpiresAtMs(data.expiresAt),
        updatedAtMs: serializeExpiresAtMs(data.updatedAt) || Date.now(),
      };

      if (maxViews === null) {
        return {
          status: 200,
          body: {
            ...baseClip,
            maxViews: null,
            viewCount: 0,
            viewsRemaining: null,
            deletedAfterRead: false,
          },
        };
      }

      const currentViews = Number.isInteger(data.viewCount) && data.viewCount >= 0 ? data.viewCount : 0;
      if (currentViews >= maxViews) {
        tx.delete(clipRef);
        return { status: 410, body: { error: 'This clip reached its view limit and has been deleted.' } };
      }

      const nextViews = currentViews + 1;
      const viewsRemaining = Math.max(0, maxViews - nextViews);
      if (nextViews >= maxViews) {
        tx.delete(clipRef);
        return {
          status: 200,
          body: {
            ...baseClip,
            maxViews,
            viewCount: nextViews,
            viewsRemaining: 0,
            deletedAfterRead: true,
          },
        };
      }

      tx.update(clipRef, { viewCount: nextViews });
      return {
        status: 200,
        body: {
          ...baseClip,
          maxViews,
          viewCount: nextViews,
          viewsRemaining,
          deletedAfterRead: false,
        },
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('View-limited clip access failed:', err?.message || err);
    return res.status(500).json({ error: 'Could not open this clip. Please try again.' });
  }
});

app.get('/raw/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug)) {
    return res.status(400).type('text/plain').send('Invalid URL slug.');
  }
  try {
    const snap = await db.collection('clips').doc(slug).get();
    if (!snap.exists) {
      return res.status(404).type('text/plain').send('Clip not found.');
    }
    const data = snap.data() || {};
    if (data.isPublic !== true) {
      return res.status(403).type('text/plain').send('This clip is private.');
    }
    if (isExpired(data.expiresAt)) {
      return res.status(410).type('text/plain').send('This clip has expired.');
    }
    if (Number.isInteger(data.maxViews) && data.maxViews >= 1) {
      return res
        .status(403)
        .type('text/plain')
        .send('This message has a view limit and must be revealed from the ClipURL web page.');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'no-store');
    res.type('text/plain; charset=utf-8').send(String(data.text || ''));
  } catch (err) {
    console.error('Raw clip fetch failed:', err?.message || err);
    return res.status(500).type('text/plain').send('Failed to load clip.');
  }
});

app.get('/raw/:slug/:fileId', async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  const fileId = String(req.params.fileId || '').trim();
  if (!SLUG_REGEX.test(slug) || !FILE_ID_REGEX.test(fileId)) {
    return res.status(400).type('text/plain').send('Invalid attachment URL.');
  }
  try {
    const [clipSnap, fileSnap] = await Promise.all([
      db.collection('clips').doc(slug).get(),
      db.collection('clipFiles').doc(fileId).get(),
    ]);
    if (!clipSnap.exists || !fileSnap.exists) {
      return res.status(404).type('text/plain').send('Attachment not found.');
    }
    const clip = clipSnap.data() || {};
    const file = fileSnap.data() || {};
    if (
      clip.isPublic !== true ||
      file.isPublic !== true ||
      file.clipSlug !== slug ||
      file.ownerId !== clip.ownerId ||
      !Array.isArray(clip.fileIds) ||
      !clip.fileIds.includes(fileId)
    ) {
      return res.status(403).type('text/plain').send('This attachment is private.');
    }
    if (isExpired(clip.expiresAt) || isExpired(file.expiresAt)) {
      return res.status(410).type('text/plain').send('This attachment has expired.');
    }
    if (file.category === 'link' && file.externalUrl) {
      const target = String(file.externalUrl);
      if (/^https?:\/\/[^\s/]+/i.test(target)) {
        return res.redirect(302, target);
      }
      return res.status(400).type('text/plain').send('Invalid external link.');
    }

    const chunkCount = Math.max(0, Math.min(14, Number(file.chunkCount) || 0));
    const chunkRefs = [];
    for (let i = 0; i < chunkCount; i += 1) {
      chunkRefs.push(db.collection('clipChunks').doc(`${fileId}_${i}`));
    }
    const chunkSnaps = chunkRefs.length ? await db.getAll(...chunkRefs) : [];
    const parts = [];
    for (const cs of chunkSnaps) {
      if (!cs.exists) {
        return res.status(404).type('text/plain').send('Attachment data is incomplete.');
      }
      const cdata = cs.data() || {};
      if (
        cdata.fileId !== fileId ||
        cdata.clipSlug !== slug ||
        cdata.ownerId !== file.ownerId ||
        cdata.isPublic !== true ||
        isExpired(cdata.expiresAt)
      ) {
        return res.status(403).type('text/plain').send('This attachment is unavailable.');
      }
      parts.push(Buffer.from(String(cdata.data || ''), 'base64'));
    }
    const buffer = Buffer.concat(parts);
    const mime = String(file.mimeType || 'application/octet-stream').slice(0, 120);
    const safeName = sanitizeFilename(file.name);
    const forceDownload = req.query.dl === '1' || !SAFE_INLINE_MIME.has(mime);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', SAFE_INLINE_MIME.has(mime) || /^[a-z0-9.+\/-]+$/i.test(mime) ? mime : 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename="${safeName}"`,
    );
    res.send(buffer);
  } catch (err) {
    console.error('Raw file fetch failed:', err?.message || err);
    return res.status(500).type('text/plain').send('Failed to load attachment.');
  }
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir, { index: false }));

app.get('/{*splat}', (_req, res) => {
  const indexHtml = path.join(distDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    return res.sendFile(indexHtml);
  }
  return res.status(503).type('text/plain').send('App build not found. Run npm run build first.');
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`ClipURL server listening at http://localhost:${port}`);
});
