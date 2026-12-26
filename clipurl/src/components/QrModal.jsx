import { useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { X, Copy, Download } from 'lucide-react';

export default function QrModal({ url, slug, onClose, onCopy }) {
  const canvasRef = useRef(null);

  function handleDownloadPng() {
    const canvas = canvasRef.current?.querySelector('canvas');
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `clipurl-${slug || 'qr'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="QR Code">
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Share via QR code</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close QR modal">
            <X size={18} />
          </button>
        </div>
        <div className="qr-frame" ref={canvasRef}>
          <QRCodeCanvas value={url} size={204} level="M" includeMargin />
        </div>
        <div className="qr-url">{url}</div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => onCopy(url)}>
            <Copy size={15} /> Copy URL
          </button>
          <button type="button" className="btn btn-primary" onClick={handleDownloadPng}>
            <Download size={15} /> Download PNG
          </button>
        </div>
      </div>
    </div>
  );
}
