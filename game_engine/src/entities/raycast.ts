import type { Vec3 } from '../config/contracts';

function sphere(o: Vec3, d: Vec3, c: Vec3, r: number): number {
  const x = o.x - c.x;
  const y = o.y - c.y;
  const z = o.z - c.z;
  const b = x * d.x + y * d.y + z * d.z;
  const k = x * x + y * y + z * z - r * r;
  if (k <= 0) return 0; // starts inside
  const h = b * b - k;
  return h < 0 || b > 0 ? Infinity : -b - Math.sqrt(h);
}

/** Distance along the unit ray `o + t·d` to the capsule from a to b, or Infinity. */
export function rayCapsule(o: Vec3, d: Vec3, a: Vec3, b: Vec3, r: number): number {
  let best = Math.min(sphere(o, d, a, r), sphere(o, d, b, r));
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const bz = b.z - a.z;
  const ox = o.x - a.x;
  const oy = o.y - a.y;
  const oz = o.z - a.z;
  const baba = bx * bx + by * by + bz * bz;
  const bard = bx * d.x + by * d.y + bz * d.z;
  const baoa = bx * ox + by * oy + bz * oz;
  const qa = baba - bard * bard;
  if (qa < 1e-9) return best;
  const qb = baba * (d.x * ox + d.y * oy + d.z * oz) - baoa * bard;
  const qc = baba * (ox * ox + oy * oy + oz * oz) - baoa * baoa - r * r * baba;
  const h = qb * qb - qa * qc;
  if (h < 0) return best;
  const t = (-qb - Math.sqrt(h)) / qa;
  const along = baoa + t * bard;
  if (t >= 0 && along > 0 && along < baba) best = Math.min(best, t);
  return best;
}
