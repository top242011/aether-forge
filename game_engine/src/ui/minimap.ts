import type { BiomeId, GameContext } from '../config/contracts';
import { ELEMENTS } from '../config/elements';

const COLORS: Record<BiomeId, string> = {
  sunlit_meadow: '#86BF55', ancient_ruins: '#BFA57A', frost_plains: '#DCEEFA',
};
const RANGE = 48; // world units from the centre to the rim
const CELLS = 32;

/** North up, centred on the player. */
export function drawMinimap(canvas: HTMLCanvasElement, ctx: GameContext) {
  const size = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2));
  const g = canvas.getContext('2d');
  if (!g || size === 0) return;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const half = size / 2;
  const scale = half / RANGE;
  const { x, z } = ctx.player.position;

  g.save();
  g.beginPath();
  g.arc(half, half, half, 0, Math.PI * 2);
  g.clip();
  const cell = size / CELLS;
  for (let i = 0; i < CELLS; i++) {
    for (let j = 0; j < CELLS; j++) {
      g.fillStyle = COLORS[ctx.world.biomeAt(x + ((i + 0.5) * cell - half) / scale, z + ((j + 0.5) * cell - half) / scale)];
      g.fillRect(Math.floor(i * cell), Math.floor(j * cell), Math.ceil(cell), Math.ceil(cell));
    }
  }

  const dot = size / 36;
  g.lineWidth = dot / 2;
  g.strokeStyle = '#181E2C';
  for (const target of ctx.targets) {
    const dx = target.position.x - x;
    const dz = target.position.z - z;
    if (!target.alive || Math.hypot(dx, dz) > RANGE) continue;
    g.fillStyle = ELEMENTS[target.element].primary;
    g.beginPath();
    g.arc(half + dx * scale, half + dz * scale, dot, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  g.translate(half, half);
  g.rotate(-ctx.input.yaw); // yaw 0 faces -z, which is up
  g.beginPath();
  g.moveTo(0, -dot * 2.4);
  g.lineTo(dot * 1.6, dot * 1.6);
  g.lineTo(0, dot * 0.7);
  g.lineTo(-dot * 1.6, dot * 1.6);
  g.closePath();
  g.fillStyle = '#F8F5EE';
  g.stroke();
  g.fill();
  g.restore();
}
