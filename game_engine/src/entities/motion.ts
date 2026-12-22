/** Procedural motion. Every bone is posed from rest each frame, so states never leave residue. */
import type { Rig } from './MonsterFactory';

export interface Pose {
  time: number;
  /** Advances with distance walked, so feet keep pace with the ground. */
  walk: number;
  /** 0 standing still, 1 walking. */
  stride: number;
  /** Anticipation, strike and recoil, each 0..1. */
  wind: number;
  strike: number;
  recoil: number;
}

export function animate(rig: Rig, pose: Pose): void {
  const { time: t, walk, stride, wind, strike, recoil } = pose;
  let legPhase = 0;
  for (const b of rig.bones) {
    const { bone, rest, side, phase } = b;
    if (bone.scale.x === 0) continue; // broken off
    bone.position.copy(rest);
    bone.rotation.set(0, 0, 0);
    bone.scale.setScalar(1);
    switch (b.anim) {
      case 'breathe':
        if (b === rig.body) {
          bone.scale.y = 1 + 0.025 * Math.sin(t * 2.2);
          bone.position.y += 0.03 * Math.sin(t * 2.2) - 0.12 * wind * rig.height;
          bone.position.z += (0.45 * strike - 0.25 * wind - 0.2 * recoil) * rig.height * 0.6;
          bone.rotation.x = -0.3 * wind + 0.32 * strike - 0.4 * recoil;
          bone.rotation.z = 0.14 * recoil * Math.sin(t * 24);
        } else bone.scale.setScalar(1 + 0.035 * Math.sin(t * 2.2 + phase));
        break;
      case 'swing':
        bone.rotation.x = 0.09 * Math.sin(t * 1.6 + phase) + 0.45 * stride * Math.sin(walk + (side > 0 ? Math.PI : 0))
          - 2.1 * wind - 0.55 * strike + 0.3 * recoil;
        bone.rotation.z = side * 0.25 * recoil;
        break;
      case 'elbow':
        bone.rotation.x = -0.18 - 0.55 * wind + 0.15 * strike;
        break;
      case 'leg':
        legPhase = walk + (side > 0 ? 0 : Math.PI) + (rest.z < 0 ? Math.PI : 0);
        bone.rotation.x = 0.55 * stride * Math.sin(legPhase);
        break;
      case 'knee':
        bone.rotation.x = 0.8 * stride * Math.max(0, -Math.cos(legPhase));
        break;
      case 'float_orbit':
        if (Math.abs(rest.x) < 0.05) {
          bone.rotation.z = Math.sin(t * 0.8) * 0.25;
          bone.position.y += 0.05 * Math.sin(t * 2 + phase) + 0.25 * wind;
        } else {
          const a = t * (0.6 + 2.5 * wind) + side * 0.001;
          bone.position.x = rest.x * Math.cos(a) + rest.z * Math.sin(a);
          bone.position.z = rest.z * Math.cos(a) - rest.x * Math.sin(a);
          bone.position.y += 0.09 * Math.sin(t * 2 + phase);
          bone.rotation.y = a;
        }
        break;
      case 'flap':
        bone.rotation.z = side * (0.12 + 0.42 * Math.sin(t * 5.5) + 0.5 * wind - 0.4 * strike - 0.5 * recoil);
        break;
      case 'wingtip':
        bone.rotation.z = side * 0.45 * Math.sin(t * 5.5 - 0.9);
        break;
      case 'wag':
        bone.rotation.y = 0.24 * Math.sin(t * (2.6 + 3 * stride) - phase);
        bone.rotation.x = 0.06 * Math.sin(t * 1.9 - phase) + 0.2 * wind;
        break;
    }
  }
}
