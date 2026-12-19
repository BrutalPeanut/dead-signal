import { RING } from '../sim/distress';
import type { Game } from '../sim/game';

export type GroundPoint = (x: number, y: number) => { x: number; y: number };

// Project the actual activation circle, including its perspective in the 3D view.
export function transmitter(ctx: CanvasRenderingContext2D, g: Game, project: GroundPoint, w: number, h: number) {
  const d = g.distress;
  if (!d || d.phase === 'done' || d.phase === 'missed') return;
  const p = project(d.x, d.y);
  const seconds = Math.max(0, d.until - g.time);
  const defend = d.phase === 'defend';
  const label = defend ? 'HOLD OUT' : d.phase === 'return' ? 'EMP READY' : d.kind.toUpperCase();
  const color = defend ? '#ffcf58' : '#68faff';
  const x = Math.max(64, Math.min(w - 64, p.x));
  const y = Math.max(123, Math.min(h - 46, p.y));
  const near = Math.hypot(g.px - d.x, g.py - d.y) < 60;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  const portion = defend ? 1 - seconds / 6 : 1;
  for (let i = 0; i <= 48; i++) {
    const a = Math.PI * (2 * i * portion / 48 - 0.5);
    const v = project(d.x + RING * Math.cos(a), d.y + RING * Math.sin(a));
    ctx.lineTo(v.x, v.y);
  }
  ctx.stroke();
  ctx.translate(x, y);
  ctx.fillStyle = '#071521ed';
  const top = near ? -83 : -49;
  ctx.fillRect(-57, top, 114, 19);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText(label + ' · ' + Math.ceil(seconds) + 's', 0, top + 13);
  if (x !== p.x || y !== p.y) {
    ctx.rotate(Math.atan2(p.y - y, p.x - x));
    ctx.beginPath();
    ctx.moveTo(9, 0); ctx.lineTo(-5, -6); ctx.lineTo(-5, 6); ctx.fill();
  } else if (!near) {
    ctx.fillRect(-1.5, -13, 3, 16);
    ctx.fillRect(-6, 2, 12, 3);
    for (const direction of [0, Math.PI]) {
      ctx.beginPath();
      ctx.arc(0, -12, 8 + 3 * Math.sin(g.time * 6), direction - 0.8, direction + 0.8);
      ctx.stroke();
    }
  }
  ctx.restore();
}
