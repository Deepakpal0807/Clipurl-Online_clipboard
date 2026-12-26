import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;
export const FILE_ID_REGEX = /^[a-zA-Z0-9_-]{12,64}$/;
export const RESERVED_SLUGS = new Set([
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

export const MAX_TEXT_BYTES = 380000;
export const GUEST_MAX_TEXT_CHARS = 100000;
export const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_ATTACHMENTS = 10;
export const CHUNK_BYTE_SIZE = 337500; // -> 450,000 base64 chars (exact multiple of 3!)
export const MAX_CHUNKS_PER_FILE = 14;

export const CODE_LANGUAGES = [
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
];

export const EXPIRY_OPTIONS = [
  { id: 'never', label: 'Never expires', ms: null },
  { id: '1h', label: '1 hour', ms: 60 * 60 * 1000 },
  { id: '24h', label: '24 hours', ms: 24 * 60 * 60 * 1000 },
  { id: '7d', label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
  { id: '30d', label: '30 days', ms: 30 * 24 * 60 * 60 * 1000 },
];

export const VIEW_LIMIT_VALUES = [1, 3, 5, 10, 15, 20, 40, 50, 100, 200];

export const VIEW_LIMIT_OPTIONS = [
  { id: 'none', label: 'No view limit', value: null },
  ...VIEW_LIMIT_VALUES.map((n) => ({
    id: String(n),
    label: n === 1 ? '1 view (auto-delete)' : `${n} views (auto-delete)`,
    value: n,
  })),
];

const ADJECTIVES = [
  'amber',
  'swift',
  'crisp',
  'cedar',
  'linen',
  'brisk',
  'clear',
  'slate',
  'maple',
  'quiet',
  'solar',
  'frost',
  'drift',
  'coral',
  'stone',
  'fresh',
];

const NOUNS = [
  'notes',
  'clip',
  'brief',
  'draft',
  'sheet',
  'drop',
  'stack',
  'folio',
  'memo',
  'link',
  'cache',
  'desk',
  'board',
  'page',
  'pack',
  'vault',
];

export function normalizeSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function isValidSlug(slug) {
  const s = String(slug || '');
  return SLUG_REGEX.test(s) && !RESERVED_SLUGS.has(s);
}

export function generateRandomSlug() {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 89);
  return `${adj}-${noun}-${num}`;
}

export function generateFileId() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = 'f_';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function detectCategory(mimeType, fileName = '') {
  const m = String(mimeType || '').toLowerCase();
  const n = String(fileName || '').toLowerCase();
  if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/.test(n)) {
    return 'image';
  }
  if (m.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/.test(n)) {
    return 'audio';
  }
  if (m.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(n)) {
    return 'video';
  }
  return 'file';
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function safeHttpUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function extractUrls(text) {
  const matches = String(text || '').match(/https?:\/\/[^\s<>()]+/g) || [];
  const seen = new Set();
  const result = [];
  for (const m of matches) {
    const cleaned = m.replace(/[.,;:!?'"\]]+$/, '');
    const valid = safeHttpUrl(cleaned);
    if (valid && !seen.has(valid)) {
      seen.add(valid);
      result.push(valid);
    }
    if (result.length >= 20) break;
  }
  return result;
}

export function getHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function getFileExtension(name) {
  const parts = String(name || '').split('.');
  if (parts.length < 2) return 'FILE';
  return parts.pop().toUpperCase().slice(0, 5) || 'FILE';
}

export function toMillis(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number') return ts;
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return null;
}

export function isClipExpired(expiresAt) {
  const ms = toMillis(expiresAt);
  return ms !== null && ms <= Date.now();
}

export function formatRelativeTime(ts) {
  const ms = toMillis(ts);
  if (!ms) return 'Just now';
  const diff = Date.now() - ms;
  const abs = Math.abs(diff);
  const mins = Math.floor(abs / 60000);
  if (mins < 1) return diff >= 0 ? 'Just now' : 'In a moment';
  if (mins < 60) return diff >= 0 ? `${mins}m ago` : `in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return diff >= 0 ? `${hrs}h ago` : `in ${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return diff >= 0 ? `${days}d ago` : `in ${days}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function bytesToBase64(uint8) {
  const blockSize = 0x8000;
  let binary = '';
  for (let i = 0; i < uint8.length; i += blockSize) {
    const slice = uint8.subarray(i, i + blockSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function fileToBase64Chunks(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunks = [];
  if (bytes.length === 0) {
    chunks.push('');
  } else {
    for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTE_SIZE) {
      chunks.push(bytesToBase64(bytes.subarray(offset, offset + CHUNK_BYTE_SIZE)));
    }
  }
  return {
    chunks,
    sizeBytes: bytes.length,
    mimeType: String(file.type || 'application/octet-stream').slice(0, 120),
    category: detectCategory(file.type, file.name),
  };
}

export async function fetchSlugStatus(slug) {
  const res = await fetch(`/api/clips/${encodeURIComponent(slug)}/status`);
  if (!res.ok) {
    return { slug, valid: false, exists: false };
  }
  return res.json();
}

export async function loadClipWithFiles(slug) {
  const clipRef = doc(db, 'clips', slug);
  let clipSnap;
  try {
    clipSnap = await getDoc(clipRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `clips/${slug}`);
  }
  if (!clipSnap.exists()) return null;
  const clip = { id: clipSnap.id, ...clipSnap.data() };
  const fileIds = Array.isArray(clip.fileIds) ? clip.fileIds : [];
  const files = await Promise.all(
    fileIds.map(async (fileId) => {
      try {
        const fSnap = await getDoc(doc(db, 'clipFiles', fileId));
        return fSnap.exists() ? { id: fSnap.id, ...fSnap.data() } : null;
      } catch (err) {
        console.warn(`Unable to load attachment ${fileId}:`, err?.message || err);
        return null;
      }
    }),
  );
  return { clip, files: files.filter(Boolean) };
}

export async function loadFileBlob(fileMeta, onProgress) {
  const chunkCount = Math.max(0, Number(fileMeta.chunkCount) || 0);
  const parts = new Array(chunkCount);
  let loaded = 0;

  const indices = Array.from({ length: chunkCount }, (_, i) => i);
  const batchSize = 3;
  for (let b = 0; b < indices.length; b += batchSize) {
    const slice = indices.slice(b, b + batchSize);
    await Promise.all(
      slice.map(async (idx) => {
        const chunkId = `${fileMeta.id}_${idx}`;
        let snap;
        try {
          snap = await getDoc(doc(db, 'clipChunks', chunkId));
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `clipChunks/${chunkId}`);
        }
        if (!snap.exists()) {
          throw new Error(`Missing file chunk ${idx + 1} of ${chunkCount}.`);
        }
        parts[idx] = base64ToBytes(snap.data().data || '');
        loaded += 1;
        onProgress?.(loaded / Math.max(1, chunkCount));
      }),
    );
  }

  return new Blob(parts, { type: fileMeta.mimeType || 'application/octet-stream' });
}

export async function deleteFileDocs(fileMeta) {
  const chunkCount = Math.max(0, Number(fileMeta.chunkCount) || 0);
  for (let i = 0; i < chunkCount; i += 1) {
    const chunkId = `${fileMeta.id}_${i}`;
    try {
      await deleteDoc(doc(db, 'clipChunks', chunkId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `clipChunks/${chunkId}`);
    }
  }
  try {
    await deleteDoc(doc(db, 'clipFiles', fileMeta.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `clipFiles/${fileMeta.id}`);
  }
}

export async function deleteClipCompletely(clip) {
  const fileIds = Array.isArray(clip.fileIds) ? clip.fileIds : [];
  for (const fileId of fileIds) {
    try {
      const fSnap = await getDoc(doc(db, 'clipFiles', fileId));
      if (fSnap.exists()) {
        await deleteFileDocs({ id: fSnap.id, ...fSnap.data() });
      }
    } catch (err) {
      console.warn(`Skipped deleting attachment ${fileId}:`, err?.message || err);
    }
  }
  try {
    await deleteDoc(doc(db, 'clips', clip.slug || clip.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `clips/${clip.slug || clip.id}`);
  }
}

export async function saveClipWithFiles({
  user,
  slug,
  isExistingOwned,
  existingFiles = [],
  removedFiles = [],
  title,
  text,
  contentMode,
  codeLanguage,
  isPublic,
  expiryId,
  keptFiles = [],
  newFiles = [],
  newLinks = [],
  onProgress,
}) {
  const ownerId = user.uid;
  const ownerName = String(user.displayName || 'Anonymous').trim().slice(0, 100) || 'Anonymous';
  const safeLanguage = CODE_LANGUAGES.includes(codeLanguage) ? codeLanguage : 'plaintext';
  const option = EXPIRY_OPTIONS.find((o) => o.id === expiryId) || EXPIRY_OPTIONS[0];
  const expiresAt = option.ms ? Timestamp.fromMillis(Date.now() + option.ms) : null;
  const safeText = String(text || '').slice(0, MAX_TEXT_BYTES);
  const textBytes = new TextEncoder().encode(safeText).length;
  const safeTitle = String(title || '').trim().slice(0, 140);

  const totalUnits =
    1 +
    newLinks.length +
    newFiles.reduce((acc, f) => acc + Math.max(1, Math.ceil((f.size || 1) / CHUNK_BYTE_SIZE)) + 1, 0) +
    (newFiles.length + newLinks.length > 0 ? 1 : 0);
  let completedUnits = 0;
  const bump = (label) => {
    completedUnits += 1;
    onProgress?.({ ratio: Math.min(1, completedUnits / Math.max(1, totalUnits)), label });
  };

  // 1. Ensure parent clip exists with the target isPublic/expiresAt BEFORE creating child docs.
  //    For existing owned clips, sync parent + kept files + kept chunks atomically in one batch.
  if (isExistingOwned) {
    const keptIds = keptFiles.map((f) => f.id);
    const keptBytes = Math.round(
      textBytes + keptFiles.reduce((acc, f) => acc + (Number(f.sizeBytes) || 0), 0),
    );
    const batch = writeBatch(db);
    batch.update(doc(db, 'clips', slug), {
      slug,
      ownerId,
      ownerName,
      title: safeTitle,
      text: safeText,
      contentMode,
      codeLanguage: safeLanguage,
      fileIds: keptIds,
      attachmentCount: keptIds.length,
      totalBytes: keptBytes,
      isPublic,
      expiresAt,
      updatedAt: serverTimestamp(),
    });
    for (const fileMeta of keptFiles) {
      const needsSync =
        fileMeta.isPublic !== isPublic || toMillis(fileMeta.expiresAt) !== toMillis(expiresAt);
      if (needsSync) {
        batch.update(doc(db, 'clipFiles', fileMeta.id), { isPublic, expiresAt });
        const chunkCount = Math.max(0, Number(fileMeta.chunkCount) || 0);
        for (let i = 0; i < chunkCount; i += 1) {
          batch.update(doc(db, 'clipChunks', `${fileMeta.id}_${i}`), { isPublic, expiresAt });
        }
      }
    }
    for (const oldFile of removedFiles) {
      if (existingFiles.some((ef) => ef.id === oldFile.id)) {
        const chunkCount = Math.max(0, Number(oldFile.chunkCount) || 0);
        for (let i = 0; i < chunkCount; i += 1) {
          batch.delete(doc(db, 'clipChunks', `${oldFile.id}_${i}`));
        }
        batch.delete(doc(db, 'clipFiles', oldFile.id));
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `clips/${slug}`);
    }
  } else {
    try {
      await setDoc(doc(db, 'clips', slug), {
        slug,
        ownerId,
        ownerName,
        title: safeTitle,
        text: safeText,
        contentMode,
        codeLanguage: safeLanguage,
        fileIds: [],
        attachmentCount: 0,
        totalBytes: Math.round(textBytes),
        isPublic,
        expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `clips/${slug}`);
    }
  }
  bump(isExistingOwned ? 'Updated clip metadata…' : 'Reserved URL…');

  const MIME_RE = /^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*$/;

  // 2. Upload new files: create clipFiles/{fileId} FIRST, then clipChunks/{fileId}_{i}
  const createdFileMeta = [];
  for (const file of newFiles) {
    const fileId = generateFileId();
    const { chunks, sizeBytes, mimeType, category } = await fileToBase64Chunks(file);
    const safeMime = MIME_RE.test(mimeType) ? mimeType : 'application/octet-stream';
    const fileDoc = {
      id: fileId,
      clipSlug: slug,
      ownerId,
      name: String(file.name || 'file').trim().slice(0, 200) || 'file',
      mimeType: safeMime,
      category,
      sizeBytes: Math.round(sizeBytes),
      chunkCount: chunks.length,
      externalUrl: '',
      isPublic,
      expiresAt,
      createdAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'clipFiles', fileId), fileDoc);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `clipFiles/${fileId}`);
    }
    bump(`Registered ${fileDoc.name}`);

    for (let i = 0; i < chunks.length; i += 1) {
      const chunkId = `${fileId}_${i}`;
      try {
        await setDoc(doc(db, 'clipChunks', chunkId), {
          fileId,
          clipSlug: slug,
          ownerId,
          index: i,
          data: chunks[i],
          isPublic,
          expiresAt,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `clipChunks/${chunkId}`);
      }
      bump(`Uploading ${fileDoc.name} (${i + 1}/${chunks.length})…`);
    }
    createdFileMeta.push(fileDoc);
  }

  // 3. Create new link items
  for (const link of newLinks) {
    const fileId = generateFileId();
    const safeLinkUrl = safeHttpUrl(link.url);
    if (!safeLinkUrl) continue;
    const linkDoc = {
      id: fileId,
      clipSlug: slug,
      ownerId,
      name: String(link.name || getHostname(safeLinkUrl)).trim().slice(0, 200) || 'link',
      mimeType: 'text/uri-list',
      category: 'link',
      sizeBytes: 0,
      chunkCount: 0,
      externalUrl: safeLinkUrl.slice(0, 2000),
      isPublic,
      expiresAt,
      createdAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'clipFiles', fileId), linkDoc);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `clipFiles/${fileId}`);
    }
    createdFileMeta.push(linkDoc);
    bump(`Saved link ${linkDoc.name}`);
  }

  // 4. Finalize clip.fileIds & totalBytes if new items were added
  if (createdFileMeta.length > 0) {
    const allFiles = [
      ...keptFiles.map((f) => ({ ...f, isPublic, expiresAt })),
      ...createdFileMeta,
    ];
    const fileIds = allFiles.map((f) => f.id);
    const totalBytes = Math.round(
      textBytes + allFiles.reduce((acc, f) => acc + (Number(f.sizeBytes) || 0), 0),
    );
    try {
      await updateDoc(doc(db, 'clips', slug), {
        fileIds,
        attachmentCount: fileIds.length,
        totalBytes,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `clips/${slug}`);
    }
    bump('Finishing up…');
  }

  // 5. Clean up removed attachments after clip doc no longer references them
  for (const oldFile of removedFiles) {
    if (existingFiles.some((ef) => ef.id === oldFile.id)) {
      await deleteFileDocs(oldFile);
    }
  }

  return loadClipWithFiles(slug);
}

export async function saveGuestTextClip({
  slug,
  title,
  text,
  contentMode,
  codeLanguage,
  expiryId,
  maxViews = null,
}) {
  const safeMode = contentMode === 'code' || contentMode === 'markdown' ? contentMode : 'text';
  const safeExpiry = ['1h', '24h', '7d', '30d'].includes(expiryId) ? expiryId : '24h';
  const parsedMax = VIEW_LIMIT_VALUES.includes(maxViews) ? maxViews : null;
  const res = await fetch('/api/clips/guest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug,
      title,
      text,
      contentMode: safeMode,
      codeLanguage: CODE_LANGUAGES.includes(codeLanguage) ? codeLanguage : 'plaintext',
      expiryId: safeExpiry,
      maxViews: parsedMax,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not save guest clip.');
  }
  return {
    clip: {
      id: data.slug,
      slug: data.slug,
      ownerId: 'guest',
      ownerName: 'Guest',
      title: data.title || '',
      text: data.text || '',
      contentMode: data.contentMode || 'text',
      codeLanguage: data.codeLanguage || 'plaintext',
      fileIds: [],
      attachmentCount: 0,
      totalBytes: data.totalBytes || 0,
      isPublic: true,
      maxViews: data.maxViews ?? null,
      viewCount: 0,
      viewsRemaining: data.maxViews ?? null,
      deletedAfterRead: false,
      isJustCreated: true,
      expiresAt: data.expiresAtMs || null,
      updatedAt: Date.now(),
      createdAt: Date.now(),
    },
    files: [],
  };
}

export async function accessLimitedClip(slug) {
  const res = await fetch(`/api/clips/${encodeURIComponent(slug)}/access`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Could not open this clip.');
    err.status = res.status;
    throw err;
  }
  return {
    clip: {
      id: data.slug,
      slug: data.slug,
      ownerId: data.ownerId || 'guest',
      ownerName: data.ownerName || 'Guest',
      title: data.title || '',
      text: data.text || '',
      contentMode: data.contentMode || 'text',
      codeLanguage: data.codeLanguage || 'plaintext',
      fileIds: [],
      attachmentCount: 0,
      totalBytes: data.totalBytes || 0,
      isPublic: true,
      maxViews: data.maxViews ?? null,
      viewCount: data.viewCount ?? 0,
      viewsRemaining: data.viewsRemaining ?? null,
      deletedAfterRead: Boolean(data.deletedAfterRead),
      isJustCreated: false,
      expiresAt: data.expiresAtMs || null,
      updatedAt: data.updatedAtMs || Date.now(),
    },
    files: [],
  };
}
