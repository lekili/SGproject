import React, { useMemo, useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';

type BasePreset = 'cp2' | 's2xs2' | 'hirzebruch';

interface Vertex {
  x: number;
  y: number;
  fromBlowup?: boolean;
}

const PRESETS: Record<BasePreset, { name: string; label: string; vertices: Vertex[] }> = {
  cp2: {
    name: 'ℂℙ²',
    label: 'Complex Projective Plane (Delzant simplex)',
    vertices: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 0, y: 4 },
    ],
  },
  s2xs2: {
    name: 'ℂℙ¹ × ℂℙ¹',
    label: 'Product of Spheres (Delzant rectangle)',
    vertices: [
      { x: 0, y: 0 },
      { x: 3.6, y: 0 },
      { x: 3.6, y: 3.0 },
      { x: 0, y: 3.0 },
    ],
  },
  hirzebruch: {
    name: 'Hirzebruch 𝔽₁',
    label: 'One-point Blowup of ℂℙ² (trapezoid)',
    vertices: [
      { x: 1.0, y: 0, fromBlowup: true },
      { x: 4.0, y: 0 },
      { x: 0, y: 4.0 },
      { x: 0, y: 1.0, fromBlowup: true },
    ],
  },
};

function polyArea(verts: Vertex[]): number {
  let s = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) * 0.5;
}

function pointInPoly(px: number, py: number, verts: Vertex[]): boolean {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const xi = verts[i].x;
    const yi = verts[i].y;
    const xj = verts[j].x;
    const yj = verts[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-9) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export default function MomentPolytopeViz() {
  const [preset, setPreset] = useState<BasePreset>('cp2');
  const [verts, setVerts] = useState<Vertex[]>(PRESETS.cp2.vertices);
  const [blowupSize, setBlowupSize] = useState(0.75);
  const [blowupCount, setBlowupCount] = useState(0);
  const [hoverInfo, setHoverInfo] = useState<{
    region: string;
    fiber: string;
    coords: string;
  }>({
    region: 'Click any vertex',
    fiber: 'Perform a symplectic blowup of size λ',
    coords: 'μ ∈ Δ ⊂ ℝ²',
  });

  const selectPreset = (p: BasePreset) => {
    setPreset(p);
    setVerts(PRESETS[p].vertices.map((v) => ({ ...v })));
    setBlowupCount(0);
  };

  // Chop corner i by moving along the two adjacent edges by affine length λ
  const blowupVertex = (idx: number) => {
    const n = verts.length;
    if (n >= 10) return;
    const prev = verts[(idx - 1 + n) % n];
    const cur = verts[idx];
    const next = verts[(idx + 1) % n];

    const dPrev = Math.hypot(prev.x - cur.x, prev.y - cur.y);
    const dNext = Math.hypot(next.x - cur.x, next.y - cur.y);
    const maxCut = Math.min(dPrev, dNext) * 0.44;
    const cut = Math.min(blowupSize, maxCut);
    if (cut < 0.14) return;

    // Move along lattice-direction unit step scaled smoothly
    const uPrev = { x: (prev.x - cur.x) / dPrev, y: (prev.y - cur.y) / dPrev };
    const uNext = { x: (next.x - cur.x) / dNext, y: (next.y - cur.y) / dNext };

    const p1: Vertex = { x: cur.x + uPrev.x * cut, y: cur.y + uPrev.y * cut, fromBlowup: true };
    const p2: Vertex = { x: cur.x + uNext.x * cut, y: cur.y + uNext.y * cut, fromBlowup: true };

    const nextVerts = [...verts.slice(0, idx), p1, p2, ...verts.slice(idx + 1)];
    setVerts(nextVerts);
    setBlowupCount((c) => c + 1);
  };

  const area = useMemo(() => polyArea(verts), [verts]);
  const eulerChar = verts.length; // For toric 4-manifolds, χ(M) = # fixed points = # vertices!
  const b2 = Math.max(1, verts.length - 2);
  const sympVol = area * 4 * Math.PI * Math.PI;

  // Map math coords [-0.5, 4.6] x [-0.5, 4.6] to SVG [0..440] x [0..340]
  const W = 440;
  const H = 340;
  const toSvg = (x: number, y: number): [number, number] => [
    52 + (x / 4.6) * (W - 90),
    H - 42 - (y / 4.6) * (H - 76),
  ];
  const fromSvg = (sx: number, sy: number): [number, number] => [
    ((sx - 52) / (W - 90)) * 4.6,
    ((H - 42 - sy) / (H - 76)) * 4.6,
  ];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const sy = ((e.clientY - rect.top) / rect.height) * H;
    const [mx, my] = fromSvg(sx, sy);

    // Check near vertex
    for (let i = 0; i < verts.length; i++) {
      if (Math.hypot(mx - verts[i].x, my - verts[i].y) < 0.24) {
        setHoverInfo({
          region: `Vertex v_${i + 1} (Fixed Point)`,
          fiber: 'μ⁻¹(v) = {pt} · Click to blow up!',
          coords: `(${verts[i].x.toFixed(2)}, ${verts[i].y.toFixed(2)})`,
        });
        return;
      }
    }
    // Check near edge
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      if (distToSegment(mx, my, a.x, a.y, b.x, b.y) < 0.16) {
        const isExc = a.fromBlowup && b.fromBlowup;
        setHoverInfo({
          region: isExc ? 'Exceptional Divisor Edge E ≅ ℂℙ¹' : 'Facet Edge (Toric Divisor)',
          fiber: 'μ⁻¹(x) ≅ S¹ (rank-1 isotropy)',
          coords: `(${mx.toFixed(2)}, ${my.toFixed(2)})`,
        });
        return;
      }
    }
    if (pointInPoly(mx, my, verts)) {
      setHoverInfo({
        region: 'Polytope Interior int(Δ)',
        fiber: 'μ⁻¹(x) ≅ T² = S¹ × S¹ (Lagrangian torus!)',
        coords: `(${mx.toFixed(2)}, ${my.toFixed(2)})`,
      });
    } else {
      setHoverInfo({
        region: 'Outside μ(M)',
        fiber: 'μ⁻¹(x) = ∅',
        coords: `(${mx.toFixed(2)}, ${my.toFixed(2)})`,
      });
    }
  };

  const polyPoints = verts.map((v) => toSvg(v.x, v.y).join(',')).join(' ');

  return (
    <div>
      <div className="sg-viz-header">
        <div>
          <strong style={{ fontSize: '0.92rem' }}>
            Toric Symplectic Studio · Delzant Moment Polytopes &amp; Symplectic Blowups
          </strong>
          <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            Click any blue vertex to slice a corner (symplectic blowup) · Hover anywhere to inspect torus fibers μ⁻¹(x)
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          {(Object.keys(PRESETS) as BasePreset[]).map((p) => (
            <button
              key={p}
              className={`sg-btn sg-btn-sm ${preset === p && blowupCount === 0 ? 'sg-btn-primary' : ''}`}
              onClick={() => selectPreset(p)}
            >
              {PRESETS[p].name}
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(280px, 1.35fr) minmax(220px, 1fr)',
          gap: '1rem',
          padding: '1rem',
          background: 'var(--bg-code)',
          alignItems: 'center',
        }}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          onMouseMove={handleMouseMove}
          style={{ width: '100%', height: 'auto', maxHeight: 330, display: 'block' }}
        >
          {/* Grid lines */}
          {[0, 1, 2, 3, 4].map((g) => {
            const [gx, gy0] = toSvg(g, 0);
            const [, gy4] = toSvg(g, 4.4);
            const [gx0, gy] = toSvg(0, g);
            const [gx4] = toSvg(4.4, g);
            return (
              <g key={g} stroke="var(--border)" strokeWidth="1" opacity="0.55">
                <line x1={gx} y1={gy0} x2={gx} y2={gy4} />
                <line x1={gx0} y1={gy} x2={gx4} y2={gy} />
              </g>
            );
          })}

          {/* Axes */}
          <line x1={toSvg(0, 0)[0]} y1={toSvg(0, 0)[1]} x2={toSvg(4.5, 0)[0]} y2={toSvg(0, 0)[1]} stroke="var(--ink-faint)" strokeWidth="1.5" />
          <line x1={toSvg(0, 0)[0]} y1={toSvg(0, 0)[1]} x2={toSvg(0, 4.5)[0]} y2={toSvg(0, 4.5)[1]} stroke="var(--ink-faint)" strokeWidth="1.5" />
          <text x={toSvg(4.4, 0)[0]} y={toSvg(0, 0)[1] + 18} fill="var(--ink-muted)" fontSize="12" fontFamily="monospace">μ₁</text>
          <text x={toSvg(0, 4.4)[0] - 20} y={toSvg(0, 4.4)[1]} fill="var(--ink-muted)" fontSize="12" fontFamily="monospace">μ₂</text>

          {/* Polytope fill */}
          <polygon
            points={polyPoints}
            fill="color-mix(in srgb, var(--teal) 24%, transparent)"
            stroke="var(--teal)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Highlight blowup edges */}
          {verts.map((a, i) => {
            const b = verts[(i + 1) % verts.length];
            if (!(a.fromBlowup && b.fromBlowup)) return null;
            const [x1, y1] = toSvg(a.x, a.y);
            const [x2, y2] = toSvg(b.x, b.y);
            return (
              <line
                key={`e-${i}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="var(--amber)"
                strokeWidth="3.6"
              />
            );
          })}

          {/* Clickable vertices */}
          {verts.map((v, i) => {
            const [vx, vy] = toSvg(v.x, v.y);
            return (
              <g
                key={`v-${i}`}
                style={{ cursor: 'pointer' }}
                onClick={() => blowupVertex(i)}
              >
                <circle cx={vx} cy={vy} r={11} fill="transparent" />
                <circle
                  cx={vx}
                  cy={vy}
                  r={5.5}
                  fill={v.fromBlowup ? 'var(--amber)' : 'var(--accent)'}
                  stroke="var(--bg-elevated)"
                  strokeWidth="2"
                />
              </g>
            );
          })}
        </svg>

        {/* Live Topological & Symplectic Invariants Panel */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.65rem',
            fontSize: '0.82rem',
          }}
        >
          <div
            style={{
              padding: '0.75rem 0.9rem',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--teal)', marginBottom: '0.2rem' }}>
              LIVE FIBER INSPECTOR
            </div>
            <div style={{ fontWeight: 700 }}>{hoverInfo.region}</div>
            <div style={{ color: 'var(--ink-muted)', marginTop: '0.15rem' }}>{hoverInfo.fiber}</div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: 'var(--ink-faint)', marginTop: '0.25rem' }}>
              {hoverInfo.coords}
            </div>
          </div>

          <div
            style={{
              padding: '0.75rem 0.9rem',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.76rem',
              lineHeight: 1.75,
            }}
          >
            <div>
              Manifold: <strong>{PRESETS[preset].name}{blowupCount > 0 ? ` # ${blowupCount}ℂℙ̄²` : ''}</strong>
            </div>
            <div>
              Fixed points χ(M) = <strong>{eulerChar}</strong>
            </div>
            <div>
              Second Betti b₂(M) = <strong>{b2}</strong>
            </div>
            <div>
              Polytope Area(Δ) = <strong>{area.toFixed(2)}</strong>
            </div>
            <div>
              Vol(M, ω) = (2π)²·Area(Δ) = <strong>{sympVol.toFixed(1)}</strong>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              className="sg-btn sg-btn-sm sg-btn-amber"
              onClick={() => blowupVertex(0)}
              disabled={verts.length >= 10}
            >
              <Sparkles size={13} /> Blow up corner 1
            </button>
            <button className="sg-btn sg-btn-sm" onClick={() => selectPreset(preset)}>
              <RotateCcw size={13} /> Reset
            </button>
          </div>
        </div>
      </div>

      <div className="sg-viz-controls">
        <div className="sg-control-group">
          <label>Blowup cut size λ = {blowupSize.toFixed(2)}</label>
          <input
            type="range"
            min="0.3"
            max="1.5"
            step="0.05"
            value={blowupSize}
            onChange={(e) => setBlowupSize(parseFloat(e.target.value))}
          />
        </div>
        <span style={{ color: 'var(--ink-muted)', fontSize: '0.78rem' }}>
          Each blowup removes a symplectic ball of capacity πλ² and inserts an exceptional ℂℙ¹ (orange edge).
        </span>
      </div>
    </div>
  );
}
