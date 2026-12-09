import { useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import type { MilestoneEntry } from '../lib/content';

interface Props {
  milestones: MilestoneEntry[];
  tagBaseUrl: string;
  explorerUrl: string;
}

export default function MilestoneExplorer({ milestones, tagBaseUrl, explorerUrl }: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'linked' | 'unlinked'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return milestones.filter((m) => {
      if (filter === 'linked' && !m.sgTag) return false;
      if (filter === 'unlinked' && m.sgTag) return false;
      if (
        q &&
        !m.title.toLowerCase().includes(q) &&
        !m.declaration.toLowerCase().includes(q) &&
        !m.rel_path.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [milestones, query, filter]);

  const linkedCount = useMemo(() => milestones.filter((m) => m.sgTag).length, [milestones]);

  return (
    <div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.6rem',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '1rem',
        }}
      >
        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, color: 'var(--ink-faint)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 168 FormalCommons milestones or Lean declarations…"
            style={{
              padding: '0.45rem 0.75rem 0.45rem 2rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-elevated)',
              color: 'var(--ink)',
              fontSize: '0.85rem',
              width: 'min(420px, 85vw)',
            }}
          />
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <button
            className={`sg-btn sg-btn-sm ${filter === 'all' ? 'sg-btn-primary' : ''}`}
            onClick={() => setFilter('all')}
          >
            All ({milestones.length})
          </button>
          <button
            className={`sg-btn sg-btn-sm ${filter === 'linked' ? 'sg-btn-teal' : ''}`}
            onClick={() => setFilter('linked')}
          >
            Linked in SGproject ({linkedCount})
          </button>
          <button
            className={`sg-btn sg-btn-sm ${filter === 'unlinked' ? 'sg-btn-amber' : ''}`}
            onClick={() => setFilter('unlinked')}
          >
            Ready to Author ({milestones.length - linkedCount})
          </button>
        </div>
      </div>

      <div className="sg-table-wrap">
        <table className="sg-table">
          <thead>
            <tr>
              <th>SG Tag</th>
              <th>Atlas Milestone</th>
              <th>Lean 4 Declaration &amp; File</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((m, idx) => (
              <tr key={`${m.key}-${idx}`}>
                <td>
                  {m.sgTag ? (
                    <a href={`${tagBaseUrl}${m.sgTag}`} className="sg-tag-pill">
                      Tag {m.sgTag}
                    </a>
                  ) : (
                    <span style={{ color: 'var(--ink-faint)', fontSize: '0.78rem' }}>—</span>
                  )}
                </td>
                <td style={{ fontWeight: 600 }}>{m.title}</td>
                <td>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>
                    <a
                      href={`${explorerUrl}?file=${encodeURIComponent(m.rel_path)}&line=${m.line}`}
                      title="Open in SGproject Hyperlinked Lean Explorer"
                    >
                      {m.declaration || '(section milestone)'}
                    </a>
                  </div>
                  <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', fontSize: '0.73rem' }}>
                    <a
                      href={`${explorerUrl}?file=${encodeURIComponent(m.rel_path)}&line=${m.line}`}
                      style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}
                    >
                      {m.rel_path}:{m.line}
                    </a>
                    <a
                      href={m.github_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        color: 'var(--ink-faint)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.2rem',
                      }}
                    >
                      GitHub <ExternalLink size={10} />
                    </a>
                  </div>
                </td>
                <td>
                  <span className={`sg-status-dot ${m.has_sorry ? 'sg-status-sorry' : 'sg-status-proved'}`}>
                    {m.has_sorry ? 'Has sorry' : 'Sorry-free'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
