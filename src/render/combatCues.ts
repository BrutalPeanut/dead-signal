import type { Game } from '../sim/game';
import { WEAPONS } from '../sim/data';

type Project = (x: number, y: number, height: number) => { x: number; y: number };

// Draw after particles. The centre stays clear so the player can see the exact contact point.
export function combatCues(ctx: CanvasRenderingContext2D, g: Game, project: Project) {
  ctx.save();
  ctx.lineCap = 'round';
  const p = project(g.px, g.py, 0);
  const scale = Math.max(0.7, Math.min(1.6, (project(g.px + 20, g.py, 0).x - p.x) / 20));
  const rim = (color: string, width = 1.8) => {
    ctx.strokeStyle = '#071120';
    ctx.lineWidth = width + 2;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };

  // A crisp top edge remains legible through smoke, pickups and additive weapon effects.
  for (const t of g.telegraphs) {
    ctx.beginPath();
    if (t.kind === 'circle') {
      for (let i = 0; i <= 32; i++) {
        const a = i * Math.PI / 16;
        const v = project(t.x + t.r * Math.cos(a), t.y + t.r * Math.sin(a), 0);
        ctx.lineTo(v.x, v.y);
      }
    } else {
      const dx = Math.cos(t.a), dy = Math.sin(t.a);
      for (const offset of [-t.r, t.r]) {
        const x = t.x - offset * dy, y = t.y + offset * dx;
        const from = project(x, y, 0), to = project(x + t.len * dx, y + t.len * dy, 0);
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
      }
    }
    rim(t.t > 0 ? '#ff476a' : '#ffbfdd', 1.4);
  }
  const boss = g.boss;
  if (boss?.exposed) {
    const weak = project(boss.x - Math.cos(boss.aimA) * boss.r, boss.y - Math.sin(boss.aimA) * boss.r, 12);
    ctx.beginPath();
    ctx.arc(weak.x, weak.y, 8 + Math.sin(g.time * 16), 0, Math.PI * 2);
    rim('#ffda52', 3);
  }
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(scale, scale);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 2 * i;
    ctx.moveTo(18 * Math.cos(a - 0.42), 18 * Math.sin(a - 0.42));
    ctx.arc(0, 0, 18, a - 0.42, a + 0.42);
  }
  rim(g.hurtT > 0 ? '#ff5575' : '#77f7ff');
  // Every evolution adds a small rotating shard in that weapon's own palette.
  let index = 0;
  for (const w of g.weapons) {
    if (!w.evolved && !(g.previewTime && w.id === 'pistol')) continue;
    const a = g.time * 1.45 + index++ * Math.PI / 3;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(22, -4); ctx.lineTo(26, 0); ctx.lineTo(22, 4); ctx.lineTo(19, 0); ctx.closePath();
    ctx.fillStyle = WEAPONS[w.id].color;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
  if (g.previewTime > 0) {
    ctx.beginPath();
    ctx.arc(0, 0, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * g.previewTime / 4);
    rim('#ffd34d');
  }
  ctx.restore();
  // Hostile projectiles are hollow circles, visually distinct from filled XP gems.
  for (const shot of g.shots) {
    if (!shot.alive) continue;
    const v = project(shot.x, shot.y, 18);
    ctx.beginPath();
    ctx.arc(v.x, v.y, Math.max(4, shot.r * scale), 0, Math.PI * 2);
    rim(shot.kind === 'acid' ? '#eeff60' : '#ff77ce', 1.5);
  }
  ctx.restore();
}
