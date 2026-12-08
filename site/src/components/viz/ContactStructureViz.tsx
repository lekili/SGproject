import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export default function ContactStructureViz() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [showReeb, setShowReeb] = useState(true);
  const [showLegendrian, setShowLegendrian] = useState(true);
  const [twistScale, setTwistScale] = useState(1.0);

  const stateRef = useRef({ showReeb, showLegendrian, twistScale });
  stateRef.current = { showReeb, showLegendrian, twistScale };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 720;
    const height = 380;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(4.5, 3.1, 5.2);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 0.78));
    const dir = new THREE.DirectionalLight(0xffffff, 0.9);
    dir.position.set(4, 8, 5);
    scene.add(dir);

    const root = new THREE.Group();
    scene.add(root);

    // Contact plane tiles for ξ_0 = ker(dz - y dx)
    // In Three.js coordinates: X = x, Z = y, Y = z (so vertical is the Reeb direction ∂_z!)
    // At (x, y, z), tangent plane is spanned by (1, 0, y) [in math] = (1, y, 0) [in Three] and (0, 1, 0) [math] = (0, 0, 1) [Three]
    // Normal vector to plane in Three coords: (-y, 1, 0) normalized.
    const tileGeo = new THREE.PlaneGeometry(0.46, 0.46);
    const planes: { mesh: THREE.Mesh; yCoord: number }[] = [];

    for (let ix = -2; ix <= 2; ix++) {
      for (let iy = -3; iy <= 3; iy++) {
        const yVal = iy * 0.62;
        const xVal = ix * 0.82;
        const color = new THREE.Color().setHSL(0.5 + Math.atan(yVal) * 0.12, 0.7, 0.48);
        const mat = new THREE.MeshPhysicalMaterial({
          color,
          transparent: true,
          opacity: 0.56,
          side: THREE.DoubleSide,
          roughness: 0.3,
        });
        const tile = new THREE.Mesh(tileGeo, mat);
        tile.position.set(xVal, 0, yVal);
        root.add(tile);
        planes.push({ mesh: tile, yCoord: yVal });
      }
    }

    // Reeb vector field ∂_z (vertical arrows)
    const reebGroup = new THREE.Group();
    for (let ix = -1; ix <= 1; ix++) {
      for (let iy = -2; iy <= 2; iy++) {
        const arrow = new THREE.ArrowHelper(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(ix * 1.4, -1.1, iy * 0.9),
          2.2,
          0xf59e0b,
          0.22,
          0.12
        );
        reebGroup.add(arrow);
      }
    }
    root.add(reebGroup);

    // Exact Legendrian curve in ker(dz - k*y*dx):
    // Take x(t) = 1.7 sin(t), y(t) = 1.4 cos(t) => x'(t) = 1.7 cos(t)
    // z'(t) = k * y(t) * x'(t) = k * 2.38 * cos²(t) = k * 1.19 * (1 + cos(2t))
    // Wait: for a closed Legendrian curve (zero net z-drift), choose:
    // x(t) = 1.65 sin(t), y(t) = 1.35 sin(2t) => y*x' = 2.2275 * sin(2t)*cos(t) = 1.11375*(sin(3t)+sin(t))
    // Integrating: z(t) = -1.11375 * (cos(3t)/3 + cos(t)) -> closed Legendrian knot/figure-8!
    const legendrianGroup = new THREE.Group();
    const curveMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0x881337,
      emissiveIntensity: 0.35,
      roughness: 0.25,
    });
    let tubeMesh: THREE.Mesh | null = null;
    const bead = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 20, 16),
      new THREE.MeshBasicMaterial({ color: 0xfde047 })
    );
    const tangentTile = new THREE.Mesh(
      new THREE.PlaneGeometry(0.75, 0.75),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
      })
    );
    legendrianGroup.add(bead, tangentTile);
    root.add(legendrianGroup);

    const legendrianPt = (t: number, k: number) => {
      const x = 1.65 * Math.sin(t);
      const y = 1.45 * Math.sin(2 * t);
      const z = k * -1.19625 * (Math.cos(3 * t) / 3 + Math.cos(t));
      return new THREE.Vector3(x, z, y);
    };

    let lastScale = -1;
    const rebuildLegendrian = (k: number) => {
      if (tubeMesh) {
        legendrianGroup.remove(tubeMesh);
        tubeMesh.geometry.dispose();
      }
      const pts: THREE.Vector3[] = [];
      const steps = 160;
      for (let i = 0; i <= steps; i++) {
        pts.push(legendrianPt((i / steps) * Math.PI * 2, k));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      tubeMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 0.048, 12, true), curveMat);
      legendrianGroup.add(tubeMesh);
      lastScale = k;
    };

    let dragging = false;
    let prevX = 0;
    let prevY = 0;
    let rotY = 0.55;
    let rotX = 0.28;

    const el = renderer.domElement;
    el.style.cursor = 'grab';
    const onDown = (e: PointerEvent) => {
      dragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      rotY += (e.clientX - prevX) * 0.008;
      rotX = Math.max(-0.9, Math.min(0.95, rotX + (e.clientY - prevY) * 0.008));
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    let animId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const s = stateRef.current;

      // Orient each contact plane to normal (-k*y, 1, 0)
      const up = new THREE.Vector3(0, 0, 1);
      for (const p of planes) {
        const normal = new THREE.Vector3(-s.twistScale * p.yCoord, 1, 0).normalize();
        p.mesh.quaternion.setFromUnitVectors(up, normal);
      }

      reebGroup.visible = s.showReeb;
      legendrianGroup.visible = s.showLegendrian;

      if (Math.abs(lastScale - s.twistScale) > 1e-4) {
        rebuildLegendrian(s.twistScale);
      }

      // Move Legendrian bead and align its golden contact plane tile
      const pos = legendrianPt(t * 0.75, s.twistScale);
      bead.position.copy(pos);
      tangentTile.position.copy(pos);
      const bNormal = new THREE.Vector3(-s.twistScale * pos.z, 1, 0).normalize();
      tangentTile.quaternion.setFromUnitVectors(up, bNormal);

      if (!dragging) rotY += 0.0022;
      root.rotation.y = rotY;
      root.rotation.x = rotX;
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
            3D Contact Geometry · Standard Contact Plane Field ξ₀ = ker(dz − y dx)
          </strong>
          <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            Drag to orbit · Watch the contact planes twist along y while the Legendrian loop stays everywhere tangent to ξ₀
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem' }}>
          <button
            className={`sg-btn sg-btn-sm ${showLegendrian ? 'sg-btn-primary' : ''}`}
            onClick={() => setShowLegendrian((v) => !v)}
          >
            Legendrian Loop
          </button>
          <button
            className={`sg-btn sg-btn-sm ${showReeb ? 'sg-btn-amber' : ''}`}
            onClick={() => setShowReeb((v) => !v)}
          >
            Reeb Field ∂_z
          </button>
        </div>
      </div>

      <div style={{ background: 'radial-gradient(circle at 50% 40%, var(--bg-subtle), var(--bg-code))' }}>
        <div ref={mountRef} style={{ width: '100%', height: 380 }} />
      </div>

      <div className="sg-viz-controls">
        <div className="sg-control-group">
          <label>Twist parameter k = {twistScale.toFixed(2)} (α = dz − k·y dx)</label>
          <input
            type="range"
            min="0.0"
            max="2.0"
            step="0.05"
            value={twistScale}
            onChange={(e) => setTwistScale(parseFloat(e.target.value))}
          />
        </div>
        <span style={{ color: 'var(--ink-muted)', fontSize: '0.78rem' }}>
          {twistScale === 0
            ? 'k = 0: Integrable foliation dz = 0 (NOT contact!)'
            : 'k > 0: α ∧ dα = k dx∧dy∧dz ≠ 0 (maximally non-integrable)'}
        </span>
      </div>
    </div>
  );
}
