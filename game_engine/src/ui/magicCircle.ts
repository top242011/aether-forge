import { DELIVERIES, type SpellSpec } from '../config/contracts';
import { ELEMENTS } from '../config/elements';
import { ELEMENT_PATHS } from './labels';

const TAU = Math.PI * 2;

/** The Forge Circle backdrop. Its rings sit under the three rings of buttons. */
export function drawMagicCircle(canvas: HTMLCanvasElement, spec: SpellSpec, seconds: number) {
  const size = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2));
  const g = canvas.getContext('2d');
  if (!g || size === 0) return;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const r = size / 2;
  const { core, primary, edge, circle } = ELEMENTS[spec.element];

  g.setTransform(1, 0, 0, 1, r, r);
  g.clearRect(-r, -r, size, size);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, r);
  glow.addColorStop(0, primary);
  glow.addColorStop(0.3, `${edge}E6`);
  glow.addColorStop(1, 'rgba(24, 30, 44, 0.82)');
  g.fillStyle = glow;
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.fill();

  g.strokeStyle = circle;
  g.lineWidth = size / 320;
  const ring = (radius: number, x = 0, y = 0) => {
    g.beginPath();
    g.arc(x, y, radius * r, 0, TAU);
    g.stroke();
  };
  for (const radius of [0.99, 0.955, 0.68, 0.5, 0.25]) ring(radius);

  // Rune ticks, turning slowly.
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU + seconds * 0.05;
    const inner = i % 6 === 0 ? 0.91 : 0.935;
    g.beginPath();
    g.moveTo(Math.cos(a) * inner * r, Math.sin(a) * inner * r);
    g.lineTo(Math.cos(a) * 0.955 * r, Math.sin(a) * 0.955 * r);
    g.stroke();
  }

  // The delivery sets the star, so each shape reads differently.
  const points = 3 + DELIVERIES.indexOf(spec.delivery);
  const step = points < 5 ? 1 : 2;
  g.globalAlpha = 0.75;
  for (const turn of [-seconds * 0.12, -seconds * 0.12 + Math.PI / points]) {
    g.beginPath();
    for (let i = 0; i <= points * step; i++) {
      const a = turn + (i * step * TAU) / points - Math.PI / 2;
      g.lineTo(Math.cos(a) * 0.5 * r, Math.sin(a) * 0.5 * r);
    }
    g.stroke();
  }
  g.globalAlpha = 1;

  // Each modifier adds a satellite circle under its slot, and one more inner ring.
  spec.modifiers.forEach((modifier, i) => {
    if (!modifier) return;
    const a = ((60 + i * 120) * Math.PI) / 180;
    const x = Math.sin(a) * 0.83 * r;
    const y = -Math.cos(a) * 0.83 * r;
    ring(0.19, x, y);
    ring(0.215, x, y);
    ring(0.27 + i * 0.025);
  });

  g.scale(r / 80, r / 80);
  g.translate(-12, -12);
  g.strokeStyle = core;
  g.lineWidth = 1.6;
  g.lineCap = g.lineJoin = 'round';
  g.stroke(new Path2D(ELEMENT_PATHS[spec.element]));
}
