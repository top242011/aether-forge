// Pooled DOM numbers. React renders the empty layer once; everything else is written directly.
import type { Camera } from 'three';
import type { GameEvents } from '../config/contracts';
import { ELEMENTS } from '../config/elements';
import { createPool } from './pool';
import { project } from './projection';

const LIMIT = 40;
const LIFE = 0.9;

export function createDamageNumbers(camera: Camera) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pool = createPool(LIMIT, () => ({
    node: Object.assign(document.createElement('span'), { className: 'damage', hidden: true }),
    position: { x: 0, y: 0, z: 0 },
    age: LIFE,
    drift: 0,
  }));
  const screen = { x: 0, y: 0 };
  let spawned = 0;

  return {
    mount(layer: HTMLElement | null) {
      layer?.append(...pool.items.map((item) => item.node));
    },
    spawn({ amount, element, position, isCrit }: GameEvents['damage:dealt']) {
      const item = pool.acquire();
      Object.assign(item.position, { x: position.x, y: position.y, z: position.z });
      item.age = 0;
      // Fans out hits that land on the same point.
      item.drift = still ? 0 : ((spawned++ % 5) - 2) * 14;
      item.node.textContent = String(Math.round(amount));
      item.node.classList.toggle('crit', isCrit);
      item.node.style.color = ELEMENTS[element].circle;
      item.node.style.webkitTextStrokeColor = ELEMENTS[element].edge;
    },
    update(dt: number) {
      for (const item of pool.items) {
        if (item.age >= LIFE) continue;
        item.age += dt;
        const t = item.age / LIFE;
        const visible = t < 1 && project(item.position, camera, innerWidth, innerHeight, screen);
        item.node.hidden = !visible;
        if (!visible) continue;
        const x = screen.x + item.drift * t;
        const y = screen.y - (still ? 0 : 48 * t * (2 - t));
        const pop = still ? 1 : 1 + 0.5 * Math.max(0, 1 - item.age * 8);
        item.node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
        item.node.style.opacity = String(Math.min(1, (1 - t) * 3));
      }
    },
  };
}

export type DamageNumbersLayer = ReturnType<typeof createDamageNumbers>;

export function DamageNumbers({ numbers }: { numbers: DamageNumbersLayer }) {
  return <div ref={numbers.mount} className="absolute inset-0 overflow-hidden" aria-hidden="true" />;
}
