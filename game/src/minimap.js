// Minimap: the whole track shape in one corner panel, with a dot for every
// car — the player ringed in white. The track must be recognisable in every
// screenshot, and the minimap is what guarantees it.
import { PALETTE } from './config.js';

export function drawMinimap(ctx, race, x, y, w, h) {
  const track = race.track;
  ctx.fillStyle = PALETTE.hudPanel;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const pad = 16;
  const innerW = w - pad * 2;
  const innerH = h - 30;
  const b = track.bounds;
  const scale = Math.min(innerW / (b.maxX - b.minX), innerH / (b.maxY - b.minY));
  const ox = x + pad + (innerW - (b.maxX - b.minX) * scale) / 2;
  const oy = y + 14 + (innerH - (b.maxY - b.minY) * scale) / 2;
  const toMap = (px, py) => [ox + (px - b.minX) * scale, oy + (py - b.minY) * scale];

  // Track ribbon.
  ctx.beginPath();
  for (let i = 0; i <= track.pts.length; i += 1) {
    const p = track.pts[i % track.pts.length];
    const [mx, my] = toMap(p[0], p[1]);
    if (i === 0) ctx.moveTo(mx, my);
    else ctx.lineTo(mx, my);
  }
  ctx.closePath();
  ctx.strokeStyle = '#8b93a1';
  ctx.lineWidth = Math.max(3, track.width * scale * 0.55);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = '#4a505c';
  ctx.lineWidth = Math.max(2, track.width * scale * 0.4);
  ctx.stroke();

  // Start/finish tick.
  const s0 = track.pts[0];
  const [sx, sy] = toMap(s0[0], s0[1]);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(sx - 3, sy - 3, 6, 6);

  // Car dots: rivals first, player last and ringed.
  const sorted = [...race.cars].sort((a, b) => a.progress - b.progress);
  for (const car of sorted) {
    const [mx, my] = toMap(car.x, car.y);
    ctx.fillStyle = car.stats.color;
    ctx.beginPath();
    ctx.arc(mx, my, car === race.player ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
    if (car === race.player) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  ctx.fillStyle = PALETTE.hudDim;
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('TRACK MAP', x + 12, y + h - 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`P${race.position}/8`, x + w - 12, y + h - 8);
}
