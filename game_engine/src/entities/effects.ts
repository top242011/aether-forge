/** Pooled things monsters put in the world: warning rings, projectiles and broken-off parts. */
import RAPIER, { type Collider, type RigidBody, type World } from '@dimforge/rapier3d-compat';
import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry,
  Quaternion, type Scene, Vector3,
} from 'three';
import type { Vec3, WorldQuery } from '../config/contracts';
import { toonMaterial } from '../world/materials';

export const MAX_RINGS = 16;
const SEGMENTS = 48;
/** [fraction of the radius, lift, opacity]. The outer edge is exactly the damage radius. */
const PROFILE = [
  [0, 0.12, 0.14], [0.25, 0.12, 0.16], [0.5, 0.12, 0.18], [0.72, 0.12, 0.22], [0.88, 0.12, 0.3], [0.88, 0.13, 0.85],
  [1, 0.13, 0.95], [1, 0.55, 0],
] as const;
const PER_RING = PROFILE.length * (SEGMENTS + 1);

/** Red areas that hug the terrain. All share one geometry and one draw call. */
export class Rings {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private used = new Array<boolean>(MAX_RINGS).fill(false);
  private scene: Scene;
  private world: WorldQuery;

  constructor(scene: Scene, world: WorldQuery) {
    this.scene = scene;
    this.world = world;
    const geometry = new BufferGeometry();
    const color = new Float32Array(MAX_RINGS * PER_RING * 4);
    const index: number[] = [];
    const red = new Color('#FF2E3D');
    for (let ring = 0; ring < MAX_RINGS; ring++) {
      for (let j = 0; j < PROFILE.length; j++) {
        for (let i = 0; i <= SEGMENTS; i++) {
          const v = ring * PER_RING + j * (SEGMENTS + 1) + i;
          color.set([red.r, red.g, red.b, PROFILE[j][2]], v * 4);
          if (j === PROFILE.length - 1 || i === SEGMENTS) continue;
          const up = v + SEGMENTS + 1;
          index.push(v, up, v + 1, up, up + 1, v + 1);
        }
      }
    }
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(MAX_RINGS * PER_RING * 3), 3));
    geometry.setAttribute('color', new BufferAttribute(color, 4));
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, new MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  get active(): number {
    return this.used.filter(Boolean).length;
  }

  /** Returns a slot to pass to `hide`, or -1 if all are taken. */
  show(x: number, z: number, radius: number): number {
    const slot = this.used.indexOf(false);
    if (slot < 0) return -1;
    this.used[slot] = true;
    const position = this.mesh.geometry.getAttribute('position') as BufferAttribute;
    let v = slot * PER_RING;
    for (const [fraction, lift] of PROFILE) {
      for (let i = 0; i <= SEGMENTS; i++) {
        const angle = (i / SEGMENTS) * Math.PI * 2;
        const px = x + Math.cos(angle) * radius * fraction;
        const pz = z + Math.sin(angle) * radius * fraction;
        position.setXYZ(v++, px, this.world.heightAt(px, pz) + lift, pz);
      }
    }
    position.needsUpdate = true;
    this.mesh.visible = true;
    return slot;
  }

  hide(slot: number): void {
    if (slot < 0 || !this.used[slot]) return;
    this.used[slot] = false;
    const position = this.mesh.geometry.getAttribute('position') as BufferAttribute;
    (position.array as Float32Array).fill(0, slot * PER_RING * 3, (slot + 1) * PER_RING * 3);
    position.needsUpdate = true;
    this.mesh.visible = this.used.includes(true);
  }

  update(time: number): void {
    this.mesh.material.opacity = 0.82 + 0.18 * Math.sin(time * 14);
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Projectiles are redrawn from their owners every frame: `begin`, `add`..., `end`. */
export class Shots {
  readonly mesh: InstancedMesh<OctahedronGeometry, MeshBasicMaterial>;
  private scene: Scene;
  private matrix = new Matrix4();
  private rotation = new Quaternion();
  private scale = new Vector3();
  private forward = new Vector3(0, 0, 1);

  constructor(scene: Scene) {
    this.scene = scene;
    this.mesh = new InstancedMesh(new OctahedronGeometry(0.3), new MeshBasicMaterial(), MAX_RINGS);
    this.mesh.setColorAt(0, new Color('#FFF7C2'));
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  begin(): void {
    this.mesh.count = 0;
  }

  add(at: Vector3, direction: Vector3, size: number, color: Color): void {
    if (this.mesh.count >= MAX_RINGS) return;
    this.rotation.setFromUnitVectors(this.forward, direction);
    this.mesh.setMatrixAt(this.mesh.count, this.matrix.compose(at, this.rotation, this.scale.set(size, size, size * 2.6)));
    this.mesh.setColorAt(this.mesh.count++, color);
  }

  end(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

export const MAX_PIECES = 20;
const LIFETIME = 8;
/** Membership 0x0002: the player's character controller filters this out. */
const DEBRIS_GROUPS = (0x0002 << 16) | 0xffff;

interface Piece { body: RigidBody; collider: Collider; mesh: Mesh; age: number }

/** Broken-off parts tumbling as rigid bodies. Fixed pool, oldest recycled first. */
export class PartDebris {
  private pieces: Piece[] = [];
  private cursor = 0;
  private material = toonMaterial({ vertexColors: true });
  private centre = new Vector3();
  private half = new Vector3();
  private scene: Scene;
  private physics: World;
  private world: WorldQuery;

  constructor(scene: Scene, physics: World, world: WorldQuery) {
    this.scene = scene;
    this.physics = physics;
    this.world = world;
  }

  get active(): number {
    return this.pieces.filter((p) => p.age >= 0).length;
  }

  /** Takes ownership of `geometry`, whose vertices are relative to `at`. */
  spawn(geometry: BufferGeometry, at: Vector3, rotation: Quaternion, velocity: Vec3): void {
    let piece = this.pieces[this.cursor];
    if (!piece) {
      const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true));
      const collider = this.physics.createCollider(
        RAPIER.ColliderDesc.cuboid(0.2, 0.2, 0.2).setCollisionGroups(DEBRIS_GROUPS).setFriction(0.9), body);
      const mesh = new Mesh(new BufferGeometry(), this.material);
      mesh.castShadow = true;
      this.scene.add(mesh);
      piece = { body, collider, mesh, age: -1 };
      this.pieces.push(piece);
    }
    this.cursor = (this.cursor + 1) % MAX_PIECES;

    // Spin about the middle of the piece, not about the joint it came from.
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    box.getCenter(this.centre);
    box.getSize(this.half).multiplyScalar(0.38);
    geometry.translate(-this.centre.x, -this.centre.y, -this.centre.z);
    this.centre.applyQuaternion(rotation).add(at);

    piece.mesh.geometry.dispose();
    piece.mesh.geometry = geometry;
    piece.mesh.visible = true;
    piece.mesh.scale.setScalar(1);
    piece.mesh.position.copy(this.centre);
    piece.mesh.quaternion.copy(rotation);
    piece.age = 0;
    piece.collider.setHalfExtents({
      x: Math.max(0.08, this.half.x), y: Math.max(0.08, this.half.y), z: Math.max(0.08, this.half.z),
    });
    piece.body.setEnabled(true);
    piece.body.setTranslation(this.centre, true);
    piece.body.setRotation(rotation, true);
    piece.body.setLinvel(velocity, true);
    piece.body.setAngvel({ x: velocity.z, y: 1.5, z: -velocity.x }, true);
  }

  update(dt: number): void {
    for (const piece of this.pieces) {
      if (piece.age < 0) continue;
      piece.age += dt;
      piece.body.translation(piece.mesh.position);
      piece.body.rotation(piece.mesh.quaternion);
      const { x, y, z } = piece.mesh.position;
      piece.mesh.scale.setScalar(Math.max(0.01, Math.min(1, LIFETIME - piece.age)));
      if (piece.age > LIFETIME || y < this.world.heightAt(x, z) - 1.5) {
        piece.age = -1;
        piece.mesh.visible = false;
        piece.body.setEnabled(false);
      }
    }
  }

  dispose(): void {
    for (const piece of this.pieces) {
      this.physics.removeRigidBody(piece.body);
      this.scene.remove(piece.mesh);
      piece.mesh.geometry.dispose();
    }
    this.pieces = [];
    this.material.dispose();
  }
}
