import * as THREE from 'three';
import { Part, detailed } from './kit3d';
import { blob } from './sculpt';
import { MAX_MUTANTS, type Strain } from '../sim/mutations';

type V3 = [number, number, number];
const pink = '#ff197d',
  blood = '#752327',
  ox = '#451725',
  ivory = '#fae3b9',
  ink = '#180e20',
  steel = '#374054';
// Curved tapered tusk, or a claw, built from two 5-sided rings
function hook(p: Part, start: V3, mid: V3, end: V3, w: number, col = ivory) {
  const a = new THREE.Vector3(...start),
    b = new THREE.Vector3(...mid),
    c = new THREE.Vector3(...end),
    axis = c.clone().sub(a).normalize();
  const u = new THREE.Vector3(0, 0, 1);
  if (Math.abs(axis.z) > 0.9) u.set(1, 0, 0);
  u.cross(axis).normalize();
  const v = axis.clone().cross(u);
  const buf = [];
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 5; i++) {
      let t = (i * 2 * Math.PI) / 5,
        s = w * (j ? 0.57 : 1);
      buf.push(
        ...(j ? b : a)
          .clone()
          .addScaledVector(u, Math.cos(t) * s)
          .addScaledVector(v, Math.sin(t) * s)
          .toArray(),
      );
    }
  buf.push(...end);
  const idx = [];
  for (let i = 0; i < 5; i++) {
    const k = (i + 1) % 5;
    idx.push(i, k, i + 5, k, k + 5, i + 5, i + 5, k + 5, 10);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const f = g.toNonIndexed(),
    n = f.attributes.position.count;
  const cc = new THREE.Color(col),
    rgb = [],
    dim = [];
  for (let i of idx) {
    rgb.push(...cc.toArray());
    dim.push(i < 5 ? 0.43 : i < 10 ? 0.9 : 1.2);
  }
  f.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  f.setAttribute('shade', new THREE.Float32BufferAttribute(dim, 1));
  f.setAttribute('slot', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  p.list.push(f);
}
export function head(r: number, opts: { hood?: boolean } = {}) {
  // Spend the face budget on silhouette and contrast. Reduce tessellation on small details.
  return detailed(0.7, () => skull(r, !!opts.hood));
}

function skull(r: number, hood: boolean) {
  const p = new Part(),
    skin = '$skin',
    dark = '$skinD';
  // The flat side of the skull faces +X. The brow and cheekbones frame the eye sockets.
  blob(p, {
    s: [0.94, 0.98, 0.9],
    at: [-0.06, 0.04, 0],
    seg: [12, 8],
    deform(v) {
      if (v.y < -0.1) v.z *= 1 + 0.38 * (v.y + 0.1);
      if (v.x > 0.55) {
        v.x = 0.55 + 0.64 * (v.x - 0.55);
        if (v.y < 0) v.x -= 0.15;
      }
      v.x -= Math.max(0, v.y) * 0.09;
    },
    paint(q) {
      return {
        col: q.y < -0.29 ? dark : skin,
        shade: 0.61 + 0.36 * q.y + 0.13 * Math.sin(q.z * 12 + q.x * 6) + 0.12 * Math.cos(q.x * 13),
      };
    },
  });
  for (const s of [-1, 1]) {
    p.ball(0.17, 0.25, 0.14, dark, [-0.06, -0.04, s * 0.83], [-s * 0.3, 0, 0], 5);
    p.ball(0.18, 0.238, 0.31, ink, [0.648, 0.031, 0.323 * s], [-s * 0.32, -s * 0.4, 0], 6);
    p.ball(0.083, 0.085, 0.153, pink, [0.809, 0.026, 0.332 * s], [-s * 0.38, -s * 0.4, 0], 5);
    p.ball(0.195, 0.14, 0.409, skin, [0.676, 0.246, s * 0.347], [-s * 0.37, -s * 0.36, 0.04], 6);
    p.ball(0.185, 0.14, 0.246, skin, [0.605, -0.198, s * 0.469], [s * 0.5, -s * 0.49, 0.24], 5);
    p.ball(0.118, 0.24, 0.1, dark, [0.77, -0.168, s * 0.074], [-s * 0.3, 0, 0], 5);
    p.ball(0.064, 0.105, 0.049, ink, [0.866, -0.232, s * 0.082], [-s * 0.25, 0, 0], 4);
  }
  p.ball(0.322, 0.44, 0.5, ox, [0.38, -0.558, 0], undefined, 7);
  p.ball(0.144, 0.32, 0.412, ink, [0.61, -0.54, 0], undefined, 6);
  p.ball(0.25, 0.18, 0.427, dark, [0.423, -0.818, 0], [0.1, 0, 0.15], 6);
  for (let i = -2; i <= 2; i++) {
    let z = i * 0.142,
      x = 0.764 - z * z;
    p.cone(0.079, i % 2 ? 0.13 : 0.199, ivory, [x, -0.395, z], [0, 0, 3.04], 4);
    if (i !== 1) p.cone(0.073, 0.145, ivory, [x - 0.06, -0.689, z], [0, 0, -0.1], 4);
  }
  if (hood) {
    blob(p, {
      s: [1.17, 1.17, 1.08],
      at: [-0.15, 0.08, 0],
      seg: [14, 10],
      deform(q) {
        if (q.x > 0.36) q.x = 0.36 + (0.12 + 0.68 * Math.max(0, q.y)) * (q.x - 0.36);
        q.x += 0.31 * q.y;
        q.y += 0.1 * Math.max(0, -q.x);
      },
      paint(q) {
        return {
          col: q.x > 0.69 && q.y < 0.42 ? ox : Math.abs(q.z) < 0.125 && q.y > 0 ? '#fff2d0' : '$shirt',
          shade: 0.8 + 0.19 * Math.sin(q.z * 12) + q.y * 0.18,
        };
      },
    });
  } else {
    p.ball(0.323, 0.038, 0.075, blood, [0.048, 0.995, -0.049], [0.09, 0.92, -0.2], 5);
    p.ball(0.191, 0.044, 0.037, ox, [0.057, 1, -0.025], [0, -0.28, -0.19], 4);
  }

  for (let g of p.list) g.scale(r, r, r);
  return p;
}

// Attachments are separate from the common rig, so their geometry is only submitted
// for living mutants. All three body types share the same normalized crown and mantle.
function crown(style: Strain) {
  const p = new Part();
  if (style === 'signal') {
    p.box(0.57, 0.6, 0.26, steel, [0.05, 0.47, -0.766], [0.6, 0.1, 0.4]);
    for (let j = -1; j <= 1; j++) {
      let x = 0.066 + j * 0.223,
        y = 0.84 - 0.14 * j,
        z = -(0.93 + 0.067 * j);
      p.box(0.16, 1.03, 0.21, steel, [x, y, z], [-0.42 - j * 0.19, 0, 0.3 - j * 0.12]);
      p.box(0.096, 0.62, 0.07, pink, [x + 0.01, y + 0.045, z + 0.112], [-0.42 - j * 0.19, 0, 0.3 - j * 0.12]);
    }
    {
      for (let [x, y, z, ang, tilt, len] of [
        [0.02, 1, 0.22, 0.8, -0.15, 0.48],
        [0.31, 0.923, 0.151, -1.13, -0.38, 0.41],
        [0.545, 0.768, 0.245, 0.7, -0.66, 0.42],
        [-0.295, 0.993, 0.21, -0.85, 0.16, 0.42],
        [0.231, 0.97, -0.071, 0.43, -0.28, 0.44],
      ])
        p.box(len, 0.045, 0.055, pink, [x, y, z], [0, ang, tilt]);
    }
  }
  if (style === 'bone') {
    for (let j = 0; j < 3; j++) {
      let x = 0.35 - 0.43 * j,
        y = 0.76 - 0.06 * Math.abs(j - 1),
        z = -0.33 - 0.17 * j;
      p.ball(0.34, 0.262, 0.35, blood, [x, y - 0.1, z], undefined, 5);
      hook(p, [x, y, z], [x - 0.19, y + 0.278, z - 0.2], [x - 0.52, y + 0.34, z - 0.48], 0.267);
    }
  }

  return p;
}

function mantle(style: Strain) {
  const p = new Part();
  if (style === 'bone') {
    for (let i = -1; i <= 1; i++) {
      p.ball(0.39, 0.31, 0.31, blood, [-0.32, 0.06, 0.49 * i], undefined, 5);
      hook(p, [-0.3, 0.12, 0.5 * i], [-0.58, 0.43, 0.62 * i], [-1, 0.53, 0.78 * i], 0.24);
    }
  } else {
    p.box(0.43, 0.22, 1.28, steel, [-0.4, 0.13, 0], [0, 0, 0.44]);
    for (let i = -1; i <= 1; i++) p.box(0.34, 0.066, 0.15, pink, [-0.47, 0.235, i * 0.29], [0, 0, 0.44]);
  }
  return p;
}

function gauntlet(style: Strain) {
  const p = new Part();
  if (style === 'bone') {
    for (let i = -1; i <= 1; i++) hook(p, [5, -18, i * 4], [10, -22, i * 4.3], [10, -28, i * 4.7], 2.5);
  } else {
    p.box(5, 12, 15, steel, [7, -15, 0], [0, 0, 0.15]);
    for (let i = -1; i <= 1; i++) p.box(1, 8, 1.8, pink, [9.6, -15, i * 4], [0, 0, 0.15]);
  }
  return p;
}

export class MutationGear {
  private parts = new Map<(s: Strain) => Part, Partial<Record<Strain, THREE.InstancedMesh>>>();
  private meshes: THREE.InstancedMesh[] = [];
  private transform = new THREE.Matrix4();
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
  constructor(private scene: THREE.Scene) {}
  begin() {
    for (const mesh of this.meshes) mesh.count = 0;
  }
  private attach(make: (s: Strain) => Part, strain: Strain, joint: THREE.Matrix4, scale: number, y = 0) {
    let group = this.parts.get(make);
    if (!group) {
      group = {};
      this.parts.set(make, group);
    }
    let mesh = group[strain];
    if (!mesh) {
      const geo = make(strain).build();
      const { color, shade } = geo.attributes;
      for (let i = 0; i < color.count; i++) {
        const k = color.getX(i) > 0.99 && color.getY(i) < 0.02 ? 3 : shade.getX(i);
        color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
      }
      mesh = new THREE.InstancedMesh(geo, this.mat, MAX_MUTANTS);
      mesh.count = 0;
      mesh.frustumCulled = false;
      group[strain] = mesh;
      this.meshes.push(mesh);
      this.scene.add(mesh);
    }
    this.transform.makeScale(scale, scale, scale).setPosition(0, y, 0).premultiply(joint);
    mesh.setMatrixAt(mesh.count++, this.transform);
  }
  add(kind: string, strain: Strain, w: THREE.Matrix4[]) {
    const brute = kind === 'brute',
      runner = kind === 'runner';
    this.attach(crown, strain, w[3], brute ? 7.5 : runner ? 9.45 : 8.3);
    this.attach(mantle, strain, w[2], brute ? 16 : 10, brute ? 35 : runner ? 17 : 19);
    if (brute) this.attach(gauntlet, strain, w[7], 1);
  }
  end() {
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
