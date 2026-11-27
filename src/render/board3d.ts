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
 * Orbitable 3D model of the board, 1 scene unit = 1 mm at a 60 cm board.
 * Built the way the old app did it, because its previews matched real
 * builds: every string is a real tube at the thread's diameter, 70% opaque,
 * at every zoom level (the GPU's anti-aliasing blends threads thinner than a
 * pixel), and the camera can go right up to the board (no zoom or tilt
 * limits, 0.1 unit near plane).
 *
 * Geometry is rebuilt only when the design changes; stepping through the
 * build just changes how many strings are drawn.
 */
export class Board3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
  private controls: OrbitControls;
  private group = new THREE.Group();
  private tubes?: THREE.InstancedMesh;
  private key = '';
  private seqRef?: number[];
  private running = false;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = 'board-canvas';
    host.append(this.renderer.domElement);

    this.camera.position.set(0, 400, 600);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(200, 500, 300);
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
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
  }

  update(p: Board3DProps) {
    const s = p.settings;
    const key = [s.shape, s.nails, s.boardCm, s.threadMm, s.darkBoard, s.startDeg].join();
    if (key !== this.key || p.seq !== this.seqRef) {
      this.key = key;
      this.seqRef = p.seq;
      this.rebuild(p);
    }
    const n = Math.max(0, Math.min(p.upto, p.seq.length - 1));
    if (this.tubes) this.tubes.count = n;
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
    this.tubes = undefined;

    const SIZE = 600; // scene units across the nail ring
    const mm = SIZE / (s.boardCm * 10); // scene units per millimetre
    const rim = SIZE * 0.04;
    const thick = 18 * mm;
    const round = s.shape === 'circle';
    const threadColor = s.darkBoard ? 0xf4f1ea : 0x16161a;

    const boardGeo = round
      ? new THREE.CylinderGeometry(SIZE / 2 + rim, SIZE / 2 + rim, thick, 128)
      : new THREE.BoxGeometry(SIZE + rim * 2, thick, SIZE + rim * 2);
    const board = new THREE.Mesh(
      boardGeo,
      new THREE.MeshStandardMaterial({ color: s.darkBoard ? 0x1a1a1a : 0xf7f6f3, roughness: 0.9 }),
    );
    board.position.y = -thick / 2;
    this.group.add(board);

    // Heights: each wrap on a nail sits one thread diameter above the last.
    const base = 2 * mm;
    const lift = s.threadMm * mm;
    const layers = new Uint32Array(nails.length);
    const ends = new Float32Array(Math.max(0, seq.length - 1) * 6);
    for (let i = 1; i < seq.length; i++) {
      const a = nails[seq[i - 1]];
      const b = nails[seq[i]];
      if (!a || !b) continue;
      const ha = base + layers[seq[i - 1]]++ * lift;
      const hb = base + layers[seq[i]]++ * lift;
      ends.set([(a.x - 0.5) * SIZE, ha, (a.y - 0.5) * SIZE, (b.x - 0.5) * SIZE, hb, (b.y - 0.5) * SIZE], (i - 1) * 6);
    }

    // Nails tall enough for the busiest one's stack.
    const top = base + Math.max(0, ...layers) * lift;
    const nailH = Math.max(20 * mm, top + 3 * mm);
    // Orbit around the middle of the thread layer, so zooming in goes into
    // the strings instead of down to the bare board beneath them.
    const mid = (base + top) / 2;
    const dy = mid - this.controls.target.y;
    this.controls.target.y += dy;
    this.camera.position.y += dy;
    const nailR = 0.9 * mm;
    const nailMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(nailR, nailR, nailH, 12),
      new THREE.MeshStandardMaterial({ color: 0xb8b8bc, metalness: 0.8, roughness: 0.35 }),
      nails.length,
    );
    const m = new THREE.Matrix4();
    nails.forEach((n, i) => {
      m.makeTranslation((n.x - 0.5) * SIZE, nailH / 2, (n.y - 0.5) * SIZE);
      nailMesh.setMatrixAt(i, m);
    });
    this.group.add(nailMesh);

    if (seq.length < 2) return;
    const count = seq.length - 1;

    // One tube per string at the real thread diameter, like the old app.
    const r = (s.threadMm * mm) / 2;
    const tubeGeo = new THREE.CylinderGeometry(r, r, 1, 5);
    tubeGeo.rotateX(Math.PI / 2); // length along z, so lookAt aims it
    this.tubes = new THREE.InstancedMesh(
      tubeGeo,
      new THREE.MeshPhongMaterial({ color: threadColor, transparent: true, opacity: 0.7 }),
      count,
    );
    const dummy = new THREE.Object3D();
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      p0.fromArray(ends, i * 6);
      p1.fromArray(ends, i * 6 + 3);
      dummy.position.copy(p0).add(p1).multiplyScalar(0.5);
      dummy.scale.set(1, 1, p0.distanceTo(p1));
      dummy.lookAt(p1);
      dummy.updateMatrix();
      this.tubes.setMatrixAt(i, dummy.matrix);
    }
    this.tubes.instanceMatrix.needsUpdate = true;
    this.group.add(this.tubes);
  }

  dispose() {
    this.stop();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
