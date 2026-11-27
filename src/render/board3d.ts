import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Nail } from '../geometry';
import type { Settings } from '../store';

export interface Board3DProps {
  settings: Settings;
  nails: Nail[];
  seq: number[];
  upto: number;
}

/**
 * Orbitable 3D model of the board. Every string sits a little higher on each
 * nail than the one before it, so you can see the thread stacking up.
 * Geometry is rebuilt only when the design changes; stepping through the
 * build just changes the draw range.
 */
export class Board3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
  private controls: OrbitControls;
  private group = new THREE.Group();
  private strings?: THREE.LineSegments;
  /** Thread width in scene units, for the per-frame opacity. */
  private threadUnits = 0.12;
  private key = '';
  private seqRef?: number[];
  private running = false;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = 'board-canvas';
    host.append(this.renderer.domElement);

    this.camera.position.set(0, 980, 500);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 200;
    this.controls.maxDistance = 2200;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(300, 700, 400);
    this.scene.add(sun, this.group);

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.resize();
    const loop = () => {
      if (!this.running) return;
      this.controls.update();
      this.fitThreadOpacity();
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
  }

  /**
   * WebGL lines are always one device pixel wide, so a thread thinner than a
   * pixel is shown as a fainter line: opacity = thread width in pixels, the
   * same rule as the 2D view. Recomputed as the camera zooms.
   */
  private fitThreadOpacity() {
    if (!this.strings) return;
    const h = this.renderer.domElement.height; // device pixels
    const dist = this.camera.position.distanceTo(this.controls.target);
    const pxPerUnit = h / 2 / (Math.tan((this.camera.fov * Math.PI) / 360) * dist);
    const px = this.threadUnits * pxPerUnit;
    const mat = this.strings.material as THREE.LineBasicMaterial;
    mat.opacity = px >= 1 ? 0.92 : Math.max(0.03, px * 0.92);
  }

  update(p: Board3DProps) {
    const s = p.settings;
    const key = [s.shape, s.nails, s.boardCm, s.threadMm, s.darkBoard, s.startDeg].join();
    if (key !== this.key || p.seq !== this.seqRef) {
      this.key = key;
      this.seqRef = p.seq;
      this.rebuild(p);
    }
    if (this.strings) this.strings.geometry.setDrawRange(0, Math.max(0, Math.min(p.upto, p.seq.length - 1)) * 2);
  }

  private rebuild({ settings: s, nails, seq }: Board3DProps) {
    for (const o of [...this.group.children]) {
      this.group.remove(o);
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        m.geometry?.dispose();
        (Array.isArray(m.material) ? m.material : [m.material]).forEach((mat) => mat?.dispose());
      });
    }
    this.strings = undefined;

    const SIZE = 600; // scene units across the nail ring
    const mm = SIZE / (s.boardCm * 10); // scene units per millimetre
    this.threadUnits = s.threadMm * mm;
    const rim = SIZE * 0.04;
    const thick = 18 * mm;
    const round = s.shape === 'circle';

    const boardGeo = round
      ? new THREE.CylinderGeometry(SIZE / 2 + rim, SIZE / 2 + rim, thick, 128)
      : new THREE.BoxGeometry(SIZE + rim * 2, thick, SIZE + rim * 2);
    const board = new THREE.Mesh(
      boardGeo,
      new THREE.MeshStandardMaterial({ color: s.darkBoard ? 0x1a1a1a : 0xf7f6f3, roughness: 0.9 }),
    );
    board.position.y = -thick / 2;
    this.group.add(board);

    const nailH = Math.max(10, 20 * mm);
    const nailGeo = new THREE.CylinderGeometry(Math.max(0.8, 0.9 * mm), Math.max(0.8, 0.9 * mm), nailH, 10);
    const nailMesh = new THREE.InstancedMesh(
      nailGeo,
      new THREE.MeshStandardMaterial({ color: 0xb8b8bc, metalness: 0.8, roughness: 0.35 }),
      nails.length,
    );
    const m = new THREE.Matrix4();
    nails.forEach((n, i) => {
      m.makeTranslation((n.x - 0.5) * SIZE, nailH / 2, (n.y - 0.5) * SIZE);
      nailMesh.setMatrixAt(i, m);
    });
    this.group.add(nailMesh);

    if (seq.length > 1) {
      const lift = Math.max(0.05, s.threadMm * mm); // each wrap sits one thread higher
      const base = 1.5;
      const layers = new Uint32Array(nails.length);
      const pos = new Float32Array((seq.length - 1) * 6);
      for (let i = 1; i < seq.length; i++) {
        const a = nails[seq[i - 1]];
        const b = nails[seq[i]];
        if (!a || !b) continue;
        const ha = Math.min(nailH - 1, base + layers[seq[i - 1]]++ * lift);
        const hb = Math.min(nailH - 1, base + layers[seq[i]]++ * lift);
        pos.set([(a.x - 0.5) * SIZE, ha, (a.y - 0.5) * SIZE, (b.x - 0.5) * SIZE, hb, (b.y - 0.5) * SIZE], (i - 1) * 6);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.strings = new THREE.LineSegments(
        geo,
        // Opacity is set every frame from the thread's on-screen width
        // (fitThreadOpacity). depthWrite off so crossing strings all blend
        // instead of hiding each other.
        new THREE.LineBasicMaterial({ color: s.darkBoard ? 0xf4f1ea : 0x16161a, transparent: true, opacity: 0.2, depthWrite: false }),
      );
      this.group.add(this.strings);
    }
  }

  dispose() {
    this.stop();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
