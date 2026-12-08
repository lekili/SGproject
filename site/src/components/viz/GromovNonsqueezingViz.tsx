import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

type Mode = 'symplectic' | 'volume';

export default function GromovNonsqueezingViz() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>('symplectic');
  const [ballR, setBallR] = useState(1.15);
  const [cylR, setCylR] = useState(0.9);
  const [squeeze, setSqueeze] = useState(1.55);

  const stateRef = useRef({ mode, ballR, cylR, squeeze });
  stateRef.current = { mode, ballR, cylR, squeeze };

  // Compute exact analytical metrics for the HUD
  // In Sp(4): diagonal squeeze diag(s, 1/s, s, 1/s) preserves ω_0 = dx1∧dy1 + dx2∧dy2
  //   -> max radius in (x1, y1) is max(s, 1/s) * ballR >= ballR! Shadow area = π * ballR^2.
  // In SL(4,R): diag(1/s, 1/s, s, s) preserves volume (det = 1) but breaks ω_0:
  //   -> max radius in (x1, y1) is (1/s) * ballR, which CAN be < cylR!
  const projRadiusX1 = mode === 'symplectic' ? ballR * squeeze : ballR / squeeze;
  const projRadiusY1 = mode === 'symplectic' ? ballR / squeeze : ballR / squeeze;
  const maxCylinderExtent = Math.max(projRadiusX1, projRadiusY1);
  const fitsInCylinder = maxCylinderExtent <= cylR + 1e-6;
  const shadowArea = Math.PI * projRadiusX1 * projRadiusY1;
  const ballArea = Math.PI * ballR * ballR;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 720;
    const height = 380;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(3.6, 2.5, 4.3);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
    keyLight.position.set(5, 7, 5);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 0.55);
    rimLight.position.set(-5, -3, -4);
    scene.add(rimLight);

    const root = new THREE.Group();
    scene.add(root);

    // Axes helper subtle grid on the (x1, y1) symplectic projection plane (y = -1.75 in 3D view)
    const planeY = -1.65;
    const grid = new THREE.GridHelper(5.2, 14, 0x64748b, 0x334155);
    grid.position.y = planeY;
    (grid.material as THREE.Material).opacity = 0.25;
    (grid.material as THREE.Material).transparent = true;
    root.add(grid);

    // Cylinder Z^4(R): axis along Y (representing x2 direction), cross-section in XZ (representing (x1, y1))
    const cylGeo = new THREE.CylinderGeometry(1, 1, 3.3, 48, 1, true);
    const cylMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f766e,
      transparent: true,
      opacity: 0.16,
      roughness: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cylMesh = new THREE.Mesh(cylGeo, cylMat);
    root.add(cylMesh);

    // Top, middle, bottom wireframe rings of cylinder
    const ringGeo = new THREE.RingGeometry(0.985, 1.015, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x14b8a6,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    });
    const ringTop = new THREE.Mesh(ringGeo, ringMat);
    ringTop.position.y = 1.65;
    const ringBot = new THREE.Mesh(ringGeo, ringMat);
    ringBot.position.y = planeY;
    root.add(ringTop, ringBot);

    // Transformed Ball Ψ(B^4(r)) sliced in (x1, y1, x2)
    const ballGeo = new THREE.SphereGeometry(1, 44, 32);
    const ballMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b82f6,
      roughness: 0.22,
      metalness: 0.08,
      transparent: true,
      opacity: 0.84,
      clearcoat: 0.6,
    });
    const ballMesh = new THREE.Mesh(ballGeo, ballMat);
    root.add(ballMesh);

    const wireGeo = new THREE.SphereGeometry(1.003, 18, 12);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.18,
    });
    const ballWire = new THREE.Mesh(wireGeo, wireMat);
    ballMesh.add(ballWire);

    // Projected shadow disc on the (x1, y1) base plane
    const shadowGeo = new THREE.CircleGeometry(1, 64);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = planeY + 0.01;
    root.add(shadowMesh);

    // Pointer drag orbit
    let dragging = false;
    let prevX = 0;
    let prevY = 0;
    let rotY = 0.45;
    let rotX = 0.22;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      rotY += (e.clientX - prevX) * 0.008;
      rotX = Math.max(-0.85, Math.min(0.95, rotX + (e.clientY - prevY) * 0.008));
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };

    const el = renderer.domElement;
    el.style.cursor = 'grab';
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    let animId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const s = stateRef.current;

      // Update cylinder radius
      cylMesh.scale.set(s.cylR, 1, s.cylR);
      ringTop.scale.set(s.cylR, 1, s.cylR);
      ringBot.scale.set(s.cylR, 1, s.cylR);

      // Update deformed ball scales: X = x1, Z = y1, Y = x2
      const sx = s.mode === 'symplectic' ? s.ballR * s.squeeze : s.ballR / s.squeeze;
      const sz = s.mode === 'symplectic' ? s.ballR / s.squeeze : s.ballR / s.squeeze;
      const sy = s.mode === 'symplectic' ? s.ballR : Math.min(2.35, s.ballR * s.squeeze);
      ballMesh.scale.set(sx, sy, sz);
      shadowMesh.scale.set(sx, 1, sz);

      const fits = Math.max(sx, sz) <= s.cylR + 1e-4;
      if (s.mode === 'symplectic') {
        ballMat.color.setHex(fits ? 0x2563eb : 0xe11d48);
        shadowMat.color.setHex(fits ? 0x2563eb : 0xe11d48);
      } else {
        ballMat.color.setHex(0xd97706);
        shadowMat.color.setHex(0xd97706);
      }

      if (!dragging) rotY += 0.0025;
      root.rotation.y = rotY;
      root.rotation.x = rotX + Math.sin(t * 0.5) * 0.02;

      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 720;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animId);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, []);

  return (
    <div>
      <div className="sg-viz-header">
        <div>
          <strong style={{ fontSize: '0.92rem' }}>
            3D Interactive Lab · Gromov Nonsqueezing &amp; Symplectic Rigidity
          </strong>
          <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            Drag to orbit · Compare symplectic shear Ψ ∈ Sp(4) vs. volume-preserving needle Ψ ∈ SL(4, ℝ)
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.35rem' }}>
          <button
            className={`sg-btn sg-btn-sm ${mode === 'symplectic' ? 'sg-btn-primary' : ''}`}
            onClick={() => setMode('symplectic')}
          >
            Symplectic Ψ ∈ Sp(4)
          </button>
          <button
            className={`sg-btn sg-btn-sm ${mode === 'volume' ? 'sg-btn-amber' : ''}`}
            onClick={() => setMode('volume')}
          >
            Volume-Preserving SL(4)
          </button>
        </div>
      </div>

      <div style={{ position: 'relative', background: 'radial-gradient(circle at 50% 35%, var(--bg-subtle), var(--bg-code))' }}>
        <div ref={mountRef} style={{ width: '100%', height: 380 }} />

        {/* Real-time mathematical HUD */}
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            padding: '0.6rem 0.8rem',
            borderRadius: '8px',
            background: 'color-mix(in srgb, var(--bg-elevated) 88%, transparent)',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--border)',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.73rem',
            lineHeight: 1.55,
            pointerEvents: 'none',
          }}
        >
          <div>
            <strong>det(Ψ)</strong> = 1.000 ·{' '}
            <strong style={{ color: mode === 'symplectic' ? 'var(--teal)' : 'var(--amber)' }}>
              {mode === 'symplectic' ? 'Ψ*ω₀ = ω₀ ✓' : 'Ψ*ω₀ ≠ ω₀ ✗'}
            </strong>
          </div>
          <div>
            (x₁, y₁)-shadow area = <strong>{shadowArea.toFixed(2)}</strong> (πr² = {ballArea.toFixed(2)})
          </div>
          <div>
            Cylinder Z⁴(R):{' '}
            <strong style={{ color: fitsInCylinder ? 'var(--teal)' : 'var(--rose)' }}>
              {fitsInCylinder
                ? mode === 'symplectic'
                  ? 'Fits (r ≤ R ✓)'
                  : 'Squeezed into R < r (Non-symplectic!)'
                : 'OBSTRUCTED — protrudes outside Z⁴(R)!'}
            </strong>
          </div>
        </div>
      </div>

      <div className="sg-viz-controls">
        <div className="sg-control-group">
          <label>Ball radius r = {ballR.toFixed(2)}</label>
          <input
            type="range"
            min="0.5"
            max="1.45"
            step="0.05"
            value={ballR}
            onChange={(e) => setBallR(parseFloat(e.target.value))}
          />
        </div>
        <div className="sg-control-group">
          <label>Cylinder R = {cylR.toFixed(2)}</label>
          <input
            type="range"
            min="0.55"
            max="1.5"
            step="0.05"
            value={cylR}
            onChange={(e) => setCylR(parseFloat(e.target.value))}
          />
        </div>
        <div className="sg-control-group">
          <label>Deformation s = {squeeze.toFixed(2)}</label>
          <input
            type="range"
            min="1.0"
            max="2.2"
            step="0.05"
            value={squeeze}
            onChange={(e) => setSqueeze(parseFloat(e.target.value))}
          />
        </div>
      </div>
    </div>
  );
}
