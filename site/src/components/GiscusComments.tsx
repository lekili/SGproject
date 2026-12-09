import { useEffect, useRef, useState } from 'react';

interface Props {
  tag: string;
  repo?: string;
  repoId?: string;
  category?: string;
  categoryId?: string;
}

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
        marginTop: '2rem',
        paddingTop: '1.25rem',
        borderTop: '1px solid var(--border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.5rem',
          marginBottom: '0.75rem',
        }}
      >
        <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.2rem', fontWeight: 600, margin: 0 }}>
          Comments on Tag {tag}
        </h2>
        <span style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>
          GitHub Discussions · supports <code>$...$</code> LaTeX
        </span>
      </div>

      {configured ? (
        <div ref={containerRef} />
      ) : (
        <p style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', margin: 0 }}>
          Enable GitHub Discussions + Giscus on <code>{repo}</code> (set{' '}
          <code>PUBLIC_GISCUS_REPO_ID</code> and <code>PUBLIC_GISCUS_CATEGORY_ID</code>) for
          embedded comments, or{' '}
          <a href={discussionUrl} target="_blank" rel="noopener noreferrer">
            post a comment for Tag {tag} on GitHub ↗
          </a>
          .
        </p>
      )}
    </section>
  );
}
