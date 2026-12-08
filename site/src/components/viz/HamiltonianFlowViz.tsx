import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';

type HamiltonianId = 'pendulum' | 'double_well' | 'harmonic' | 'duffing';

interface HamiltonianDef {
  name: string;
  formula: string;
  H: (q: number, p: number) => number;
  dHdq: (q: number, p: number) => number;
  dHdp: (q: number, p: number) => number;
  defaultCenter: [number, number];
}

const HAMILTONIANS: Record<HamiltonianId, HamiltonianDef> = {
  pendulum: {
    name: 'Nonlinear Pendulum',
    formula: 'H(q, p) = ½p² − cos(q)',
    H: (q, p) => 0.5 * p * p - Math.cos(q),
    dHdq: (q) => Math.sin(q),
    dHdp: (_, p) => p,
    defaultCenter: [1.1, 0.72],
  },
  double_well: {
    name: 'Double Well',
    formula: 'H(q, p) = ½p² + ¼q⁴ − ½q²',
    H: (q, p) => 0.5 * p * p + 0.25 * q * q * q * q - 0.5 * q * q,
    dHdq: (q) => q * q * q - q,
    dHdp: (_, p) => p,
    defaultCenter: [0.65, 0.55],
  },
  harmonic: {
    name: 'Harmonic Oscillator',
    formula: 'H(q, p) = ½(p² + q²)',
    H: (q, p) => 0.5 * (p * p + q * q),
    dHdq: (q) => q,
    dHdp: (_, p) => p,
    defaultCenter: [1.2, 0.5],
  },
  duffing: {
    name: 'Anharmonic Quartic',
    formula: 'H(q, p) = ½p² + ¼q⁴ + ½q²',
    H: (q, p) => 0.5 * p * p + 0.25 * q * q * q * q + 0.5 * q * q,
    dHdq: (q) => q * q * q + q,
    dHdp: (_, p) => p,
    defaultCenter: [1.05, 0.65],
  },
};

function createCircleBlob(cx: number, cy: number, radius = 0.38, n = 160): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    pts.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)]);
  }
  return pts;
}

function polygonArea(pts: [number, number][]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

// Symplectic Störmer–Verlet step for separable H(q,p) = T(p) + V(q):
// Strictly area-preserving (det Dφ = 1 identically)!
function symplecticStep(
  pts: [number, number][],
  h: HamiltonianDef,
  dt: number
): void {
  for (let i = 0; i < pts.length; i++) {
    let q = pts[i][0];
    let p = pts[i][1];
    // Half kick in p: dp/dt = -dH/dq
    p -= 0.5 * dt * h.dHdq(q, p);
    // Full drift in q: dq/dt = dH/dp
    q += dt * h.dHdp(q, p);
    // Half kick in p
    p -= 0.5 * dt * h.dHdq(q, p);
    pts[i][0] = q;
    pts[i][1] = p;
  }
}

export default function HamiltonianFlowViz() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hamId, setHamId] = useState<HamiltonianId>('pendulum');
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(1.0);
  const [metrics, setMetrics] = useState({ t: 0, area0: 0, areaT: 0 });

  const blobRef = useRef<[number, number][]>(createCircleBlob(1.1, 0.72));
  const initialBlobRef = useRef<[number, number][]>(createCircleBlob(1.1, 0.72));
  const timeRef = useRef(0);
  const runningRef = useRef(running);
  const speedRef = useRef(speed);
  const hamRef = useRef(HAMILTONIANS[hamId]);

  runningRef.current = running;
  speedRef.current = speed;
  hamRef.current = HAMILTONIANS[hamId];

  const resetBlob = (id: HamiltonianId, center?: [number, number]) => {
    const [cx, cy] = center || HAMILTONIANS[id].defaultCenter;
    const fresh = createCircleBlob(cx, cy, 0.36, 180);
    initialBlobRef.current = fresh.map(([x, y]) => [x, y]);
    blobRef.current = fresh.map(([x, y]) => [x, y]);
    timeRef.current = 0;
    const a = polygonArea(fresh);
    setMetrics({ t: 0, area0: a, areaT: a });
  };

  useEffect(() => {
    resetBlob(hamId);
  }, [hamId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const qMin = -3.8;
    const qMax = 3.8;
    const pMin = -2.35;
    const pMax = 2.35;

    let animId = 0;
    let frameCount = 0;

    const draw = () => {
      animId = requestAnimationFrame(draw);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 720;
      const h = 360;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.save();
      ctx.scale(dpr, dpr);

      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const ham = hamRef.current;

      // Advance symplectic integrator
      if (runningRef.current) {
        const substeps = 4;
        const dt = (0.018 * speedRef.current) / substeps;
        for (let k = 0; k < substeps; k++) {
          symplecticStep(blobRef.current, ham, dt);
        }
        timeRef.current += 0.018 * speedRef.current;
      }

      const toX = (q: number) => ((q - qMin) / (qMax - qMin)) * w;
      const toY = (p: number) => h - ((p - pMin) / (pMax - pMin)) * h;

      // Background
      ctx.fillStyle = isDark ? '#0d1321' : '#f8fafc';
      ctx.fillRect(0, 0, w, h);

      // Axes
      ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.22)' : 'rgba(100,116,139,0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, toY(0));
      ctx.lineTo(w, toY(0));
      ctx.moveTo(toX(0), 0);
      ctx.lineTo(toX(0), h);
      ctx.stroke();

      // Vector field arrows X_H = (∂H/∂p, -∂H/∂q)
      ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(71,85,105,0.26)';
      ctx.lineWidth = 1.1;
      const cols = 19;
      const rows = 11;
      for (let i = 1; i < cols; i++) {
        for (let j = 1; j < rows; j++) {
          const q = qMin + (i / cols) * (qMax - qMin);
          const p = pMin + (j / rows) * (pMax - pMin);
          const vx = ham.dHdp(q, p);
          const vy = -ham.dHdq(q, p);
          const mag = Math.hypot(vx, vy) || 1;
          const len = Math.min(14, 5 + mag * 4.5);
          const sx = toX(q);
          const sy = toY(p);
          const dx = (vx / mag) * len;
          const dy = -(vy / mag) * len;
          ctx.beginPath();
          ctx.moveTo(sx - dx * 0.45, sy - dy * 0.45);
          ctx.lineTo(sx + dx * 0.55, sy + dy * 0.55);
          ctx.stroke();
        }
      }

      // Faint ghost of initial U_0
      const initPts = initialBlobRef.current;
      ctx.beginPath();
      initPts.forEach(([q, p], idx) => {
        if (idx === 0) ctx.moveTo(toX(q), toY(p));
        else ctx.lineTo(toX(q), toY(p));
      });
      ctx.closePath();
      ctx.fillStyle = isDark ? 'rgba(96,165,250,0.12)' : 'rgba(37,99,235,0.10)';
      ctx.fill();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = isDark ? 'rgba(96,165,250,0.55)' : 'rgba(37,99,235,0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);

      // Evolved symplectic blob φ_H^t(U_0)
      const pts = blobRef.current;
      ctx.beginPath();
      pts.forEach(([q, p], idx) => {
        if (idx === 0) ctx.moveTo(toX(q), toY(p));
        else ctx.lineTo(toX(q), toY(p));
      });
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, isDark ? 'rgba(45,212,191,0.45)' : 'rgba(15,118,110,0.34)');
      grad.addColorStop(1, isDark ? 'rgba(96,165,250,0.45)' : 'rgba(37,99,235,0.34)');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = isDark ? '#2dd4bf' : '#0f766e';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
      ctx.font = '12px JetBrains Mono, monospace';
      ctx.fillText('q (position)', w - 95, toY(0) - 8);
      ctx.fillText('p (momentum)', toX(0) + 8, 16);

      ctx.restore();

      frameCount++;
      if (frameCount % 8 === 0) {
        setMetrics({
          t: timeRef.current,
          area0: polygonArea(initialBlobRef.current),
          areaT: polygonArea(blobRef.current),
        });
      }
    };

    animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, []);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const q = -3.8 + (x / rect.width) * 7.6;
    const p = 2.35 - (y / rect.height) * 4.7;
    resetBlob(hamId, [q, p]);
  };

  return (
    <div>
      <div className="sg-viz-header">
        <div>
          <strong style={{ fontSize: '0.92rem' }}>
            2D Symplectic Integrator · Hamiltonian Flow &amp; Liouville Area Invariance
          </strong>
          <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            Click anywhere in phase space (q, p) to drop a new region U₀ and watch φ_H^t(U₀) shear while preserving ∫ dq ∧ dp
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          {(Object.keys(HAMILTONIANS) as HamiltonianId[]).map((id) => (
            <button
              key={id}
              className={`sg-btn sg-btn-sm ${hamId === id ? 'sg-btn-primary' : ''}`}
              onClick={() => setHamId(id)}
            >
              {HAMILTONIANS[id].name}
            </button>
          ))}
        </div>
      </div>

      <div style={{ position: 'relative' }}>
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          style={{ width: '100%', height: 360, display: 'block', cursor: 'crosshair' }}
        />

        <div
          style={{
            position: 'absolute',
            top: 10,
            right: 12,
            padding: '0.55rem 0.75rem',
            borderRadius: '8px',
            background: 'color-mix(in srgb, var(--bg-elevated) 90%, transparent)',
            border: '1px solid var(--border)',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.73rem',
            lineHeight: 1.55,
            pointerEvents: 'none',
          }}
        >
          <div>{HAMILTONIANS[hamId].formula}</div>
          <div>
            t = <strong>{metrics.t.toFixed(2)}</strong>
          </div>
          <div>
            Area(U₀) = <strong>{metrics.area0.toFixed(5)}</strong>
          </div>
          <div style={{ color: 'var(--teal)' }}>
            Area(φ_H^t(U₀)) = <strong>{metrics.areaT.toFixed(5)}</strong>
          </div>
        </div>
      </div>

      <div className="sg-viz-controls">
        <button className="sg-btn sg-btn-sm" onClick={() => setRunning((r) => !r)}>
          {running ? <Pause size={13} /> : <Play size={13} />}
          {running ? 'Pause' : 'Play'}
        </button>
        <button className="sg-btn sg-btn-sm" onClick={() => resetBlob(hamId)}>
          <RotateCcw size={13} /> Reset U₀
        </button>
        <div className="sg-control-group">
          <label>Speed ×{speed.toFixed(1)}</label>
          <input
            type="range"
            min="0.2"
            max="2.5"
            step="0.1"
            value={speed}
            onChange={(e) => setSpeed(parseFloat(e.target.value))}
          />
        </div>
      </div>
    </div>
  );
}
