import { useEffect, useState } from 'react';
import { BookMarked, X } from 'lucide-react';

export interface RenderedConvention {
  tag: string;
  number: string;
  title: string;
  html: string;
  tagUrl: string;
}

interface Props {
  conventions: RenderedConvention[];
}

export default function ConventionsDrawer({ conventions }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('sg:open-conventions', onOpen);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('sg:open-conventions', onOpen);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!open) return null;

  return (
    <div
      className="sg-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Global Sign Conventions"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="sg-drawer-panel">
        <div className="sg-drawer-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <BookMarked size={18} style={{ color: 'var(--amber)' }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                Global Sign &amp; Notation Registry
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                Aligned with McDuff–Salamon &amp; FormalCommons/symplectic-geometry
              </div>
            </div>
          </div>
          <button
            className="sg-btn sg-btn-sm"
            onClick={() => setOpen(false)}
            aria-label="Close conventions drawer"
          >
            <X size={15} /> Close
          </button>
        </div>

        <div className="sg-drawer-content">
          {conventions.map((c) => (
            <article
              key={c.tag}
              className="sg-statement"
              data-env="convention"
              style={{ marginTop: 0 }}
            >
              <div className="sg-statement-head">
                <div className="sg-statement-heading">
                  <span>Convention {c.number}</span>
                  {c.title && <span className="sg-statement-title">({c.title})</span>}
                </div>
                <a href={c.tagUrl} className="sg-tag-pill">
                  Tag {c.tag}
                </a>
              </div>
              <div
                className="sg-statement-body"
                dangerouslySetInnerHTML={{ __html: c.html }}
              />
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
