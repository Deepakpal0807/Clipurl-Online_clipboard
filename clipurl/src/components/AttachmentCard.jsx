import { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  Trash2,
  Play,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';
import {
  formatBytes,
  getFileExtension,
  getHostname,
  loadFileBlob,
  safeHttpUrl,
} from '../utils/clips';

export default function AttachmentCard({
  item,
  clipSlug,
  clipIsPublic,
  isPending = false,
  canRemove = false,
  onRemove,
  onPreviewImage,
  onCopy,
  onCopyImage,
}) {
  const [previewUrl, setPreviewUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const isLink = item.category === 'link';
  const isImage = item.category === 'image';
  const isAudio = item.category === 'audio';
  const isVideo = item.category === 'video';

  useEffect(() => {
    let active = true;
    let createdUrl = null;

    if (isPending && item.file && (isImage || isAudio || isVideo)) {
      createdUrl = URL.createObjectURL(item.file);
      setPreviewUrl(createdUrl);
      return () => {
        URL.revokeObjectURL(createdUrl);
      };
    }

    if (!isPending && isImage) {
      setLoading(true);
      setError(null);
      loadFileBlob(item)
        .then((blob) => {
          if (!active) return;
          createdUrl = URL.createObjectURL(blob);
          setPreviewUrl(createdUrl);
        })
        .catch(() => {
          if (!active) return;
          setError('Preview unavailable');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [isPending, isImage, isAudio, isVideo, item]);

  async function handleDownload() {
    if (isPending && item.file) {
      const url = URL.createObjectURL(item.file);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    try {
      setLoading(true);
      const blob = await loadFileBlob(item);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      setError('Download failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleLoadMedia() {
    if (previewUrl) return;
    try {
      setLoading(true);
      setError(null);
      const blob = await loadFileBlob(item);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch {
      setError('Could not load media');
    } finally {
      setLoading(false);
    }
  }

  const rawUrl = !isPending && clipIsPublic && clipSlug ? `${window.location.origin}/raw/${clipSlug}/${item.id}` : null;
  const href = isLink ? safeHttpUrl(item.externalUrl) : null;

  return (
    <div className="att-card">
      {isImage && (
        <button
          type="button"
          className="att-thumb-btn"
          onClick={() => previewUrl && onPreviewImage?.({ url: previewUrl, name: item.name, mimeType: item.mimeType })}
          title="Click to inspect full image"
        >
          {previewUrl ? (
            <img src={previewUrl} alt={item.name} className="att-thumb" />
          ) : loading ? (
            <Loader2 size={20} className="spin" style={{ color: 'var(--ink-muted)' }} />
          ) : (
            <ImageIcon size={24} style={{ color: 'var(--ink-muted)' }} />
          )}
        </button>
      )}

      <div className="att-file-header">
        <div className={`att-ext-badge ${isLink ? 'link' : ''}`}>
          {isLink ? <Link2 size={17} /> : isImage ? 'IMG' : getFileExtension(item.name)}
        </div>
        <div className="att-info">
          <div className="att-name" title={item.name}>
            {item.name}
          </div>
          <div className="att-sub">
            {isLink
              ? getHostname(item.externalUrl)
              : `${formatBytes(item.sizeBytes)}${isPending ? ' · Pending save' : ''}`}
          </div>
        </div>
      </div>

      {(isAudio || isVideo) && previewUrl && (
        <div className="att-media-box">
          {isAudio ? <audio controls src={previewUrl} /> : <video controls src={previewUrl} />}
        </div>
      )}

      {error && (
        <div style={{ padding: '0 12px 8px', fontSize: 11.5, color: 'var(--danger)' }}>{error}</div>
      )}

      <div className="att-actions">
        <div className="att-action-group">
          {isLink && href && (
            <>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-ghost btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={13} /> Open
              </a>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onCopy?.(href, 'Link copied')}
              >
                <Copy size={13} /> Copy
              </button>
            </>
          )}

          {!isLink && (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleDownload}
                disabled={loading}
              >
                {loading ? <Loader2 size={13} className="spin" /> : <Download size={13} />} Download
              </button>
              {isImage && previewUrl && onCopyImage && (
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 28, height: 28 }}
                  onClick={() => onCopyImage({ url: previewUrl, name: item.name, mimeType: item.mimeType })}
                  title="Copy image to clipboard"
                  aria-label="Copy image"
                >
                  <Copy size={13} />
                </button>
              )}
              {(isAudio || isVideo) && !previewUrl && !isPending && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleLoadMedia}
                  disabled={loading}
                >
                  <Play size={13} /> Play
                </button>
              )}
              {rawUrl && (
                <a
                  href={rawUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="icon-btn"
                  style={{ width: 28, height: 28, textDecoration: 'none' }}
                  title="Open direct file URL"
                  aria-label="Open direct file URL"
                >
                  <ExternalLink size={13} />
                </a>
              )}
            </>
          )}
        </div>

        {canRemove && (
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28, color: 'var(--danger)' }}
            onClick={onRemove}
            title="Remove item"
            aria-label="Remove item"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
