import { Copy } from 'lucide-react';
import { safeHttpUrl } from '../utils/clips';

function renderInline(line, keyPrefix) {
  const parts = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s<>()]+)/g;
  let last = 0;
  let match;
  let i = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > last) {
      parts.push(line.slice(last, match.index));
    }
    const tok = match[0];
    const key = `${keyPrefix}-${i++}`;
    if (tok.startsWith('`') && tok.endsWith('`')) {
      parts.push(<code key={key}>{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      parts.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      parts.push(<em key={key}>{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      const href = m ? safeHttpUrl(m[2]) : null;
      if (m && href) {
        parts.push(
          <a key={key} href={href} target="_blank" rel="noopener noreferrer">
            {m[1]}
          </a>,
        );
      } else {
        parts.push(tok);
      }
    } else {
      const href = safeHttpUrl(tok);
      if (href) {
        parts.push(
          <a key={key} href={href} target="_blank" rel="noopener noreferrer">
            {tok}
          </a>,
        );
      } else {
        parts.push(tok);
      }
    }
    last = match.index + tok.length;
  }

  if (last < line.length) {
    parts.push(line.slice(last));
  }
  return parts;
}

export default function MarkdownView({ content, onCopyText }) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim() || 'code';
      const buf = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i += 1;
      }
      const codeText = buf.join('\n');
      blocks.push(
        <div key={`code-${i}`} className="md-code-block">
          <div className="md-code-header">
            <span>{lang}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ height: 22, padding: '0 6px', fontSize: 11 }}
              onClick={() => onCopyText?.(codeText, 'Copied code block')}
            >
              <Copy size={12} /> Copy
            </button>
          </div>
          <pre>
            <code>{codeText}</code>
          </pre>
        </div>,
      );
      i += 1;
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (/^###\s+/.test(line)) {
      blocks.push(<h3 key={`h3-${i}`}>{renderInline(line.replace(/^###\s+/, ''), `h3-${i}`)}</h3>);
      i += 1;
      continue;
    }
    if (/^##\s+/.test(line)) {
      blocks.push(<h2 key={`h2-${i}`}>{renderInline(line.replace(/^##\s+/, ''), `h2-${i}`)}</h2>);
      i += 1;
      continue;
    }
    if (/^#\s+/.test(line)) {
      blocks.push(<h1 key={`h1-${i}`}>{renderInline(line.replace(/^#\s+/, ''), `h1-${i}`)}</h1>);
      i += 1;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote key={`bq-${i}`}>
          {renderInline(quote.join(' '), `bq-${i}`)}
        </blockquote>,
      );
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`}>
          {items.map((it, idx) => (
            <li key={idx}>{renderInline(it, `ul-${i}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^[-*]\s+/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${i}`}>
        {para.map((pLine, idx) => (
          <span key={idx}>
            {idx > 0 && <br />}
            {renderInline(pLine, `p-${i}-${idx}`)}
          </span>
        ))}
      </p>,
    );
  }

  return (
    <div className="md-view">
      {blocks.length ? blocks : <p style={{ color: 'var(--ink-muted)' }}>Nothing to preview yet.</p>}
    </div>
  );
}
