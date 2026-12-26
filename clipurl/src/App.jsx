import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Code2,
  Copy,
  Dices,
  ExternalLink,
  Eye,
  FileText,
  Flame,
  FolderOpen,
  Globe,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Moon,
  Paperclip,
  Plus,
  QrCode,
  Save,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  CODE_LANGUAGES,
  EXPIRY_OPTIONS,
  GUEST_MAX_TEXT_CHARS,
  MAX_ATTACHMENTS,
  MAX_FILE_BYTES,
  MAX_TEXT_BYTES,
  VIEW_LIMIT_OPTIONS,
  accessLimitedClip,
  deleteClipCompletely,
  extractUrls,
  fetchSlugStatus,
  formatBytes,
  formatRelativeTime,
  generateRandomSlug,
  getHostname,
  isClipExpired,
  isValidSlug,
  loadClipWithFiles,
  normalizeSlug,
  safeHttpUrl,
  saveClipWithFiles,
  saveGuestTextClip,
  toMillis,
} from './utils/clips';
import AttachmentCard from './components/AttachmentCard';
import Lightbox from './components/Lightbox';
import MarkdownView from './components/MarkdownView';
import MyClipsDrawer from './components/MyClipsDrawer';
import QrModal from './components/QrModal';

function getPathSlug() {
  const raw = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (!raw) return '';
  if (raw.startsWith('c/')) return normalizeSlug(raw.slice(2));
  if (raw.includes('/')) return '';
  return normalizeSlug(raw);
}

function extractSlugFromInput(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const path = parsed.pathname.replace(/^\/+|\/+$/g, '');
      const clean = path.startsWith('c/')
        ? path.slice(2)
        : path.startsWith('raw/')
          ? path.slice(4)
          : path;
      return normalizeSlug(clean.split('/')[0]);
    } catch {
      return normalizeSlug(trimmed);
    }
  }
  const noSlash = trimmed.replace(/^\/+|\/+$/g, '');
  const clean = noSlash.startsWith('c/')
    ? noSlash.slice(2)
    : noSlash.startsWith('raw/')
      ? noSlash.slice(4)
      : noSlash;
  return normalizeSlug(clean.split('/')[0]);
}

function getInitialTheme() {
  const saved = localStorage.getItem('clipurl-theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authFallbackUrl, setAuthFallbackUrl] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [myClips, setMyClips] = useState([]);

  // Routing / Active clip
  const [activeSlug, setActiveSlug] = useState(() => getPathSlug());
  const [jumpInput, setJumpInput] = useState('');
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [loadedClip, setLoadedClip] = useState(null);
  const [loadedFiles, setLoadedFiles] = useState([]);
  const [routeError, setRouteError] = useState(null); // null | 'private' | 'expired' | 'reveal' | 'deleted'
  const [revealInfo, setRevealInfo] = useState(null); // { slug, maxViews, viewsRemaining }
  const [revealing, setRevealing] = useState(false);

  // Composer state
  const [slugInput, setSlugInput] = useState(() => getPathSlug() || generateRandomSlug());
  const [slugStatus, setSlugStatus] = useState('checking'); // checking | available | yours | public | private | expired | invalid
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [contentMode, setContentMode] = useState('text'); // text | code | markdown | links
  const [codeLanguage, setCodeLanguage] = useState('javascript');
  const [mdPreview, setMdPreview] = useState(false);
  const [isPublic, setIsPublic] = useState(true);
  const [expiryId, setExpiryId] = useState('24h');
  const [viewLimit, setViewLimit] = useState('none');

  // Attachments & links
  const [keptFiles, setKeptFiles] = useState([]);
  const [removedFiles, setRemovedFiles] = useState([]);
  const [pendingFiles, setPendingFiles] = useState([]); // [{ key, name, sizeBytes, mimeType, category, file }]
  const [pendingLinks, setPendingLinks] = useState([]); // [{ key, name, url, category: 'link' }]
  const [showLinkAdder, setShowLinkAdder] = useState(false);
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [dragging, setDragging] = useState(false);

  // Saving & UI feedback
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(null);
  const [editingOwned, setEditingOwned] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);
  const [toast, setToast] = useState(null);

  const fileInputRef = useRef(null);
  const toastTimer = useRef(null);
  const dragCounter = useRef(0);
  const menuRef = useRef(null);

  const showToast = useCallback((message, type = 'ok') => {
    clearTimeout(toastTimer.current);
    setToast({ message, type });
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // Theme sync
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('clipurl-theme', theme);
  }, [theme]);

  // Embedded iframe warning detection
  useEffect(() => {
    if (window.self !== window.top) {
      setAuthFallbackUrl(window.location.href);
    }
  }, []);

  // Close user menu on outside click
  useEffect(() => {
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Auth listener + owner-scoped realtime My Clips subscription
  useEffect(() => {
    let unsubClips = null;
    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      unsubClips?.();
      unsubClips = null;
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setMyClips([]);
        return;
      }

      const q = query(collection(db, 'clips'), where('ownerId', '==', currentUser.uid));
      unsubClips = onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          items.sort((a, b) => (toMillis(b.updatedAt) || 0) - (toMillis(a.updatedAt) || 0));
          setMyClips(items);
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'clips');
        },
      );
    });

    return () => {
      unsubClips?.();
      unsubAuth();
    };
  }, []);

  const populateComposerFromClip = useCallback((clip, files) => {
    setSlugInput(clip.slug);
    setTitle(clip.title || '');
    setText(clip.text || '');
    setContentMode(clip.contentMode || 'text');
    setCodeLanguage(clip.codeLanguage || 'javascript');
    setIsPublic(clip.isPublic !== false);
    setKeptFiles(files || []);
    setRemovedFiles([]);
    setPendingFiles([]);
    setPendingLinks([]);
    setMdPreview(false);
  }, []);

  const openRoute = useCallback(
    async (slug, pushHistory = true) => {
      const normalized = normalizeSlug(slug);
      if (pushHistory) {
        const target = normalized ? `/${normalized}` : '/';
        if (window.location.pathname !== target) {
          window.history.pushState({}, '', target);
        }
      }
      setActiveSlug(normalized);
      setRouteError(null);
      setRevealInfo(null);
      setEditingOwned(false);

      if (!normalized) {
        setLoadedClip(null);
        setLoadedFiles([]);
        setTitle('');
        setText('');
        setContentMode('text');
        setKeptFiles([]);
        setRemovedFiles([]);
        setPendingFiles([]);
        setPendingLinks([]);
        setIsPublic(true);
        setExpiryId(auth.currentUser ? 'never' : '24h');
        setViewLimit('none');
        setSlugInput(generateRandomSlug());
        return;
      }

      if (!isValidSlug(normalized)) {
        setLoadedClip(null);
        setLoadedFiles([]);
        setSlugInput(normalized);
        setSlugStatus('invalid');
        return;
      }

      setLoadingRoute(true);
      setSlugInput(normalized);
      try {
        const status = await fetchSlugStatus(normalized);
        if (!status.exists) {
          setLoadedClip(null);
          setLoadedFiles([]);
          setSlugStatus('available');
          setTitle('');
          setText('');
          setKeptFiles([]);
          setRemovedFiles([]);
          setPendingFiles([]);
          setPendingLinks([]);
          return;
        }

        if (status.expired && !(auth.currentUser)) {
          setLoadedClip(null);
          setLoadedFiles([]);
          setSlugStatus('expired');
          setRouteError('expired');
          return;
        }

        if (status.hasViewLimit && status.isPublic && !status.expired) {
          setLoadedClip(null);
          setLoadedFiles([]);
          setSlugStatus('public');
          setRevealInfo({
            slug: normalized,
            maxViews: status.maxViews,
            viewsRemaining: status.viewsRemaining,
          });
          setRouteError('reveal');
          return;
        }

        if (!status.isPublic && !auth.currentUser) {
          setLoadedClip(null);
          setLoadedFiles([]);
          setSlugStatus('private');
          setRouteError('private');
          return;
        }

        const loaded = await loadClipWithFiles(normalized);
        if (!loaded) {
          setLoadedClip(null);
          setLoadedFiles([]);
          setSlugStatus('available');
          return;
        }

        const isOwner = Boolean(auth.currentUser && loaded.clip.ownerId === auth.currentUser.uid);
        if (isClipExpired(loaded.clip.expiresAt) && !isOwner) {
          setLoadedClip(null);
          setLoadedFiles([]);
          setSlugStatus('expired');
          setRouteError('expired');
          return;
        }

        setLoadedClip(loaded.clip);
        setLoadedFiles(loaded.files);
        setSlugStatus(isOwner ? 'yours' : 'public');
        if (isOwner) {
          populateComposerFromClip(loaded.clip, loaded.files);
        }
      } catch (err) {
        console.warn('Open route error:', err?.message || err);
        try {
          const retryStatus = await fetchSlugStatus(normalized);
          if (!retryStatus.exists) {
            setLoadedClip(null);
            setLoadedFiles([]);
            setRouteError(null);
            setSlugStatus('available');
            return;
          }
          if (retryStatus.expired) {
            setLoadedClip(null);
            setLoadedFiles([]);
            setRouteError('expired');
            setSlugStatus('expired');
            return;
          }
        } catch {
          // Fall through to private error state below
        }
        setLoadedClip(null);
        setLoadedFiles([]);
        setRouteError('private');
        setSlugStatus('private');
      } finally {
        setLoadingRoute(false);
      }
    },
    [populateComposerFromClip],
  );

  // Load initial route once auth resolves
  useEffect(() => {
    if (!authReady) return;
    if (activeSlug) {
      openRoute(activeSlug, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady]);

  // Browser back / forward
  useEffect(() => {
    const onPop = () => {
      openRoute(getPathSlug(), false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [openRoute]);

  // Live slug availability check while editing slug
  useEffect(() => {
    const s = normalizeSlug(slugInput);
    if (!s || !isValidSlug(s)) {
      setSlugStatus('invalid');
      return undefined;
    }
    if (loadedClip && loadedClip.slug === s && user && loadedClip.ownerId === user.uid) {
      setSlugStatus('yours');
      return undefined;
    }
    setSlugStatus('checking');
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetchSlugStatus(s);
        if (cancelled) return;
        if (!res.exists) {
          setSlugStatus('available');
        } else if (myClips.some((c) => c.slug === s)) {
          setSlugStatus('yours');
        } else if (res.expired) {
          setSlugStatus('expired');
        } else if (res.isPublic) {
          setSlugStatus('public');
        } else {
          setSlugStatus('private');
        }
      } catch {
        if (!cancelled) setSlugStatus('checking');
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slugInput, loadedClip, user, myClips]);

  const handleSignIn = useCallback(async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setAuthFallbackUrl(null);
      return cred.user;
    } catch (err) {
      const code = err?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setAuthFallbackUrl(window.location.href);
        showToast('Popup blocked — use the "Open in Browser to Sign In" link above.', 'error');
      } else {
        showToast(err?.message || 'Sign-in failed.', 'error');
      }
      return null;
    }
  }, [showToast]);

  const handleSignOut = async () => {
    setMenuOpen(false);
    await signOut(auth);
    showToast('Signed out');
    if (loadedClip && !loadedClip.isPublic) {
      openRoute('/');
    }
  };

  const copyText = useCallback(
    async (value, msg = 'Copied to clipboard') => {
      try {
        await navigator.clipboard.writeText(value);
        showToast(msg);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(msg);
      }
    },
    [showToast],
  );

  const copyImageToClipboard = useCallback(
    async ({ url, mimeType }) => {
      try {
        const resp = await fetch(url);
        let blob = await resp.blob();
        if (blob.type !== 'image/png' && mimeType !== 'image/png') {
          const bmp = await createImageBitmap(blob);
          const canvas = document.createElement('canvas');
          canvas.width = bmp.width;
          canvas.height = bmp.height;
          canvas.getContext('2d').drawImage(bmp, 0, 0);
          blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('Image copied to clipboard');
      } catch {
        showToast('Browser blocked image copy — use Download instead.', 'error');
      }
    },
    [showToast],
  );

  const totalAttachmentCount = keptFiles.length + pendingFiles.length + pendingLinks.length;

  const isViewing = Boolean(loadedClip) && !editingOwned;
  const isOwnerOfLoaded = Boolean(loadedClip && user && loadedClip.ownerId === user.uid);

  const addFiles = useCallback(
    (fileList) => {
      if (isViewing) return;
      if (!auth.currentUser) {
        showToast('Sign in with Google to attach images or files (text works without login).', 'error');
        return;
      }
      const incoming = Array.from(fileList || []);
      if (!incoming.length) return;
      const remainingSlots = MAX_ATTACHMENTS - totalAttachmentCount;
      if (remainingSlots <= 0) {
        showToast(`Maximum ${MAX_ATTACHMENTS} attachments per URL.`, 'error');
        return;
      }

      const accepted = [];
      for (const file of incoming.slice(0, remainingSlots)) {
        if (file.size > MAX_FILE_BYTES) {
          showToast(`"${file.name}" exceeds the ${formatBytes(MAX_FILE_BYTES)} file limit.`, 'error');
          continue;
        }
        const m = String(file.type || '').toLowerCase();
        const category = m.startsWith('image/')
          ? 'image'
          : m.startsWith('audio/')
            ? 'audio'
            : m.startsWith('video/')
              ? 'video'
              : 'file';
        accepted.push({
          key: `pf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: file.name || `pasted-${Date.now()}.${m.split('/')[1] || 'bin'}`,
          sizeBytes: file.size,
          mimeType: file.type || 'application/octet-stream',
          category,
          file,
        });
      }
      if (accepted.length) {
        setPendingFiles((prev) => [...prev, ...accepted]);
        showToast(accepted.length === 1 ? `Added ${accepted[0].name}` : `Added ${accepted.length} files`);
      }
    },
    [isViewing, totalAttachmentCount, showToast],
  );

  // Global paste handler for images/files from clipboard!
  useEffect(() => {
    const onPaste = (e) => {
      if (isViewing) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles = [];
      for (const item of items) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length) {
        e.preventDefault();
        addFiles(pastedFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles, isViewing]);

  function handleAddLink(e) {
    e?.preventDefault();
    if (!auth.currentUser) {
      showToast('Sign in with Google to save link cards (you can paste URLs directly in text without login).', 'error');
      return;
    }
    const url = safeHttpUrl(newLinkUrl);
    if (!url) {
      showToast('Enter a valid http:// or https:// URL.', 'error');
      return;
    }
    if (totalAttachmentCount >= MAX_ATTACHMENTS) {
      showToast(`Maximum ${MAX_ATTACHMENTS} attachments per URL.`, 'error');
      return;
    }
    setPendingLinks((prev) => [
      ...prev,
      {
        key: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: newLinkLabel.trim() || getHostname(url),
        url,
        category: 'link',
        sizeBytes: 0,
      },
    ]);
    setNewLinkUrl('');
    setNewLinkLabel('');
    setShowLinkAdder(false);
    showToast('Link added');
  }

  async function handleSave() {
    const slug = normalizeSlug(slugInput);
    if (!isValidSlug(slug)) {
      showToast('Choose a valid URL slug (3–48 letters, numbers, or hyphens).', 'error');
      return;
    }
    const currentUser = auth.currentUser;
    const parsedMaxViews = viewLimit === 'none' ? null : Number(viewLimit);
    if (!currentUser || (parsedMaxViews !== null && !editingOwned)) {
      if (currentUser && totalAttachmentCount > 0) {
        showToast('Auto-delete view limits are for text-only clips. Remove attachments or set No view limit.', 'error');
        return;
      }
      if (!text.trim() && !title.trim()) {
        showToast('Add some text before saving (or set No view limit to attach files).', 'error');
        return;
      }
      if (text.length > GUEST_MAX_TEXT_CHARS) {
        showToast('View-limited / guest clips are limited to 100,000 characters.', 'error');
        return;
      }
      if (slugStatus === 'public' || slugStatus === 'private' || slugStatus === 'expired' || slugStatus === 'yours') {
        showToast('That URL slug is already taken. Pick another or click random.', 'error');
        return;
      }
      setSaving(true);
      setProgress({ ratio: 0.4, label: 'Publishing text clip…' });
      try {
        const saved = await saveGuestTextClip({
          slug,
          title,
          text,
          contentMode,
          codeLanguage,
          expiryId: expiryId === 'never' ? '24h' : expiryId,
          maxViews: parsedMaxViews,
        });
        setLoadedClip(saved.clip);
        setLoadedFiles([]);
        setActiveSlug(slug);
        setSlugInput(slug);
        setSlugStatus('public');
        setRouteError(null);
        setRevealInfo(null);
        setEditingOwned(false);
        if (window.location.pathname !== `/${slug}`) {
          window.history.pushState({}, '', `/${slug}`);
        }
        copyText(
          `${window.location.origin}/${slug}`,
          parsedMaxViews
            ? `Published (${parsedMaxViews} ${parsedMaxViews === 1 ? 'view' : 'views'} max)! URL copied.`
            : 'Published! Share URL copied.',
        );
      } catch (err) {
        showToast(err?.message || 'Could not save clip. Please try again.', 'error');
      } finally {
        setSaving(false);
        setProgress(null);
      }
      return;
    }

    if (!text.trim() && !title.trim() && totalAttachmentCount === 0) {
      showToast('Add some text, a file, an image, or a link before saving.', 'error');
      return;
    }
    if (new TextEncoder().encode(text).length > MAX_TEXT_BYTES) {
      showToast('Text exceeds the 380 KB limit.', 'error');
      return;
    }
    if (slugStatus === 'public' || slugStatus === 'private' || slugStatus === 'expired') {
      if (!(loadedClip && loadedClip.slug === slug && isOwnerOfLoaded)) {
        showToast('That URL slug is already taken. Pick another or click random.', 'error');
        return;
      }
    }

    setSaving(true);
    setProgress({ ratio: 0.05, label: 'Preparing clip…' });
    try {
      const isExistingOwned = Boolean(loadedClip && loadedClip.slug === slug && loadedClip.ownerId === currentUser.uid);
      const saved = await saveClipWithFiles({
        user: currentUser,
        slug,
        isExistingOwned,
        existingFiles: isExistingOwned ? loadedFiles : [],
        removedFiles: isExistingOwned ? removedFiles : [],
        title,
        text,
        contentMode,
        codeLanguage,
        isPublic,
        expiryId,
        keptFiles: isExistingOwned ? keptFiles : [],
        newFiles: pendingFiles.map((p) => p.file),
        newLinks: pendingLinks,
        onProgress: setProgress,
      });

      setLoadedClip(saved.clip);
      setLoadedFiles(saved.files);
      setActiveSlug(slug);
      setSlugInput(slug);
      setSlugStatus('yours');
      setEditingOwned(false);
      setPendingFiles([]);
      setPendingLinks([]);
      setRemovedFiles([]);
      setKeptFiles(saved.files);
      if (window.location.pathname !== `/${slug}`) {
        window.history.pushState({}, '', `/${slug}`);
      }
      const shareUrl = `${window.location.origin}/${slug}`;
      copyText(shareUrl, isExistingOwned ? 'Clip updated & URL copied!' : 'Saved! Share URL copied.');
    } catch (err) {
      console.error('Save error:', err);
      showToast('Could not save clip. Please try again.', 'error');
    } finally {
      setSaving(false);
      setProgress(null);
    }
  }

  async function handleDeleteClip(clip) {
    if (!clip) return;
    const confirmed = window.confirm(`Delete "/${clip.slug}" and all attached files?`);
    if (!confirmed) return;
    try {
      await deleteClipCompletely(clip);
      showToast(`Deleted /${clip.slug}`);
      if (activeSlug === clip.slug) {
        openRoute('/');
      }
    } catch {
      showToast('Could not delete clip.', 'error');
    }
  }

  function handleClone() {
    if (!loadedClip) return;
    setEditingOwned(true);
    setLoadedClip(null);
    setLoadedFiles([]);
    setActiveSlug('');
    window.history.pushState({}, '', '/');
    setSlugInput(generateRandomSlug());
    setTitle(loadedClip.title ? `${loadedClip.title} (copy)` : '');
    setText(loadedClip.text || '');
    setContentMode(!auth.currentUser && loadedClip.contentMode === 'links' ? 'text' : loadedClip.contentMode || 'text');
    setCodeLanguage(loadedClip.codeLanguage || 'javascript');
    setKeptFiles([]);
    setRemovedFiles([]);
    setPendingFiles([]);
    setPendingLinks([]);
    setIsPublic(true);
    showToast('Copied text into a new URL — choose a slug and save.');
  }

  function handleEditorKeyDown(e) {
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart, selectionEnd } = e.target;
      const next = `${text.slice(0, selectionStart)}  ${text.slice(selectionEnd)}`;
      setText(next);
      requestAnimationFrame(() => {
        e.target.selectionStart = e.target.selectionEnd = selectionStart + 2;
      });
    } else if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      if (!isViewing && !saving) handleSave();
    }
  }

  function handleJumpSubmit(e) {
    e.preventDefault();
    const s = extractSlugFromInput(jumpInput);
    if (!s) {
      showToast('Enter a clip code or URL to extract.', 'error');
      return;
    }
    setJumpInput('');
    openRoute(s);
  }

  async function handleRevealClip() {
    if (!revealInfo?.slug || revealing) return;
    setRevealing(true);
    try {
      const opened = await accessLimitedClip(revealInfo.slug);
      setLoadedClip(opened.clip);
      setLoadedFiles([]);
      setRouteError(null);
      setRevealInfo(null);
      setSlugStatus('public');
      if (opened.clip.deletedAfterRead) {
        showToast('Final view — this message has been auto-deleted.');
      }
    } catch (err) {
      if (err?.status === 404 || err?.status === 410) {
        setRevealInfo(null);
        setRouteError('deleted');
        setSlugStatus('available');
      } else {
        showToast(err?.message || 'Could not reveal this message.', 'error');
      }
    } finally {
      setRevealing(false);
    }
  }

  const normalizedSlug = normalizeSlug(slugInput);
  const fullShareUrl = `${window.location.origin}/${normalizedSlug || ''}`;
  const rawTextUrl =
    loadedClip && loadedClip.isPublic && !loadedClip.maxViews
      ? `${window.location.origin}/raw/${loadedClip.slug}`
      : null;

  const detectedUrls = useMemo(
    () => extractUrls(isViewing ? loadedClip?.text : text),
    [isViewing, loadedClip?.text, text],
  );

  const charCount = (isViewing ? loadedClip?.text : text)?.length || 0;
  const wordCount = (isViewing ? loadedClip?.text : text)?.trim()
    ? (isViewing ? loadedClip?.text : text).trim().split(/\s+/).length
    : 0;

  const statusMeta = {
    available: { cls: 'status-available', label: 'Available' },
    yours: { cls: 'status-yours', label: 'Yours' },
    public: { cls: 'status-public', label: 'Public URL' },
    private: { cls: 'status-private', label: 'Private' },
    expired: { cls: 'status-expired', label: 'Expired' },
    invalid: { cls: 'status-invalid', label: '3–48 chars (a-z, 0-9, -)' },
    checking: { cls: 'status-checking', label: 'Checking…' },
  }[slugStatus] || { cls: 'status-checking', label: 'Checking…' };

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand" onClick={() => openRoute('/')}>
            <span className="brand-mark">
              <Paperclip size={16} strokeWidth={2.3} />
            </span>
            <span className="brand-name">ClipURL</span>
          </button>

          <form className="jump-form" onSubmit={handleJumpSubmit}>
            <span className="jump-prefix">/</span>
            <input
              type="text"
              className="jump-input"
              placeholder="paste-code-or-url"
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              aria-label="Enter a clip code or URL to extract"
            />
            <button type="submit" className="jump-btn">
              Extract <ArrowRight size={12} />
            </button>
          </form>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open my clips"
            >
              <FolderOpen size={15} />
              <span className="my-clips-label">My clips</span>
              {user && myClips.length > 0 && <span className="count-pill">{myClips.length}</span>}
            </button>

            <button
              type="button"
              className="icon-btn bordered"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {user ? (
              <div className="user-menu-wrap" ref={menuRef}>
                <button
                  type="button"
                  className="avatar-btn"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-label="Account menu"
                >
                  {user.photoURL ? (
                    <img src={user.photoURL} alt="" className="avatar-img" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="avatar-fallback">
                      {(user.displayName || user.email || 'U')[0].toUpperCase()}
                    </span>
                  )}
                  <span className="avatar-name">
                    {(user.displayName || user.email?.split('@')[0] || 'Account').split(' ')[0]}
                  </span>
                </button>
                {menuOpen && (
                  <div className="user-menu">
                    <div className="user-menu-header">
                      <div className="user-menu-name">{user.displayName || 'Account'}</div>
                      <div className="user-menu-email">{user.email}</div>
                    </div>
                    <button
                      type="button"
                      className="menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        openRoute('/');
                      }}
                    >
                      <Plus size={15} /> New clip
                    </button>
                    <button
                      type="button"
                      className="menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        setDrawerOpen(true);
                      }}
                    >
                      <FolderOpen size={15} /> My clips ({myClips.length})
                    </button>
                    <button type="button" className="menu-item danger" onClick={handleSignOut}>
                      <LogOut size={15} /> Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button type="button" className="btn btn-primary" onClick={handleSignIn}>
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="main">
        {authFallbackUrl && (
          <div className="banner info">
            <div className="banner-body">
              <AlertTriangle size={16} />
              <span>If Google Sign-In popup is blocked in an embedded view, open the app directly:</span>
            </div>
            <a
              href={authFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-primary"
              style={{ textDecoration: 'none' }}
            >
              Open in Browser to Sign In <ExternalLink size={13} />
            </a>
          </div>
        )}

        <div className="intro">
          <div>
            <h1>{isViewing ? `/${loadedClip.slug}` : 'Online Clipboard'}</h1>
            <p>
              {isViewing
                ? loadedClip.title || 'Shared clipboard with predefined URL.'
                : 'Claim a custom URL to share text, code, images, files, and links across any device.'}
            </p>
          </div>
          {isViewing && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={() => openRoute('/')}>
                <Plus size={14} /> New clip
              </button>
              {isOwnerOfLoaded ? (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      populateComposerFromClip(loadedClip, loadedFiles);
                      setEditingOwned(true);
                    }}
                  >
                    Edit clip
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => handleDeleteClip(loadedClip)}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-sm btn-primary" onClick={handleClone}>
                  <Copy size={14} /> Copy to new URL
                </button>
              )}
            </div>
          )}
        </div>

        {/* Mobile Extract by Code / URL Bar */}
        <form
          className="mobile-extract-card"
          onSubmit={handleJumpSubmit}
          aria-label="Extract clip by code or URL"
        >
          <label htmlFor="mobile-extract-input" className="mobile-extract-label">
            Extract clip by code or URL
          </label>
          <div className="mobile-extract-row">
            <div className="mobile-extract-input-wrap">
              <span className="jump-prefix">/</span>
              <input
                id="mobile-extract-input"
                type="text"
                inputMode="text"
                autoCapitalize="none"
                autoCorrect="off"
                className="mobile-extract-input"
                placeholder="Enter code (e.g. team-notes) or URL"
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ height: 42, padding: '0 14px' }}>
              Extract <ArrowRight size={14} />
            </button>
          </div>
        </form>

        {/* Predefined URL Bar */}
        <section className="url-card" aria-label="Predefined clip URL">
          <div className="url-input-group">
            <span className="url-origin">{window.location.host}/</span>
            <input
              type="text"
              className="url-slug-input"
              value={slugInput}
              readOnly={isViewing}
              onChange={(e) => setSlugInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              onBlur={() => setSlugInput((v) => normalizeSlug(v) || v)}
              placeholder="my-custom-url"
              aria-label="Custom URL slug"
            />
            <span className={`status-badge ${statusMeta.cls}`}>
              <span className="dot" /> {statusMeta.label}
            </span>
          </div>
          <div className="url-actions">
            {!isViewing &&
              isValidSlug(normalizedSlug) &&
              (slugStatus === 'public' || slugStatus === 'yours' || slugStatus === 'private' || slugStatus === 'expired') && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ height: 36 }}
                  onClick={() => openRoute(normalizedSlug)}
                >
                  Extract <ArrowRight size={13} />
                </button>
              )}
            {!isViewing && !editingOwned && (
              <button
                type="button"
                className="icon-btn bordered"
                onClick={() => setSlugInput(generateRandomSlug())}
                title="Generate random URL"
                aria-label="Generate random URL"
              >
                <Dices size={16} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              style={{ height: 36 }}
              onClick={() => copyText(fullShareUrl, 'Share URL copied')}
              disabled={!isValidSlug(normalizedSlug)}
            >
              <Copy size={14} /> Copy URL
            </button>
            <button
              type="button"
              className="icon-btn bordered"
              onClick={() => setQrOpen(true)}
              disabled={!isValidSlug(normalizedSlug)}
              title="Show QR code"
              aria-label="Show QR code"
            >
              <QrCode size={16} />
            </button>
            {rawTextUrl && (
              <a
                href={rawTextUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="icon-btn bordered"
                style={{ textDecoration: 'none' }}
                title="Open raw text URL"
                aria-label="Open raw text URL"
              >
                <ExternalLink size={15} />
              </a>
            )}
          </div>
        </section>

        {/* Loading / Private / Expired states */}
        {loadingRoute ? (
          <div className="state-card">
            <Loader2 size={28} className="spin" style={{ color: 'var(--accent)' }} />
            <p style={{ marginTop: 12, marginBottom: 0 }}>Opening /{activeSlug}…</p>
          </div>
        ) : routeError === 'private' ? (
          <div className="state-card">
            <div className="state-icon">
              <Lock size={22} />
            </div>
            <h2>This clipboard is private</h2>
            <p>
              /{activeSlug} exists, but only its owner can view it. Sign in with the owning account or pick another URL.
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              {!user && (
                <button type="button" className="btn btn-primary" onClick={handleSignIn}>
                  Sign in with Google
                </button>
              )}
              <button type="button" className="btn" onClick={() => openRoute('/')}>
                Create a new clip
              </button>
            </div>
          </div>
        ) : routeError === 'expired' ? (
          <div className="state-card">
            <div className="state-icon">
              <Clock size={22} />
            </div>
            <h2>This clipboard has expired</h2>
            <p>The link /{activeSlug} passed its expiration window and is no longer available.</p>
            <button type="button" className="btn btn-primary" onClick={() => openRoute('/')}>
              Create a fresh clip
            </button>
          </div>
        ) : routeError === 'deleted' ? (
          <div className="state-card">
            <div className="state-icon">
              <Flame size={22} style={{ color: 'var(--danger)' }} />
            </div>
            <h2>This message was auto-deleted</h2>
            <p>
              /{activeSlug} reached its view limit and has been permanently removed from the server.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => openRoute('/')}>
              Create a new clip
            </button>
          </div>
        ) : routeError === 'reveal' && revealInfo ? (
          <div className="state-card">
            <div className="state-icon" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}>
              <Flame size={22} />
            </div>
            <div style={{ marginBottom: 10 }}>
              <span className="status-badge status-private">
                <Flame size={11} />{' '}
                {revealInfo.viewsRemaining === 1
                  ? 'Final view remaining'
                  : `${revealInfo.viewsRemaining} of ${revealInfo.maxViews} views left`}
              </span>
            </div>
            <h2>View-limited message</h2>
            <p>
              This message at <strong>/{revealInfo.slug}</strong> allows up to{' '}
              <strong>
                {revealInfo.maxViews} {revealInfo.maxViews === 1 ? 'view' : 'views'}
              </strong>{' '}
              and will automatically delete itself after the final view.
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleRevealClip}
                disabled={revealing}
              >
                {revealing ? (
                  <>
                    <Loader2 size={15} className="spin" /> Revealing…
                  </>
                ) : (
                  <>
                    <Eye size={15} /> Reveal &amp; view message
                  </>
                )}
              </button>
              <button type="button" className="btn" onClick={() => openRoute('/')} disabled={revealing}>
                Cancel
              </button>
            </div>
          </div>
        ) : isViewing ? (
          /* VIEWER MODE */
          <section className="card">
            {loadedClip.maxViews && (
              <div
                className={`guest-strip ${loadedClip.deletedAfterRead ? 'view-limit-burned' : 'view-limit-strip'}`}
              >
                <span className="guest-strip-text">
                  <Flame size={14} />{' '}
                  {loadedClip.isJustCreated
                    ? `Published — 0 of ${loadedClip.maxViews} ${loadedClip.maxViews === 1 ? 'view' : 'views'} used. Auto-deletes after the final view.`
                    : loadedClip.deletedAfterRead
                      ? 'Final view — this clip has been auto-deleted from the server. Copy it before leaving this page.'
                      : `${loadedClip.viewsRemaining} of ${loadedClip.maxViews} views remaining before auto-delete.`}
                </span>
              </div>
            )}
            <div className="card-header">
              <div>
                <div className="viewer-meta" style={{ marginTop: 0 }}>
                  <span className={`status-badge ${loadedClip.isPublic ? 'status-public' : 'status-private'}`}>
                    {loadedClip.isPublic ? (
                      <>
                        <Globe size={11} /> Public link
                      </>
                    ) : (
                      <>
                        <Lock size={11} /> Private
                      </>
                    )}
                  </span>
                  {loadedClip.maxViews && (
                    <span className={`status-badge ${loadedClip.deletedAfterRead ? 'status-invalid' : 'status-private'}`}>
                      <Flame size={11} />{' '}
                      {loadedClip.deletedAfterRead
                        ? 'Auto-deleted'
                        : `${loadedClip.viewsRemaining}/${loadedClip.maxViews} left`}
                    </span>
                  )}
                  <span className="viewer-meta-item">
                    <Clock size={12} /> Updated {formatRelativeTime(loadedClip.updatedAt)}
                  </span>
                  {loadedClip.expiresAt && (
                    <span className="viewer-meta-item">
                      Expires {formatRelativeTime(loadedClip.expiresAt)}
                    </span>
                  )}
                  {loadedClip.ownerName && (
                    <span className="viewer-meta-item">
                      {loadedClip.ownerId === 'guest' ? 'Guest clip (text only)' : `by ${loadedClip.ownerName}`}
                    </span>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {loadedClip.text && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => copyText(loadedClip.text, 'Text copied to clipboard')}
                  >
                    <Copy size={13} /> Copy text
                  </button>
                )}
                {rawTextUrl && loadedClip.text && (
                  <a
                    href={rawTextUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    Raw
                  </a>
                )}
              </div>
            </div>

            {loadedClip.text &&
              (loadedClip.contentMode === 'markdown' ? (
                <MarkdownView content={loadedClip.text} onCopyText={copyText} />
              ) : (
                <pre className={`viewer-text ${loadedClip.contentMode === 'code' ? 'mono' : ''}`}>
                  {loadedClip.text}
                </pre>
              ))}

            {detectedUrls.length > 0 && (
              <div className="detected-links">
                {detectedUrls.map((u) => (
                  <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="detected-link-chip">
                    <Link2 size={12} /> {getHostname(u)}
                  </a>
                ))}
              </div>
            )}

            {loadedFiles.length > 0 && (
              <div className="attachments-section">
                <div className="attachments-head">
                  <span className="section-label">
                    <Paperclip size={13} /> Attachments ({loadedFiles.length})
                  </span>
                </div>
                <div className="attachments-grid">
                  {loadedFiles.map((fileMeta) => (
                    <AttachmentCard
                      key={fileMeta.id}
                      item={fileMeta}
                      clipSlug={loadedClip.slug}
                      clipIsPublic={loadedClip.isPublic}
                      onPreviewImage={setLightboxImage}
                      onCopy={copyText}
                      onCopyImage={copyImageToClipboard}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>
        ) : (
          /* COMPOSER MODE */
          <section
            className={`card ${dragging ? 'dragging' : ''}`}
            onDragEnter={(e) => {
              e.preventDefault();
              dragCounter.current += 1;
              setDragging(true);
            }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={() => {
              dragCounter.current -= 1;
              if (dragCounter.current <= 0) {
                dragCounter.current = 0;
                setDragging(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              dragCounter.current = 0;
              setDragging(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            {dragging && (
              <div className="drop-overlay">
                {user ? (
                  <>
                    <Upload size={32} />
                    <span>Drop images or files to attach (up to 4 MB each)</span>
                  </>
                ) : (
                  <>
                    <Lock size={32} />
                    <span>Sign in to attach images or files (text works without login)</span>
                  </>
                )}
              </div>
            )}

            {!user && (
              <div className="guest-strip">
                <span className="guest-strip-text">
                  <Globe size={14} /> Guest mode: Share text, code &amp; Markdown with no login. Sign in to attach images, files, links or private clips.
                </span>
                <button type="button" className="btn btn-sm" onClick={handleSignIn}>
                  Sign in with Google
                </button>
              </div>
            )}

            <div className="card-header">
              <input
                type="text"
                className="title-input"
                placeholder="Optional title (e.g. Sprint handoff, Wi-Fi notes, Screenshots)"
                value={title}
                maxLength={140}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Clip title"
              />
              <div className="mode-tabs" role="tablist" aria-label="Content mode">
                {[
                  { id: 'text', label: 'Text', Icon: FileText, locked: false },
                  { id: 'code', label: 'Code', Icon: Code2, locked: false },
                  { id: 'markdown', label: 'Markdown', Icon: Eye, locked: false },
                  { id: 'links', label: 'Links', Icon: Link2, locked: !user },
                ].map(({ id, label, Icon, locked }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={contentMode === id}
                    className={`mode-tab ${contentMode === id ? 'active' : ''} ${locked ? 'btn-locked' : ''}`}
                    onClick={() => {
                      if (locked) {
                        showToast('Sign in with Google to save link cards (paste URLs in text without login).', 'error');
                        return;
                      }
                      setContentMode(id);
                      if (id === 'links') setShowLinkAdder(true);
                      if (id !== 'markdown') setMdPreview(false);
                    }}
                  >
                    <Icon size={13} /> {label}
                    {locked && <Lock size={11} />}
                  </button>
                ))}
              </div>
            </div>

            <div className="sub-toolbar">
              <div className="sub-toolbar-left">
                {contentMode === 'code' && (
                  <select
                    className="select-sm"
                    value={codeLanguage}
                    onChange={(e) => setCodeLanguage(e.target.value)}
                    aria-label="Code language"
                  >
                    {CODE_LANGUAGES.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                )}
                {contentMode === 'markdown' && (
                  <button
                    type="button"
                    className={`btn btn-sm ${mdPreview ? 'btn-primary' : ''}`}
                    style={{ height: 28 }}
                    onClick={() => setMdPreview((p) => !p)}
                  >
                    <Eye size={13} /> {mdPreview ? 'Editing' : 'Preview'}
                  </button>
                )}
                <span>
                  {user
                    ? 'Tip: Paste an image with Ctrl+V or drop files anywhere here'
                    : 'Tip: No sign-in needed for text clips (up to 100,000 chars)'}
                </span>
              </div>
              <div className="sub-toolbar-right">
                <span>
                  {wordCount} {wordCount === 1 ? 'word' : 'words'} · {charCount.toLocaleString()}
                  {!user ? ` / ${GUEST_MAX_TEXT_CHARS.toLocaleString()}` : ''} chars
                </span>
                {text && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ height: 24, padding: '0 6px', fontSize: 11.5 }}
                    onClick={() => copyText(text, 'Copied text')}
                  >
                    <Copy size={12} /> Copy
                  </button>
                )}
              </div>
            </div>

            <div className="editor-area">
              {contentMode === 'markdown' && mdPreview ? (
                <MarkdownView content={text} onCopyText={copyText} />
              ) : (
                <textarea
                  className={`editor-textarea ${contentMode === 'code' ? 'mono' : ''}`}
                  placeholder={
                    contentMode === 'code'
                      ? 'Paste code, JSON, configs, or terminal commands…'
                      : contentMode === 'markdown'
                        ? '# Heading\n\nWrite notes with **bold**, `inline code`, lists, or fenced code blocks…'
                        : contentMode === 'links'
                          ? 'Add optional notes about your links, or use "Add link" below…'
                          : user
                            ? 'Type or paste text, notes, links, or Ctrl+V an image directly from your clipboard…'
                            : 'Type or paste text, notes, or links — publish right away with no sign-in required…'
                  }
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={handleEditorKeyDown}
                  aria-label="Clipboard text content"
                />
              )}
            </div>

            {detectedUrls.length > 0 && contentMode !== 'links' && (
              <div className="detected-links">
                {detectedUrls.map((u) => (
                  <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="detected-link-chip">
                    <Link2 size={12} /> {getHostname(u)}
                  </a>
                ))}
              </div>
            )}

            {/* Attachments & Links Tray */}
            <div className="attachments-section">
              <div className="attachments-head">
                <span className="section-label">
                  {user ? (
                    <>
                      <Paperclip size={13} /> Files, images &amp; links ({totalAttachmentCount}/{MAX_ATTACHMENTS})
                    </>
                  ) : (
                    <>
                      <Lock size={13} /> Files, images &amp; link cards (sign-in required)
                    </>
                  )}
                </span>
                {user && (
                  <div className="attach-controls">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      hidden
                      onChange={(e) => {
                        addFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setShowLinkAdder((s) => !s)}
                    >
                      <Link2 size={13} /> Add link
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={13} /> Upload file / image
                    </button>
                  </div>
                )}
              </div>

              {!user ? (
                <div className="dropzone-locked">
                  <div className="dropzone-locked-info">
                    <span className="dropzone-locked-icon">
                      <Lock size={16} />
                    </span>
                    <div>
                      <strong style={{ color: 'var(--ink)' }}>Text-only without login</strong>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        Sign in with Google to upload images, PDFs, ZIPs, audio/video (up to 4 MB each) and save link cards.
                      </div>
                    </div>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={handleSignIn}>
                    Sign in to unlock
                  </button>
                </div>
              ) : (
                <>
                  {showLinkAdder && (
                    <form className="link-adder" onSubmit={handleAddLink}>
                      <input
                        type="text"
                        className="text-input"
                        style={{ flex: 2, minWidth: 200 }}
                        placeholder="https://example.com/resource"
                        value={newLinkUrl}
                        onChange={(e) => setNewLinkUrl(e.target.value)}
                        autoFocus
                      />
                      <input
                        type="text"
                        className="text-input"
                        style={{ flex: 1, minWidth: 130 }}
                        placeholder="Label (optional)"
                        value={newLinkLabel}
                        onChange={(e) => setNewLinkLabel(e.target.value)}
                      />
                      <button type="submit" className="btn btn-primary">
                        Add
                      </button>
                    </form>
                  )}

                  {totalAttachmentCount === 0 ? (
                    <div
                      className="dropzone-hint"
                      role="button"
                      tabIndex={0}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                      }}
                    >
                      <strong>Click to upload</strong>, drag and drop files, or press <strong>Ctrl+V</strong> to paste an image — up to 4 MB per file (images, PDFs, ZIPs, docs, audio, video).
                    </div>
                  ) : (
                    <div className="attachments-grid">
                      {keptFiles.map((f) => (
                        <AttachmentCard
                          key={f.id}
                          item={f}
                          clipSlug={loadedClip?.slug}
                          clipIsPublic={loadedClip?.isPublic}
                          canRemove
                          onRemove={() => {
                            setKeptFiles((prev) => prev.filter((x) => x.id !== f.id));
                            setRemovedFiles((prev) => [...prev, f]);
                          }}
                          onPreviewImage={setLightboxImage}
                          onCopy={copyText}
                          onCopyImage={copyImageToClipboard}
                        />
                      ))}
                      {pendingFiles.map((f) => (
                        <AttachmentCard
                          key={f.key}
                          item={f}
                          isPending
                          canRemove
                          onRemove={() => setPendingFiles((prev) => prev.filter((x) => x.key !== f.key))}
                          onPreviewImage={setLightboxImage}
                          onCopy={copyText}
                          onCopyImage={copyImageToClipboard}
                        />
                      ))}
                      {pendingLinks.map((l) => (
                        <AttachmentCard
                          key={l.key}
                          item={{ ...l, externalUrl: l.url }}
                          isPending
                          canRemove
                          onRemove={() => setPendingLinks((prev) => prev.filter((x) => x.key !== l.key))}
                          onCopy={copyText}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {progress && (
              <div className="progress-strip">
                <div className="progress-label">
                  <span>{progress.label}</span>
                  <span>{Math.round(progress.ratio * 100)}%</span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
                </div>
              </div>
            )}

            <div className="card-footer">
              <div className="footer-options">
                <div className="seg-toggle" role="group" aria-label="Visibility">
                  <button
                    type="button"
                    className={`seg-btn ${isPublic || !user ? 'active' : ''}`}
                    onClick={() => setIsPublic(true)}
                  >
                    <Globe size={13} /> Public link
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${user && !isPublic ? 'active' : ''} ${!user ? 'btn-locked' : ''}`}
                    onClick={() => {
                      if (!user) {
                        showToast('Sign in with Google to save private clips.', 'error');
                        return;
                      }
                      setIsPublic(false);
                    }}
                  >
                    <Lock size={13} /> Private
                  </button>
                </div>

                <div className="select-field">
                  <label htmlFor="expiry-select" className="select-field-label">
                    <Clock size={11} /> Expires after
                  </label>
                  <select
                    id="expiry-select"
                    className="select-sm"
                    value={(!user || viewLimit !== 'none') && expiryId === 'never' ? '24h' : expiryId}
                    onChange={(e) => {
                      if (!user && e.target.value === 'never') {
                        showToast('Sign in with Google for non-expiring clips.', 'error');
                        return;
                      }
                      if (viewLimit !== 'none' && e.target.value === 'never') {
                        showToast('View-limited clips require an expiration window (max 30 days).', 'error');
                        return;
                      }
                      setExpiryId(e.target.value);
                    }}
                    aria-label="Expiration time"
                  >
                    {EXPIRY_OPTIONS.map((opt) => (
                      <option
                        key={opt.id}
                        value={opt.id}
                        disabled={(!user || viewLimit !== 'none') && opt.id === 'never'}
                      >
                        {opt.label}{!user && opt.id === 'never' ? ' (sign in)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {!editingOwned && (
                  <div className="select-field">
                    <label htmlFor="view-limit-select" className="select-field-label">
                      <Flame size={11} /> View limit (auto-delete)
                    </label>
                    <select
                      id="view-limit-select"
                      className="select-sm"
                      value={viewLimit}
                      onChange={(e) => {
                        const val = e.target.value;
                        setViewLimit(val);
                        if (val !== 'none') setIsPublic(true);
                      }}
                      aria-label="Access view limit"
                    >
                      {VIEW_LIMIT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="footer-submit">
                {editingOwned && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setEditingOwned(false);
                      setPendingFiles([]);
                      setPendingLinks([]);
                      setRemovedFiles([]);
                      setKeptFiles(loadedFiles);
                    }}
                    disabled={saving}
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSave}
                  disabled={saving}
                >
                  {saving ? (
                    <>
                      <Loader2 size={15} className="spin" /> Saving…
                    </>
                  ) : (
                    <>
                      <Save size={15} /> {editingOwned ? 'Update clip' : 'Save & share'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Concise onboarding strip on home composer */}
        {!isViewing && !loadingRoute && !routeError && (
          <section className="how-row" aria-label="How ClipURL works">
            <div className="how-step">
              <div className="how-step-num">01</div>
              <div className="how-step-title">Pick your URL</div>
              <div className="how-step-desc">
                Type a memorable slug like <code>/team-notes</code> or roll a random one.
              </div>
            </div>
            <div className="how-step">
              <div className="how-step-num">02</div>
              <div className="how-step-title">Share text instantly</div>
              <div className="how-step-desc">
                Post text, code, or Markdown with no login. Sign in to add images, files (4 MB), and private clips.
              </div>
            </div>
            <div className="how-step">
              <div className="how-step-num">03</div>
              <div className="how-step-title">Open on any device</div>
              <div className="how-step-desc">
                Visit the link, scan the QR code, or pull raw content directly from <code>/raw/slug</code>.
              </div>
            </div>
          </section>
        )}
      </main>

      {drawerOpen && (
        <MyClipsDrawer
          clips={myClips}
          user={user}
          onClose={() => setDrawerOpen(false)}
          onOpenClip={(slug) => openRoute(slug)}
          onCopyUrl={(url) => copyText(url, 'Share URL copied')}
          onDeleteClip={handleDeleteClip}
          onSignIn={handleSignIn}
        />
      )}

      {qrOpen && (
        <QrModal
          url={fullShareUrl}
          slug={normalizedSlug}
          onClose={() => setQrOpen(false)}
          onCopy={(url) => copyText(url, 'Share URL copied')}
        />
      )}

      {lightboxImage && (
        <Lightbox
          image={lightboxImage}
          onClose={() => setLightboxImage(null)}
          onCopyImage={copyImageToClipboard}
        />
      )}

      {toast && (
        <div className="toast-wrap" role="status" aria-live="polite">
          <div className={`toast ${toast.type === 'error' ? 'error' : ''}`}>
            {toast.type === 'error' ? <AlertTriangle size={15} /> : <Check size={15} />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
