import { useMemo, useState } from 'react';
import { Search, ZoomIn, ZoomOut, RotateCcw, ExternalLink } from 'lucide-react';
import type { GraphNode } from '../lib/content';

interface Props {
  nodes: GraphNode[];
  edges: { from: string; to: string }[];
  tagBaseUrl: string;
}

const CHAPTER_SHORT: Record<number, string> = {
  1: 'Ch 1 · Linear',
  2: 'Ch 2 · Manifolds',
  3: 'Ch 3 · J-Curves',
  4: 'Ch 4 · Actions',
  5: 'Ch 5 · Fibrations',
  6: 'Ch 6 · Constructions',
  7: 'Ch 7 · Frontiers',
};

function statusColor(status: string, kind: string): string {
  if (status === 'proved') return '#0f766e';
  if (status === 'sorry') return '#d97706';
  if (status === 'informal') return '#7c3aed';
  if (kind === 'definition') return '#2563eb';
  return '#64748b';
}

export default function DependencyGraph({ nodes, edges, tagBaseUrl }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(nodes[0]?.id ?? null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'proved' | 'informal' | 'definition'>('all');
  const [chapterFilter, setChapterFilter] = useState<number | 'all'>('all');
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });

  // Build adjacency maps for upstream/downstream cone highlighting
  const { parentsOf, childrenOf } = useMemo(() => {
    const p = new Map<string, string[]>();
    const c = new Map<string, string[]>();
    for (const e of edges) {
      if (!p.has(e.to)) p.set(e.to, []);
      p.get(e.to)!.push(e.from);
      if (!c.has(e.from)) c.set(e.from, []);
      c.get(e.from)!.push(e.to);
    }
    return { parentsOf: p, childrenOf: c };
  }, [edges]);

  const { upstream, downstream } = useMemo(() => {
    const up = new Set<string>();
    const down = new Set<string>();
    if (!selectedId) return { upstream: up, downstream: down };

    const walkUp = (id: string) => {
      for (const par of parentsOf.get(id) || []) {
        if (!up.has(par)) {
          up.add(par);
          walkUp(par);
        }
      }
    };
    const walkDown = (id: string) => {
      for (const ch of childrenOf.get(id) || []) {
        if (!down.has(ch)) {
          down.add(ch);
          walkDown(ch);
        }
      }
    };
    walkUp(selectedId);
    walkDown(selectedId);
    return { upstream: up, downstream: down };
  }, [selectedId, parentsOf, childrenOf]);

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return nodes.filter((n) => {
      if (chapterFilter !== 'all' && n.chapterNumber !== chapterFilter) return false;
      if (statusFilter === 'proved' && n.leanStatus !== 'proved') return false;
      if (statusFilter === 'informal' && n.leanStatus !== 'informal') return false;
      if (statusFilter === 'definition' && n.kind !== 'definition') return false;
      if (
        q &&
        !n.id.toLowerCase().includes(q) &&
        !n.title.toLowerCase().includes(q) &&
        !n.label.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [nodes, statusFilter, chapterFilter, query]);

  // Deterministic chapter-column layered layout
  const layout = useMemo(() => {
    const byChapter = new Map<number, GraphNode[]>();
    for (const n of filteredNodes) {
      if (!byChapter.has(n.chapterNumber)) byChapter.set(n.chapterNumber, []);
      byChapter.get(n.chapterNumber)!.push(n);
    }
    const chapters = Array.from(byChapter.keys()).sort((a, b) => a - b);
    const colWidth = 240;
    const rowHeight = 76;
    const positions = new Map<string, { x: number; y: number }>();
    let maxRows = 1;

    chapters.forEach((chNum, colIdx) => {
      const list = byChapter.get(chNum)!;
      maxRows = Math.max(maxRows, list.length);
      list.forEach((node, rowIdx) => {
        positions.set(node.id, {
          x: 115 + colIdx * colWidth,
          y: 86 + rowIdx * rowHeight,
        });
      });
    });

    return {
      positions,
      chapters,
      colWidth,
      width: Math.max(820, 120 + chapters.length * colWidth),
      height: Math.max(520, 130 + maxRows * rowHeight),
    };
  }, [filteredNodes]);

  const visibleIds = useMemo(() => new Set(filteredNodes.map((n) => n.id)), [filteredNodes]);
  const visibleEdges = useMemo(
    () => edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to)),
    [edges, visibleIds]
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedId) || null,
    [nodes, selectedId]
  );

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      {/* Controls bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.6rem',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0.85rem 1rem',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
          <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
            <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--ink-faint)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter tag or theorem…"
              style={{
                padding: '0.36rem 0.6rem 0.36rem 1.85rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg)',
                color: 'var(--ink)',
                fontSize: '0.82rem',
                width: 200,
              }}
            />
          </div>

          <select
            value={chapterFilter}
            onChange={(e) =>
              setChapterFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
            style={{
              padding: '0.36rem 0.6rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg)',
              color: 'var(--ink)',
              fontSize: '0.82rem',
            }}
          >
            <option value="all">All 7 Chapters</option>
            {[1, 2, 3, 4, 5, 6, 7].map((c) => (
              <option key={c} value={c}>
                {CHAPTER_SHORT[c]}
              </option>
            ))}
          </select>

          {(['all', 'proved', 'informal', 'definition'] as const).map((st) => (
            <button
              key={st}
              className={`sg-btn sg-btn-sm ${statusFilter === st ? 'sg-btn-primary' : ''}`}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'all'
                ? 'All'
                : st === 'proved'
                  ? 'Lean Verified'
                  : st === 'informal'
                    ? 'Informal Frontier'
                    : 'Definitions'}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
          <button
            className="sg-btn sg-btn-sm"
            onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.15).toFixed(2)))}
            title="Zoom in"
          >
            <ZoomIn size={14} />
          </button>
          <button
            className="sg-btn sg-btn-sm"
            onClick={() => setZoom((z) => Math.max(0.45, +(z - 0.15).toFixed(2)))}
            title="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <button
            className="sg-btn sg-btn-sm"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            title="Reset view"
          >
            <RotateCcw size={14} /> Reset
          </button>
        </div>
      </div>

      {/* Main canvas + Inspector */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 300px',
          gap: '1rem',
          alignItems: 'start',
        }}
      >
        <div
          style={{
            height: 600,
            overflow: 'hidden',
            background: 'var(--bg-code)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            position: 'relative',
            cursor: dragging ? 'grabbing' : 'grab',
          }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('g[data-node]')) return;
            setDragging(true);
            setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
          }}
          onPointerMove={(e) => {
            if (!dragging) return;
            setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
          }}
          onPointerUp={() => setDragging(false)}
          onPointerLeave={() => setDragging(false)}
        >
          <svg width="100%" height="100%" style={{ display: 'block' }}>
            <defs>
              <marker
                id="sg-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="currentColor" />
              </marker>
            </defs>

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Chapter column headers */}
              {layout.chapters.map((chNum, idx) => (
                <g key={chNum} transform={`translate(${115 + idx * layout.colWidth}, 28)`}>
                  <text
                    textAnchor="middle"
                    fill="var(--ink-muted)"
                    fontSize="12"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                  >
                    {CHAPTER_SHORT[chNum] || `Ch ${chNum}`}
                  </text>
                </g>
              ))}

              {/* Directed dependency edges */}
              {visibleEdges.map((edge, idx) => {
                const a = layout.positions.get(edge.from);
                const b = layout.positions.get(edge.to);
                if (!a || !b) return null;

                const isUp =
                  selectedId &&
                  (edge.to === selectedId || upstream.has(edge.to)) &&
                  (edge.from === selectedId || upstream.has(edge.from));
                const isDown =
                  selectedId &&
                  (edge.from === selectedId || downstream.has(edge.from)) &&
                  (edge.to === selectedId || downstream.has(edge.to));
                const highlighted = Boolean(isUp || isDown);

                const x1 = a.x + 88;
                const y1 = a.y;
                const x2 = b.x - 92;
                const y2 = b.y;
                const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
                const d =
                  Math.abs(a.x - b.x) < 10
                    ? `M ${a.x + 88} ${a.y} C ${a.x + 145} ${a.y}, ${b.x + 145} ${b.y}, ${b.x + 92} ${b.y}`
                    : `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

                return (
                  <path
                    key={idx}
                    d={d}
                    fill="none"
                    stroke={isUp ? '#2563eb' : isDown ? '#0f766e' : 'var(--border-strong)'}
                    strokeWidth={highlighted ? 2.2 : 1.1}
                    opacity={selectedId ? (highlighted ? 0.92 : 0.14) : 0.45}
                    markerEnd="url(#sg-arrow)"
                    style={{
                      color: isUp ? '#2563eb' : isDown ? '#0f766e' : 'var(--border-strong)',
                    }}
                  />
                );
              })}

              {/* Nodes */}
              {filteredNodes.map((node) => {
                const pos = layout.positions.get(node.id);
                if (!pos) return null;
                const isSelected = node.id === selectedId;
                const isRelated = isSelected || upstream.has(node.id) || downstream.has(node.id);
                const color = statusColor(node.leanStatus, node.kind);
                const shortTitle =
                  node.title.length > 24 ? node.title.slice(0, 23) + '…' : node.title;

                return (
                  <g
                    key={node.id}
                    data-node={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => setSelectedId(node.id)}
                    style={{
                      cursor: 'pointer',
                      opacity: selectedId && !isRelated ? 0.25 : 1,
                      transition: 'opacity 0.15s',
                    }}
                  >
                    <rect
                      x={-88}
                      y={-24}
                      width={176}
                      height={48}
                      rx={8}
                      fill="var(--bg-elevated)"
                      stroke={isSelected ? '#f59e0b' : color}
                      strokeWidth={isSelected ? 3 : 1.7}
                    />
                    <circle cx={-74} cy={-8} r={4.2} fill={color} />
                    <text
                      x={-65}
                      y={-4}
                      fontSize="10.5"
                      fontFamily="var(--font-mono)"
                      fontWeight="700"
                      fill="var(--ink-muted)"
                    >
                      {node.id} · {node.kindLabel.slice(0, 4)} {node.number}
                    </text>
                    <text
                      x={-78}
                      y={13}
                      fontSize="11.5"
                      fontWeight="600"
                      fill="var(--ink)"
                    >
                      {shortTitle}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Legend */}
          <div
            style={{
              position: 'absolute',
              bottom: 10,
              left: 10,
              display: 'flex',
              gap: '0.75rem',
              flexWrap: 'wrap',
              padding: '0.45rem 0.75rem',
              borderRadius: '6px',
              background: 'color-mix(in srgb, var(--bg-elevated) 92%, transparent)',
              border: '1px solid var(--border)',
              fontSize: '0.73rem',
            }}
          >
            <span><strong style={{ color: '#0f766e' }}>●</strong> Lean 4 Verified</span>
            <span><strong style={{ color: '#7c3aed' }}>●</strong> Informal Frontier</span>
            <span><strong style={{ color: '#2563eb' }}>●</strong> Definition / Upstream</span>
            <span><strong style={{ color: '#f59e0b' }}>□</strong> Selected</span>
          </div>
        </div>

        {/* Selected Node Inspector */}
        <aside
          style={{
            padding: '1.1rem 1.15rem',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            fontSize: '0.86rem',
          }}
        >
          {selectedNode ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span className="sg-tag-pill">Tag {selectedNode.id}</span>
                <span
                  className={`sg-status-pill ${
                    selectedNode.leanStatus === 'proved'
                      ? 'sg-status-proved'
                      : selectedNode.leanStatus === 'informal'
                        ? 'sg-status-informal'
                        : ''
                  }`}
                >
                  {selectedNode.leanStatus === 'proved'
                    ? 'Lean 4 Verified'
                    : selectedNode.leanStatus === 'informal'
                      ? 'Informal'
                      : selectedNode.kindLabel}
                </span>
              </div>
              <h3 style={{ margin: '0.2rem 0 0.4rem', fontFamily: 'var(--font-serif)', fontSize: '1.18rem' }}>
                {selectedNode.kindLabel} {selectedNode.number}: {selectedNode.title}
              </h3>
              <div style={{ color: 'var(--ink-muted)', fontSize: '0.8rem', marginBottom: '0.85rem' }}>
                Chapter {selectedNode.chapterNumber} · {selectedNode.chapterTitle}
              </div>

              <div style={{ fontSize: '0.8rem', marginBottom: '0.85rem', lineHeight: 1.7 }}>
                <div>
                  Upstream prerequisite cone: <strong>{upstream.size}</strong> result(s)
                </div>
                <div>
                  Downstream consequences: <strong>{downstream.size}</strong> result(s)
                </div>
              </div>

              <a
                href={`${tagBaseUrl}${selectedNode.id}`}
                className="sg-btn sg-btn-primary sg-btn-sm"
                style={{ width: '100%', justifyContent: 'center' }}
              >
                <ExternalLink size={13} /> Open Tag {selectedNode.id} Page
              </a>
            </>
          ) : (
            <div style={{ color: 'var(--ink-muted)' }}>
              Click any node in the graph to highlight its logical prerequisites and consequences.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
