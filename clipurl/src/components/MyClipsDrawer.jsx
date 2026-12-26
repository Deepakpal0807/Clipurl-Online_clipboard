import { useMemo, useState } from 'react';
import {
  X,
  Search,
  Copy,
  Trash2,
  Globe,
  Lock,
  Paperclip,
  Clock,
  Inbox,
} from 'lucide-react';
import { formatRelativeTime, isClipExpired } from '../utils/clips';

export default function MyClipsDrawer({
  clips,
  user,
  onClose,
  onOpenClip,
  onCopyUrl,
  onDeleteClip,
  onSignIn,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return clips.filter((c) => {
      if (filter === 'public' && !c.isPublic) return false;
      if (filter === 'private' && c.isPublic) return false;
      if (filter === 'files' && !(c.attachmentCount > 0)) return false;
      if (!q) return true;
      return (
        String(c.slug || '').toLowerCase().includes(q) ||
        String(c.title || '').toLowerCase().includes(q) ||
        String(c.text || '').toLowerCase().includes(q)
      );
    });
  }, [clips, query, filter]);

  return (
    <div className="backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="My saved clips">
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h2>My clips</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close drawer">
            <X size={18} />
          </button>
        </div>

        {!user ? (
          <div className="empty-state" style={{ marginTop: 40 }}>
            <Inbox size={32} style={{ color: 'var(--ink-muted)' }} />
            <h3>Sign in to see your clips</h3>
            <p style={{ fontSize: 13 }}>Keep track of all your predefined URLs, files, and notes in one place.</p>
            <button type="button" className="btn btn-primary" style={{ marginTop: 10 }} onClick={onSignIn}>
              Sign in with Google
            </button>
          </div>
        ) : (
          <>
            <div className="drawer-controls">
              <div style={{ position: 'relative' }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--ink-muted)',
                  }}
                />
                <input
                  type="text"
                  className="text-input"
                  style={{ width: '100%', paddingLeft: 32 }}
                  placeholder="Search URL, title, or text…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="filter-row">
                {[
                  { id: 'all', label: `All (${clips.length})` },
                  { id: 'public', label: 'Public' },
                  { id: 'private', label: 'Private' },
                  { id: 'files', label: 'With files' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`filter-chip ${filter === tab.id ? 'active' : ''}`}
                    onClick={() => setFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="drawer-list">
              {filtered.length === 0 ? (
                <div className="empty-state">
                  <Inbox size={28} style={{ color: 'var(--ink-muted)' }} />
                  <h3>No matching clips</h3>
                  <p style={{ fontSize: 13 }}>
                    {clips.length === 0
                      ? 'Save your first predefined URL to see it here.'
                      : 'Try clearing your search or filter.'}
                  </p>
                </div>
              ) : (
                filtered.map((clip) => {
                  const expired = isClipExpired(clip.expiresAt);
                  return (
                    <div key={clip.slug} className="clip-row">
                      <div className="clip-row-top">
                        <button
                          type="button"
                          className="clip-row-slug"
                          onClick={() => {
                            onOpenClip(clip.slug);
                            onClose();
                          }}
                        >
                          /{clip.slug}
                        </button>
                        <span
                          className={`status-badge ${
                            expired ? 'status-expired' : clip.isPublic ? 'status-public' : 'status-private'
                          }`}
                          style={{ padding: '2px 7px', fontSize: 10.5 }}
                        >
                          {expired ? (
                            'Expired'
                          ) : clip.isPublic ? (
                            <>
                              <Globe size={10} /> Public
                            </>
                          ) : (
                            <>
                              <Lock size={10} /> Private
                            </>
                          )}
                        </span>
                      </div>
                      {clip.title && <div className="clip-row-title">{clip.title}</div>}
                      {clip.text && <div className="clip-row-preview">{clip.text}</div>}
                      <div className="clip-row-bottom">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <Clock size={11} /> {formatRelativeTime(clip.updatedAt)}
                          </span>
                          {clip.attachmentCount > 0 && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <Paperclip size={11} /> {clip.attachmentCount}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 2 }}>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28 }}
                            onClick={() => onCopyUrl(`${window.location.origin}/${clip.slug}`)}
                            title="Copy share URL"
                            aria-label="Copy share URL"
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28, color: 'var(--danger)' }}
                            onClick={() => onDeleteClip(clip)}
                            title="Delete clip"
                            aria-label="Delete clip"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
