import { INK, ao, ball, glow, limb, line, mat, paint, taper, type C } from './kit';

export interface HeroPose {
  t: number;
  moving: boolean;
  aim: number; // world angle the blaster points at
  /** Which gun is in hand (default: the Pulse Pistol). */
  gun?: string;
  /** 1 = facing right, -1 = left. Defaults to whichever side the aim points. */
  facing?: number;
}

/** On-screen height of the courier in world units, and where the feet sit relative to the sim position. */
export const HERO_H = 52;
export const HERO_FOOT = 13;
/** How much higher the torso sits than the original chibi rig (the legs are this much longer). */
const UPPER_LIFT = 9;

const BOOT = mat('#24262c', '#0c0d10', '#4a4e58', null);
const GLOVE = mat('#30343d', '#14161b', '#5a606c', null);
const GUN = mat('#5a6478', '#1f2430', '#8e9ab0', null);
const GUN_DARK = mat('#2c323f', '#12151c', '#4a5263', null);
const OLIVE = mat('#4b5a3a', '#262e1c', '#748558', null);
const FUEL = mat('#9a3b14', '#4a1a08', '#d0602a', null);

/** A playable character's look: the courier rig recoloured, plus a chest emblem and helmet trim. */
export interface HeroSkin {
  jacket: [string, string, string];
  jacketBack: [string, string, string];
  collar: [string, string, string];
  pants: [string, string, string];
  helmet: [string, string, string];
  pack: [string, string, string];
  accent: string; // boot stripe, helmet crest
  glow: string; // visor + antenna light
  visorDark: string;
  zip: string;
  tape: boolean; // reflective chest tape
  emblem: 'none' | 'cross' | 'bolt' | 'chevron' | 'shield';
}

export const SKINS: Record<string, HeroSkin> = {
  courier: {
    jacket: ['#ff8a2a', '#b2400a', '#ffc27a'], jacketBack: ['#d9661a', '#8a2f06', '#f29a4a'], collar: ['#e0661a', '#8a2f06', '#ff9a4a'],
    pants: ['#2f3850', '#161b28', '#4a5674'], helmet: ['#eef2f7', '#7d8a9c', '#ffffff'], pack: ['#4b5568', '#20252f', '#7a869c'],
    accent: '#ff7a1a', glow: '#5ef2ff', visorDark: '#0a6f8a', zip: '#7a2c06', tape: true, emblem: 'none',
  },
  medic: {
    jacket: ['#eef3f4', '#8ea2a8', '#ffffff'], jacketBack: ['#c9d4d7', '#6e8186', '#eef3f4'], collar: ['#2fbfa8', '#0e5e52', '#7fe8d6'],
    pants: ['#2a4a52', '#10222a', '#3f6a74'], helmet: ['#ffffff', '#93a4ae', '#ffffff'], pack: ['#3f6a74', '#162a30', '#6a96a0'],
    accent: '#ff3b5c', glow: '#7dffcf', visorDark: '#0a7a5a', zip: '#5a6e74', tape: false, emblem: 'cross',
  },
  rigger: {
    jacket: ['#ffcf2a', '#a07a00', '#fff09a'], jacketBack: ['#d9a81a', '#7a5a00', '#f2d24a'], collar: ['#2a2d35', '#0c0d10', '#4a4e58'],
    pants: ['#2b2d33', '#111215', '#45484f'], helmet: ['#3a3d44', '#15161a', '#6a6e78'], pack: ['#5a5e68', '#22252c', '#8a8e98'],
    accent: '#1d1d1d', glow: '#9dd8ff', visorDark: '#1a4a8a', zip: '#3a2c00', tape: false, emblem: 'bolt',
  },
  ranger: {
    jacket: ['#2b3a5a', '#101828', '#4a5e88'], jacketBack: ['#22304c', '#0c121e', '#3a4a6c'], collar: ['#1a2236', '#080b12', '#34405c'],
    pants: ['#1c2232', '#0a0d14', '#323c54'], helmet: ['#3c465c', '#141924', '#6e7a94'], pack: ['#2a3246', '#0e121a', '#4a5670'],
    accent: '#ff3b5c', glow: '#ff4f6e', visorDark: '#7a0a1e', zip: '#0a0d14', tape: false, emblem: 'chevron',
  },
  vanguard: {
    jacket: ['#5a7a3a', '#22320e', '#8eae6a'], jacketBack: ['#4a6a2e', '#1a280a', '#7a9a5a'], collar: ['#3a4a2a', '#141c0a', '#5e7246'],
    pants: ['#3a4030', '#161a10', '#5a624a'], helmet: ['#7a8a6a', '#2e3626', '#aebc9c'], pack: ['#4a5440', '#1a2014', '#74806a'],
    accent: '#ffcf2a', glow: '#ffd34d', visorDark: '#8a5a00', zip: '#1a280a', tape: true, emblem: 'shield',
  },
  marksman: {
    jacket: ['#3a4a3c', '#141c16', '#62786a'], jacketBack: ['#2e3c30', '#0e140f', '#506456'], collar: ['#222b24', '#0a0e0b', '#3c493f'],
    pants: ['#2a2f2a', '#0f120f', '#464e46'], helmet: ['#4a5a4c', '#18201a', '#7c9080'], pack: ['#343c34', '#12160f', '#586258'],
    accent: '#b6ff3b', glow: '#b6ff3b', visorDark: '#3a6a0a', zip: '#0e140f', tape: false, emblem: 'chevron',
  },
  demo: {
    jacket: ['#c9421c', '#6a1a06', '#ff8a5a'], jacketBack: ['#a63414', '#561404', '#e0683a'], collar: ['#2a2a2e', '#0c0c0e', '#4a4a50'],
    pants: ['#3a3226', '#161208', '#5a4e3a'], helmet: ['#d8d2c4', '#7a7466', '#f4eee0'], pack: ['#5a2a1a', '#220e06', '#8a4a30'],
    accent: '#ffd34d', glow: '#ffb02a', visorDark: '#8a4a00', zip: '#3a0e02', tape: true, emblem: 'bolt',
  },
  tinker: {
    jacket: ['#7a4fd0', '#33186a', '#b898ff'], jacketBack: ['#6340b0', '#281458', '#9c80e8'], collar: ['#2e2646', '#100c1c', '#4e4272'],
    pants: ['#2a2640', '#0e0c1a', '#443e66'], helmet: ['#e4def4', '#8a82a6', '#ffffff'], pack: ['#4a3e72', '#1a1430', '#7a6cb0'],
    accent: '#5ef2ff', glow: '#5ef2ff', visorDark: '#0a5a7a', zip: '#1a1430', tape: true, emblem: 'cross',
  },
  reaper: {
    jacket: ['#262a36', '#0a0b10', '#464e64'], jacketBack: ['#1e212c', '#07080c', '#383e52'], collar: ['#7a1a2a', '#2e060c', '#c03a52'],
    pants: ['#1a1c24', '#07080b', '#303444'], helmet: ['#14161e', '#050608', '#3a3e50'], pack: ['#2a2e3a', '#0c0d12', '#4a5068'],
    accent: '#ff3b5c', glow: '#ff3b5c', visorDark: '#8a0a24', zip: '#050608', tape: false, emblem: 'none',
  },
  titan: {
    jacket: ['#8a8f9c', '#3a3e4a', '#c4c9d6'], jacketBack: ['#70758a', '#2e323e', '#a6abb8'], collar: ['#ffcf2a', '#8a6a00', '#fff09a'],
    pants: ['#3a3e4a', '#16181e', '#5a5e6c'], helmet: ['#a8adba', '#4a4e5a', '#dde1ea'], pack: ['#565a68', '#1e2028', '#80849a'],
    accent: '#ffcf2a', glow: '#ffffff', visorDark: '#4a4e5a', zip: '#2e323e', tape: true, emblem: 'shield',
  },
};

let SKIN = SKINS.courier;
let PANTS = mat(...SKIN.pants);
let PANTS_BACK = mat(...SKIN.pants);
let JACKET = mat(...SKIN.jacket);
let JACKET_BACK = mat(...SKIN.jacketBack);
let PACK = mat(...SKIN.pack);
let HELMET = mat(...SKIN.helmet);

/** Switch the look used by every drawHero() call (game, lobby, avatar). */
export function setHeroSkin(id: string) {
  SKIN = SKINS[id] ?? SKINS.courier;
  PANTS = mat(...SKIN.pants);
  PANTS_BACK = mat(SKIN.pants[1] === SKIN.pants[0] ? SKIN.pants[0] : shade(SKIN.pants[0]), SKIN.pants[1], SKIN.pants[0]);
  JACKET = mat(...SKIN.jacket);
  JACKET_BACK = mat(...SKIN.jacketBack);
  PACK = mat(...SKIN.pack);
  HELMET = mat(...SKIN.helmet);
}
function shade(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * 0.82);
  return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
setHeroSkin('courier');

/** The skin currently used by drawHero (the 3D renderer rebuilds its model when this changes). */
export const currentHeroSkin = () => SKIN;

/**
 * The courier. Design space: 100 units tall, feet at y=0, facing +x. The blaster arm is drawn in
 * a separate pass rotated toward the auto-aim target so the gun always points where shots go.
 */
export function drawHero(ctx: C, pose: HeroPose) {
  const facing = pose.facing ?? (Math.cos(pose.aim) < 0 ? -1 : 1);
  const ph = pose.moving ? pose.t * 11 : 0;
  const s = Math.sin(ph);
  const bob = pose.moving ? -Math.abs(Math.cos(ph)) * 2.6 : Math.sin(pose.t * 2.4) * 0.9;
  const lean = pose.moving ? 0.07 : 0;
  const k = HERO_H / 100;

  ctx.save();
  ctx.translate(0, HERO_FOOT);
  ctx.scale(k * facing, k);

  // ---- legs (back leg first, darker)
  const step = pose.moving ? 1 : 0;
  const legs = (side: -1 | 1, m: typeof PANTS) => {
    const sw = s * side * step;
    const hipX = side * 3.5;
    const kneeX = hipX + sw * 8;
    const kneeY = -20 + Math.max(0, -sw) * 3;
    const footX = hipX + sw * 10;
    const footY = -3 + Math.max(0, -sw) * -3.5;
    limb(ctx, hipX, -38 + bob, kneeX, kneeY + bob * 0.4, footX, footY, [6, 5, 4.3], m);
    // knee pad
    ball(ctx, kneeX + 1.5, kneeY + bob * 0.4, 3.4, 3, mat('#59647c', '#2a3140', '#8592ad', null, 2));
    // boot
    paint(
      ctx,
      (c) => {
        c.roundRect(footX - 5, footY - 6, 13, 7.5, [3, 5, 2, 2]);
      },
      BOOT,
      footX - 5,
      footY - 6,
      13,
      7.5,
    );
    ctx.fillStyle = SKIN.accent;
    ctx.fillRect(footX - 4, footY - 0.3, 11, 1.5);
  };
  legs(-1, PANTS_BACK);

  ctx.save();
  ctx.translate(0, bob);
  ctx.rotate(lean);
  ctx.translate(0, -UPPER_LIFT); // longer legs: the upper body sits higher

  // ---- backpack + antenna (behind the torso)
  paint(ctx, (c) => c.roundRect(-25, -68, 14, 34, 4), PACK, -25, -68, 14, 34);
  ctx.fillStyle = '#1b2029';
  ctx.fillRect(-23, -60, 9, 3);
  ctx.fillRect(-23, -52, 9, 3);
  ctx.save();
  ctx.shadowColor = SKIN.glow;
  ctx.shadowBlur = 6;
  ctx.fillStyle = SKIN.glow;
  ctx.fillRect(-23, -44, 3, 7);
  ctx.restore();
  line(ctx, [-21, -68, -25, -86, -27, -110], 2.4, '#8e9ab0');
  line(ctx, [-21, -68, -25, -86, -27, -110], 0.9, '#cfd6e2');
  const blink = 0.6 + 0.4 * Math.sin(pose.t * 6);
  glow(ctx, -27, -111, 2.4 + blink, SKIN.glow);
  // cable from pack to helmet
  line(ctx, [-12, -62, -6, -66, -4, -70], 2.2, '#1b2029');

  // ---- back arm (swings)
  const asw = pose.moving ? -s * 6 : Math.sin(pose.t * 2.4) * 1;
  limb(ctx, -12, -58, -14 + asw * 0.6, -45, -11 + asw, -33, [4.6, 3.9, 3.5], JACKET_BACK);
  ball(ctx, -11 + asw, -32, 3.9, 3.6, GLOVE);

  // ---- torso
  const torso = (c: C) => {
    c.moveTo(-10, -33);
    c.quadraticCurveTo(-12, -47, -17, -59);
    c.quadraticCurveTo(0, -66, 17, -59);
    c.quadraticCurveTo(12, -46, 10, -33);
    c.quadraticCurveTo(0, -30, -10, -33);
    c.closePath();
  };
  paint(ctx, torso, JACKET, -17, -64, 34, 36);
  // reflective tape, clipped to the jacket
  ctx.save();
  ctx.beginPath();
  torso(ctx);
  ctx.clip();
  if (SKIN.tape) {
  const tape = ctx.createLinearGradient(-16, -46, 16, -41);
  tape.addColorStop(0, '#f4f8fb');
  tape.addColorStop(0.5, '#c8dce4');
  tape.addColorStop(0.55, '#ffffff');
  tape.addColorStop(1, '#9fb4bf');
  ctx.fillStyle = tape;
  ctx.fillRect(-18, -46, 36, 5);
  ctx.fillStyle = 'rgba(94,242,255,0.35)';
  ctx.fillRect(-18, -46, 36, 1.4);
  }
  // shading under the chest
  ctx.fillStyle = 'rgba(80,20,0,0.18)';
  ctx.fillRect(-18, -38, 36, 8);
  ctx.restore();
  if (SKIN.tape) {
    line(ctx, [-18, -46, 18, -46], 1.2, INK, 0.6);
    line(ctx, [-18, -41, 18, -41], 1.2, INK, 0.6);
  }
  // zipper
  line(ctx, [3, -59, 4, -33], 1.4, SKIN.zip);
  emblem(ctx, SKIN);
  // belt + pouches
  paint(ctx, (c) => c.roundRect(-11, -35, 22, 4.5, 2), mat('#4a3626', '#22170e', '#6e5440', null, 2), -11, -35, 22, 4.5);
  paint(ctx, (c) => c.roundRect(-11, -36, 6, 7, 2), mat('#5a4632', '#2a1e12', '#806650', null, 2), -11, -36, 6, 7);
  paint(ctx, (c) => c.roundRect(5, -36, 6, 7, 2), mat('#5a4632', '#2a1e12', '#806650', null, 2), 5, -36, 6, 7);
  ctx.fillStyle = '#c9a66b';
  ctx.fillRect(-1, -34.5, 3, 4);
  // collar
  paint(
    ctx,
    (c) => {
      c.moveTo(-11, -60);
      c.quadraticCurveTo(0, -55, 11, -60);
      c.lineTo(10, -65);
      c.quadraticCurveTo(0, -61, -10, -65);
      c.closePath();
    },
    mat(SKIN.collar[0], SKIN.collar[1], SKIN.collar[2], null, 2),
    -11,
    -65,
    22,
    10,
  );
  // shoulder pad (front)
  ball(ctx, 13, -58, 6.5, 4.6, mat('#59647c', '#2a3140', '#8592ad'), -0.35);

  // ---- helmet (drawn at 0.72 scale about the chin: an adult head, not a bobblehead)
  const hx = 3;
  const hy = -80;
  ctx.save();
  ctx.translate(hx + 2, hy + 17);
  ctx.scale(0.72, 0.74);
  ctx.translate(-(hx + 2), -(hy + 17));
  ball(ctx, hx, hy, 21, 20, HELMET);
  // comms port on the back of the helmet: a flat plate, not a round 'eye'
  paint(ctx, (c) => c.roundRect(hx - 19, hy - 2, 7, 11, 2.5), mat('#9aa6b8', '#4a5466', '#d8dee8', null, 2), hx - 19, hy - 2, 7, 11);
  ctx.fillStyle = SKIN.glow;
  ctx.fillRect(hx - 17, hy + 1, 3, 4);
  // orange crest stripe
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(hx, hy, 21, 20, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = SKIN.accent;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(hx + 2, hy + 6, 22, Math.PI * 1.08, Math.PI * 1.62);
  ctx.stroke();
  ctx.restore();
  // visor glass
  const visor = (c: C) => {
    c.moveTo(hx + 1, hy - 9);
    c.quadraticCurveTo(hx + 19, hy - 13, hx + 21, hy - 2);
    c.quadraticCurveTo(hx + 21, hy + 9, hx + 12, hy + 10);
    c.quadraticCurveTo(hx + 2, hy + 9, hx + 1, hy + 1);
    c.closePath();
  };
  ctx.save();
  ctx.shadowColor = SKIN.glow;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  visor(ctx);
  const vg = ctx.createLinearGradient(hx, hy - 12, hx + 20, hy + 10);
  vg.addColorStop(0, '#ffffff');
  vg.addColorStop(0.35, SKIN.glow);
  vg.addColorStop(1, SKIN.visorDark);
  ctx.fillStyle = vg;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  visor(ctx);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.moveTo(hx + 5, hy - 9);
  ctx.lineTo(hx + 10, hy - 10);
  ctx.lineTo(hx + 4, hy + 6);
  ctx.lineTo(hx + 1, hy + 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(hx + 13, hy - 9, 2.5, 16);
  ctx.restore();
  ctx.beginPath();
  visor(ctx);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // chin guard
  paint(ctx, (c) => c.roundRect(hx + 4, hy + 11, 13, 5, 2.5), mat('#3a414e', '#1a1e26', '#5f6878', null, 2), hx + 4, hy + 11, 13, 5);
  ctx.restore(); // helmet scale

  ctx.restore(); // torso lean/bob

  // front leg last (in front of torso hem)
  legs(1, PANTS);
  ao(ctx, 0, -30, 14, 4, 0.18);
  ctx.restore();

  // ---- blaster arm: rotated toward the aim in local (possibly mirrored) space
  ctx.save();
  ctx.translate(0, HERO_FOOT);
  ctx.scale(k * facing, k);
  ctx.translate(12, -57 - UPPER_LIFT + bob);
  // keep the arm in front of the body (a target slightly behind gets a raised/lowered arm, not a
  // gun pointing through the torso)
  const raw = facing > 0 ? pose.aim : Math.PI - pose.aim;
  const local = Math.max(-1.4, Math.min(1.4, Math.atan2(Math.sin(raw), Math.cos(raw))));
  ctx.rotate(local);
  paint(ctx, taper(0, 0, 4.8, 13, 1, 4), JACKET, -6, -6, 22, 12);
  ball(ctx, 13, 1, 3.8, 3.6, mat(SKIN.collar[0], SKIN.collar[1], SKIN.collar[2], null, 2));
  paint(ctx, taper(13, 1, 3.8, 22, 1.5, 3.6), GLOVE, 9, -4, 16, 10);
  gun2d(ctx, pose.gun ?? 'pistol');
  ctx.restore();
}

/** The gun in the courier's hand, in arm space (+x along the barrel, grip at x≈20). */
function gun2d(ctx: C, id: string) {
  const strip = (x: number, y: number, w: number, hgt: number, col: string) => {
    ctx.save();
    ctx.shadowColor = col;
    ctx.shadowBlur = 6;
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w, hgt);
    ctx.restore();
  };
  switch (id) {
    case 'smg':
      paint(ctx, (c) => c.roundRect(15, -5.5, 26, 9, 3), GUN, 15, -5.5, 26, 9);
      paint(ctx, (c) => c.roundRect(40, -3, 9, 4, 1.5), GUN_DARK, 40, -3, 9, 4);
      paint(ctx, (c) => c.roundRect(27, 3, 5, 11, 1.5), GUN_DARK, 27, 3, 5, 11);
      paint(ctx, (c) => c.roundRect(19, 3, 5, 7, 2), GUN_DARK, 19, 3, 5, 7);
      strip(18, -2.6, 18, 2.4, '#ffd34d');
      glow(ctx, 49.5, -1, 1.6, '#ffd34d');
      break;
    case 'mg':
      paint(ctx, (c) => c.roundRect(12, -6, 30, 10, 3), GUN, 12, -6, 30, 10);
      paint(ctx, (c) => c.roundRect(41, -3, 18, 4, 1.5), GUN_DARK, 41, -3, 18, 4);
      paint(ctx, (c) => c.roundRect(24, 3, 10, 8, 2), OLIVE, 24, 3, 10, 8);
      paint(ctx, (c) => c.roundRect(17, 3, 5, 8, 2), GUN_DARK, 17, 3, 5, 8);
      strip(15, -3, 22, 2.6, '#ffb02e');
      glow(ctx, 59.5, -1, 1.7, '#ffb02e');
      break;
    case 'flamer':
      paint(ctx, (c) => c.roundRect(14, -4.5, 30, 8, 4), GUN, 14, -4.5, 30, 8);
      paint(ctx, (c) => c.roundRect(14, 3, 14, 8, 4), FUEL, 14, 3, 14, 8);
      paint(ctx, (c) => (c.moveTo(43, -4), c.lineTo(50, -6), c.lineTo(50, 4), c.lineTo(43, 2.5), c.closePath()), GUN_DARK, 43, -6, 7, 10);
      strip(18, -2, 20, 2.2, '#ff7a1f');
      glow(ctx, 51, -1, 2.2, '#ff9a3d');
      break;
    case 'bazooka':
      paint(ctx, (c) => c.roundRect(2, -7.5, 50, 12, 4), OLIVE, 2, -7.5, 50, 12);
      paint(ctx, (c) => c.roundRect(-1, -9, 6, 15, 2), GUN_DARK, -1, -9, 6, 15);
      paint(ctx, (c) => c.roundRect(50, -8.5, 5, 14, 2), GUN_DARK, 50, -8.5, 5, 14);
      paint(ctx, (c) => c.roundRect(19, 4, 6, 8, 2), GUN_DARK, 19, 4, 6, 8);
      strip(10, -3, 30, 2.4, '#ff4d3d');
      break;
    default:
      paint(ctx, (c) => c.roundRect(17, -5.5, 24, 9, [3, 4, 4, 3]), GUN, 17, -5.5, 24, 9);
      paint(ctx, (c) => c.roundRect(39, -3.5, 9, 5, 1.5), GUN_DARK, 39, -3.5, 9, 5);
      paint(ctx, (c) => c.roundRect(21, 3, 6, 8, 2), GUN_DARK, 21, 3, 6, 8);
      strip(24, -2.6, 12, 2.6, '#5ef2ff');
      glow(ctx, 48.5, -1, 1.6, '#5ef2ff');
  }
}

/** Chest emblem: the quickest read of which character you are at phone size. */
function emblem(ctx: C, sk: HeroSkin) {
  if (sk.emblem === 'none') return;
  const x = -6;
  const y = -51;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (sk.emblem === 'cross') {
    ctx.rect(x - 1.8, y - 5.5, 3.6, 11);
    ctx.rect(x - 5.5, y - 1.8, 11, 3.6);
  } else if (sk.emblem === 'bolt') {
    ctx.moveTo(x + 1, y - 7);
    ctx.lineTo(x - 4, y + 1);
    ctx.lineTo(x, y + 1);
    ctx.lineTo(x - 2, y + 7);
    ctx.lineTo(x + 4, y - 1.5);
    ctx.lineTo(x, y - 1.5);
    ctx.closePath();
  } else if (sk.emblem === 'chevron') {
    for (const dy of [-4, 1]) {
      ctx.moveTo(x - 5, y + dy);
      ctx.lineTo(x, y + dy + 4);
      ctx.lineTo(x + 5, y + dy);
      ctx.lineTo(x + 5, y + dy + 2.4);
      ctx.lineTo(x, y + dy + 6.4);
      ctx.lineTo(x - 5, y + dy + 2.4);
      ctx.closePath();
    }
  } else if (sk.emblem === 'shield') {
    ctx.moveTo(x - 5, y - 6);
    ctx.lineTo(x + 5, y - 6);
    ctx.lineTo(x + 5, y);
    ctx.quadraticCurveTo(x + 4, y + 5, x, y + 7);
    ctx.quadraticCurveTo(x - 4, y + 5, x - 5, y);
    ctx.closePath();
  }
  ctx.fillStyle = sk.accent;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.restore();
}
