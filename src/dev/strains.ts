import still from './strains.webp';
import * as THREE from 'three';
import { CrowdKind, setCrowdPalette } from '../render3d/crowd2';
import { MutationGear } from '../render3d/infectedDetail';

// Test-only turntable. Render the gameplay rigs with a closer camera, without a second game loop.
export function strains() {
  document.title = 'Infected · Final Transmission';
  document.body.innerHTML = `<style>
    body{display:block;background:#09121b;color:#e5edf6;overflow:auto;touch-action:pan-y}
    #roster{width:min(100%,max(350px,69svh),680px);margin:auto;padding:14px 12px 28px;font:600 clamp(12px,2.8vw,16px) 'Chakra Petch',sans-serif}
    #roster header,#roster footer,#roster nav{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
    #roster h1{margin:0;font:400 clamp(22px,5vw,32px) 'Saira Stencil One';text-transform:uppercase}
    #roster small{color:#97a7ba;letter-spacing:.11em}
    #roster a,#roster button{font:inherit;color:#dbf7fa;border:1px solid #405365;background:#132535;border-radius:6px;padding:8px 12px;text-decoration:none;cursor:pointer;min-height:38px}
    #roster a{background:#6df3df;color:#08161c}
    #roster .strain-stage{position:relative;margin:12px 0;border-block:1px solid #375162;background:repeating-linear-gradient(180deg,#101c29 0%,#192e40 24%,#0a1620 33.33%)}
    #roster canvas{position:static;width:100%;height:auto;display:block;touch-action:none;cursor:grab}
    #roster nav{margin-top:14px;text-transform:uppercase;letter-spacing:.06em;color:#c0cedc}
    #roster nav span{flex:1;text-align:center}
    #roster aside{position:absolute;left:0;right:0;padding:4px 8px;pointer-events:none;border-top:1px solid #375162;display:flex;align-items:center;justify-content:space-between;gap:6px}
    #roster aside b{text-transform:uppercase;font-weight:700}
    #roster aside span{font-size:.91em;color:#c7d3df;text-align:right}
    #roster p{color:#97acbf;line-height:1.45;margin:12px 0}
  </style>
  <main id="roster"><header><div><small>FINAL TRANSMISSION / TEST</small><h1>Infected</h1></div>
  <a href="?playtest=2&mutants&gun=pistol&atk=18">Fight both</a></header>
  <nav><span>Shambler</span><span>Runner</span><span>Brute</span></nav>
  <div class="strain-stage"><canvas></canvas>
  <aside style="top:0;color:#73ead5"><b>A · Outbreak</b><span>Standard horde</span></aside>
  <aside style="top:33.333%;color:#ff75ce"><b>B · Signal Rot</b><span>Pulse speeds up the pack</span></aside>
  <aside style="top:66.667%;color:#ffdb9c"><b>C · Bone Bloom</b><span>Break the plates or dodge</span></aside></div>
  <footer><button id="motion">Pause</button><button id="angle">Game angle</button><button id="reset">Reset view</button></footer>
  <p>Drag across the models to turn them. These are the in-game meshes under studio lighting. Brutes are scaled to fit.</p></main>`;
  const canvas = document.querySelector('canvas')!;
  function showStill() {
    const image = new Image();
    image.src = still;
    image.alt = 'Outbreak, Signal Rot and Bone Bloom variants of the shambler, runner and brute';
    image.style.cssText = 'display:block;width:100%;height:auto;aspect-ratio:6/7';
    canvas.replaceWith(image);
    document.querySelector('#roster footer')?.remove();
    document.querySelector('#roster p')!.textContent =
      '3D is unavailable in this browser. Showing a still of the game models. Fight both opens the encounter in 2D.';
    const link = document.querySelector<HTMLAnchorElement>('#roster a')!;
    link.href = '?playtest=2&mutants&gun=pistol&atk=18&r=2d';
  }
  let gl: THREE.WebGLRenderer;
  try {
    gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  } catch {
    showStill();
    return;
  }
  gl.setSize(864, 1008, false);
  gl.toneMapping = THREE.NeutralToneMapping;
  const cam = new THREE.OrthographicCamera(-108, 108, 126, -126, 1, 2000);
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffeedc, 2.35);
  key.position.set(120, 180, 100);
  const rim = new THREE.DirectionalLight(0x94dcff, 3);
  rim.position.set(-140, 130, -150);
  scene.add(key, rim, new THREE.HemisphereLight(0xfffaff, 0x8794ab, 1.65));
  const gear = new MutationGear(scene);
  setCrowdPalette(true);
  const rigs = ['shambler', 'runner', 'brute'].map((k) => new CrowdKind(k, 3, scene));
  const bruteScale = new THREE.Vector3(0.82, 0.82, 0.82);
  const white = new THREE.Color(1, 1, 1),
    mat = new THREE.Matrix4();
  let frameId = 0,
    t = 0,
    yaw = -1.06,
    steep = false,
    running = true,
    last = 0,
    pos = 0;
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 28),
    new THREE.MeshBasicMaterial({ color: 0x000813, transparent: true, opacity: 0.48, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  const shadows = Array.from({ length: 9 }, () => {
    const s = shadow.clone();
    scene.add(s);
    return s;
  });
  function draw() {
    const angle = ((steep ? 50 : 24) * Math.PI) / 180;
    cam.position.set(0, Math.sin(angle) * 600, Math.cos(angle) * 600);
    cam.lookAt(0, 0, 0);
    gear.begin();
    for (const rig of rigs) rig.begin();
    for (const [row, strain] of ([undefined, 'signal', 'bone'] as const).entries()) {
      for (const [col, rig] of rigs.entries()) {
        const kind = ['shambler', 'runner', 'brute'][col];
        const x = (col - 1) * 72 - (col === 2 ? 4 : 6);
        const z = ((row - 1) * 84 + (steep ? 0 : 6) + (col === 2 ? 23 : 20)) / Math.sin(angle);
        const s = shadows[row * 3 + col];
        s.position.set(x + 3, 0, z);
        s.scale.set(col === 2 ? 26 : 18, col === 2 ? 17 : 11, 1);
        mat.makeRotationY(yaw);
        if (col === 2) mat.scale(bruteScale);
        mat.setPosition(x, 0, z);
        const w = rig.add(mat, t * (col === 2 ? 2.4 : 4) + 0.95, t, 0, 22, white, strain)!;
        if (strain) gear.add(kind, strain, w);
      }
    }
    for (const rig of rigs) rig.end();
    gear.end();
    gl.render(scene, cam);
  }
  function frame(now: number) {
    if (!running) return;
    if (now - last >= 32) {
      t += Math.min(0.05, (now - last) * 0.001);
      last = now;
      draw();
    }
    frameId = requestAnimationFrame(frame);
  }
  canvas.onpointerdown = (e) => {
    pos = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) {
      yaw += (e.clientX - pos) * 0.018;
      pos = e.clientX;
      draw();
    }
  };
  const motion = document.querySelector<HTMLButtonElement>('#motion')!,
    angle = document.querySelector<HTMLButtonElement>('#angle')!;
  motion.onclick = () => {
    running = !running;
    cancelAnimationFrame(frameId);
    motion.textContent = running ? 'Pause' : 'Animate';
    if (running) frameId = requestAnimationFrame(frame);
  };
  angle.onclick = () => {
    steep = !steep;
    angle.textContent = steep ? 'Studio angle' : 'Game angle';
    draw();
  };
  document.querySelector<HTMLButtonElement>('#reset')!.onclick = () => {
    yaw = -1.06;
    steep = false;
    angle.textContent = 'Game angle';
    t = 0;
    draw();
  };
  canvas.addEventListener('webglcontextlost', () => {
    running = false;
    cancelAnimationFrame(frameId);
    showStill();
  }, { once: true });
  frameId = requestAnimationFrame(frame);
}
