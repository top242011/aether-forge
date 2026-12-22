import RAPIER, { type World } from '@dimforge/rapier3d-compat';
import {
  CapsuleGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, type PerspectiveCamera, type Scene,
  SphereGeometry, Vector3,
} from 'three';
import type { Vec3 } from '../config/contracts';
import { toonMaterial } from './materials';
import type { Terrain } from './terrain';

const RADIUS = 0.4;
const HALF = 0.45;
export const CENTER_HEIGHT = RADIUS + HALF;
const SPEED = 7;
const GRAVITY = 22;
const JUMP = 8.5;
const CAMERA_DISTANCE = 7;
/** Query groups that ignore debris (membership 0x0002). */
const SOLID_ONLY = (0xffff << 16) | 0xfffd;

export interface Controls {
  moveX: number; // right is positive
  moveY: number; // forward is positive
  jump: boolean;
  yaw: number;
  pitch: number; // positive looks down
}

function mage(): Group {
  const group = new Group();
  const add = (geometry: ConstructorParameters<typeof Mesh>[0], color: string, x: number, y: number, z: number) => {
    const mesh = new Mesh(geometry, toonMaterial({ color }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  // Origin at the feet, facing -z.
  add(new ConeGeometry(0.45, 1.15, 12), '#F4F1EA', 0, 0.6, 0); // robe
  add(new CapsuleGeometry(0.2, 0.2, 4, 10), '#F4F1EA', 0, 1.05, 0);
  add(new ConeGeometry(0.34, 0.45, 12, 1, true), '#5E7FB8', 0, 1.1, 0); // capelet
  add(new SphereGeometry(0.23, 16, 12), '#F6D9C2', 0, 1.45, 0);
  add(new SphereGeometry(0.26, 16, 12), '#E9E6F2', 0, 1.52, 0.06); // hair
  add(new CapsuleGeometry(0.09, 0.55, 4, 8), '#E9E6F2', -0.18, 1.15, 0.2).rotation.x = -0.2;
  add(new CapsuleGeometry(0.09, 0.55, 4, 8), '#E9E6F2', 0.18, 1.15, 0.2).rotation.x = -0.2;
  add(new CylinderGeometry(0.03, 0.03, 1.7, 6), '#8A6248', 0.45, 0.95, -0.05);
  add(new SphereGeometry(0.11, 10, 8), '#E2564B', 0.45, 1.85, -0.05);
  return group;
}

export function createPlayer(
  scene: Scene, physics: World, camera: PerspectiveCamera, terrain: Terrain, controls: Controls,
  spawn: { x: number; z: number },
) {
  const start = terrain.heightAt(spawn.x, spawn.z) + CENTER_HEIGHT + 0.05;
  const body = physics.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, start, spawn.z));
  const collider = physics.createCollider(RAPIER.ColliderDesc.capsule(HALF, RADIUS), body);
  const controller = physics.createCharacterController(0.02);
  controller.enableAutostep(0.45, 0.2, false);
  controller.enableSnapToGround(0.5);
  controller.setMaxSlopeClimbAngle((65 * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((70 * Math.PI) / 180);

  const model = mage();
  scene.add(model);

  const position = new Vector3(spawn.x, start, spawn.z);
  const previous = position.clone();
  const view = new Vector3();
  const forward = new Vector3();
  const target = new Vector3();
  const movement = { x: 0, y: 0, z: 0 };
  const moved = { x: 0, y: 0, z: 0 };
  const back = new Vector3();
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  let velocityY = 0;
  let grounded = false;
  let facing = controls.yaw;

  const cast = (origin: Vec3, direction: Vec3, reach: number) => {
    ray.origin.x = origin.x; ray.origin.y = origin.y; ray.origin.z = origin.z;
    ray.dir.x = direction.x; ray.dir.y = direction.y; ray.dir.z = direction.z;
    return physics.castRay(ray, reach, true, undefined, SOLID_ONLY, undefined, body);
  };

  return {
    /** Feet-centred view position for this frame (interpolated). */
    view,
    position,
    get grounded() {
      return grounded;
    },

    /** One fixed step; call before physics.step(). */
    step(dt: number) {
      previous.copy(position);
      let { moveX, moveY } = controls;
      const length = Math.hypot(moveX, moveY);
      if (length > 1) {
        moveX /= length;
        moveY /= length;
      }
      const sin = Math.sin(controls.yaw);
      const cos = Math.cos(controls.yaw);
      const vx = (-sin * moveY + cos * moveX) * SPEED;
      const vz = (-cos * moveY - sin * moveX) * SPEED;
      if (length > 0) facing = Math.atan2(-vx, -vz);

      if (grounded && controls.jump) velocityY = JUMP;
      velocityY = Math.max(-30, velocityY - GRAVITY * dt);

      movement.x = vx * dt;
      movement.y = velocityY * dt;
      movement.z = vz * dt;
      controller.computeColliderMovement(collider, movement, undefined, SOLID_ONLY);
      controller.computedMovement(moved);
      grounded = controller.computedGrounded();
      position.x += moved.x;
      position.y += moved.y;
      position.z += moved.z;
      if (grounded && velocityY < 0) velocityY = 0;

      // Safety net: whatever the colliders are doing, never end up under the ground.
      const floor = terrain.heightAt(position.x, position.z);
      if (position.y - CENTER_HEIGHT < floor - 0.05) {
        position.y = floor + CENTER_HEIGHT + 0.02;
        velocityY = 0;
        grounded = true;
      }
      body.setNextKinematicTranslation(position);
    },

    render(alpha: number, dt: number) {
      view.lerpVectors(previous, position, alpha);
      view.y -= CENTER_HEIGHT;
      model.position.copy(view);
      const turn = Math.atan2(Math.sin(facing - model.rotation.y), Math.cos(facing - model.rotation.y));
      model.rotation.y += turn * Math.min(1, dt * 14);

      const flat = Math.cos(controls.pitch);
      forward.set(-Math.sin(controls.yaw) * flat, -Math.sin(controls.pitch), -Math.cos(controls.yaw) * flat);
      // Over the right shoulder, so the crosshair is not on the character.
      target.set(view.x + Math.cos(controls.yaw) * 0.8, view.y + 2.1, view.z - Math.sin(controls.yaw) * 0.8);
      back.copy(forward).negate();
      const blocked = cast(target, back, CAMERA_DISTANCE);
      const distance = blocked ? Math.max(1.2, blocked.timeOfImpact - 0.25) : CAMERA_DISTANCE;
      camera.position.copy(target).addScaledVector(forward, -distance);
      camera.position.y = Math.max(camera.position.y, terrain.heightAt(camera.position.x, camera.position.z) + 0.5);
      camera.rotation.set(-controls.pitch, controls.yaw, 0, 'YXZ');
    },

    /** The point under the crosshair, if anything solid is in reach. */
    aim(): Vec3 | null {
      camera.getWorldDirection(forward);
      const hit = cast(camera.position, forward, 60);
      if (!hit) return null;
      return camera.position.clone().addScaledVector(forward, hit.timeOfImpact);
    },

    moveTo(x: number, z: number) {
      position.set(x, terrain.heightAt(x, z) + CENTER_HEIGHT + 0.05, z);
      previous.copy(position);
      body.setTranslation(position, true);
      velocityY = 0;
    },

    dispose() {
      physics.removeCharacterController(controller);
      physics.removeRigidBody(body);
      scene.remove(model);
      model.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        o.material.dispose();
      });
    },
  };
}
