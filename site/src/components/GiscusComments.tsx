import { useEffect, useRef, useState } from 'react';
import { MessageSquare, ExternalLink } from 'lucide-react';

interface Props {
  tag: string;
  repo?: string;
  repoId?: string;
  category?: string;
  categoryId?: string;
}

/**
 * Per-tag mathematical comments backed by GitHub Discussions (Giscus).
 * GitHub Discussions natively renders $...$ and $$...$$ LaTeX math!
 * Once GitHub Discussions + the Giscus app are enabled on lekili/SGproject,
 * set PUBLIC_GISCUS_REPO_ID and PUBLIC_GISCUS_CATEGORY_ID in GitHub Pages env.
 */
export default function GiscusComments({
  tag,
  repo = 'lekili/SGproject',
  repoId = '',
  category = 'Tag Comments',
  categoryId = '',
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const configured = Boolean(repoId && categoryId);

  useEffect(() => {
    const readTheme = () =>
      document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    setTheme(readTheme());
    const obs = new MutationObserver(() => setTheme(readTheme()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!configured || !containerRef.current) return;
    containerRef.current.innerHTML = '';
    const script = document.createElement('script');
    script.src = 'https://giscus.app/client.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.setAttribute('data-repo', repo);
    script.setAttribute('data-repo-id', repoId);
    script.setAttribute('data-category', category);
    script.setAttribute('data-category-id', categoryId);
    script.setAttribute('data-mapping', 'specific');
    script.setAttribute('data-term', `Tag ${tag}`);
    script.setAttribute('data-strict', '1');
    script.setAttribute('data-reactions-enabled', '1');
    script.setAttribute('data-emit-metadata', '0');
    script.setAttribute('data-input-position', 'top');
    script.setAttribute('data-theme', theme === 'dark' ? 'dark_dimmed' : 'light');
    script.setAttribute('data-lang', 'en');
    containerRef.current.appendChild(script);
  }, [configured, tag, repo, repoId, category, categoryId, theme]);

  const discussionUrl = `https://github.com/${repo}/discussions/new?category=general&title=${encodeURIComponent(
    `Tag ${tag}: `
  )}`;

  return (
    <section
      style={{
        marginTop: '2.2rem',
        padding: '1.35rem 1.45rem',
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-md)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.6rem',
          marginBottom: '0.85rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700 }}>
          <MessageSquare size={17} style={{ color: 'var(--accent)' }} />
          <span>Comments &amp; Errata for Tag {tag}</span>
        </div>
        <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
          GitHub login · Supports native <code>$...$</code> LaTeX math
        </span>
      </div>

      {configured ? (
        <div ref={containerRef} />
      ) : (
        <div
          style={{
            padding: '1rem 1.15rem',
            background: 'var(--bg-subtle)',
            borderRadius: 'var(--radius-sm)',
            border: '1px dashed var(--border-strong)',
            fontSize: '0.88rem',
            color: 'var(--ink-muted)',
          }}
        >
          <p style={{ marginTop: 0 }}>
            Per-tag discussions are wired for <strong>Giscus</strong> on{' '}
            <code>{repo}</code> (mapped 1-to-1 to <code>Tag {tag}</code>). Enable GitHub
            Discussions on the repository and set <code>PUBLIC_GISCUS_REPO_ID</code> and{' '}
            <code>PUBLIC_GISCUS_CATEGORY_ID</code> in your GitHub Pages environment to activate
            embedded comments here.
          </p>
          <a
            href={discussionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="sg-btn sg-btn-sm"
          >
            <ExternalLink size={14} /> Open discussion for Tag {tag} on GitHub
          </a>
        </div>
      )}
    </section>
  );
}
