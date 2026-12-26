import { useEffect } from 'react';
import { X, Download, Copy } from 'lucide-react';

export default function Lightbox({ image, onClose, onCopyImage }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!image) return null;

  return (
    <div className="lightbox-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Image preview">
      <div className="lightbox-top" onClick={(e) => e.stopPropagation()}>
        <span className="lightbox-name">{image.name}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          {onCopyImage && (
            <button type="button" className="btn btn-sm" onClick={() => onCopyImage(image)}>
              <Copy size={14} /> Copy image
            </button>
          )}
          <a
            className="btn btn-sm btn-primary"
            href={image.url}
            download={image.name}
            style={{ textDecoration: 'none' }}
          >
            <Download size={14} /> Download
          </a>
          <button
            type="button"
            className="icon-btn"
            style={{ color: '#f4f4f1' }}
            onClick={onClose}
            aria-label="Close preview"
          >
            <X size={20} />
          </button>
        </div>
      </div>
      <div className="lightbox-stage" onClick={(e) => e.stopPropagation()}>
        <img src={image.url} alt={image.name} />
      </div>
    </div>
  );
}
