import RAPIER, { type Collider, type RigidBody, type World } from '@dimforge/rapier3d-compat';
import { Color, InstancedMesh, Matrix4, Quaternion, type Scene, Vector3, type BufferGeometry } from 'three';
import { partGeometries, toonMaterial } from './materials';
import { PART_KINDS, type PartKind } from './props';
import type { Terrain } from './terrain';

export const MAX_DEBRIS = 200;
const LIFETIME = 9;
/** Membership 0x0002: the character controller filters this out. */
const DEBRIS_GROUPS = (0x0002 << 16) | 0xffff;

interface Piece {
  body: RigidBody;
  collider: Collider;
  kind: PartKind;
  age: number; // negative means free
  scale: Vector3;
  color: Color;
  position: Vector3;
  previous: Vector3;
  rotation: Quaternion;
  previousRotation: Quaternion;
}

/** Fixed pool of dynamic bodies; the oldest piece is recycled first. */
export class Debris {
  private pieces: Piece[] = [];
  private cursor = 0;
  private meshes = {} as Record<PartKind, InstancedMesh>;
  private geometries: Record<PartKind, BufferGeometry> = partGeometries();
  private material = toonMaterial();
  private matrix = new Matrix4();
  private p = new Vector3();
  private q = new Quaternion();
  private s = new Vector3();
  private scene: Scene;
  private physics: World;
  private terrain: Terrain;

  constructor(scene: Scene, physics: World, terrain: Terrain) {
    this.scene = scene;
    this.physics = physics;
    this.terrain = terrain;
    for (const kind of PART_KINDS) {
      const mesh = new InstancedMesh(this.geometries[kind], this.material, MAX_DEBRIS);
      mesh.count = 0;
      mesh.setColorAt(0, new Color('#B08D6A'));
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      this.meshes[kind] = mesh;
      scene.add(mesh);
    }
  }

  get active(): number {
    return this.pieces.reduce((n, piece) => n + (piece.age >= 0 ? 1 : 0), 0);
  }

  get bodies(): number {
    return this.pieces.length;
  }

  spawn(kind: PartKind, at: Vector3, rotation: Quaternion, scale: Vector3, color: Color, velocity: Vector3): void {
    let piece = this.pieces[this.cursor];
    if (!piece) {
      const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true));
      const collider = this.physics.createCollider(
        RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setCollisionGroups(DEBRIS_GROUPS).setFriction(0.9), body);
      piece = {
        body, collider, kind, age: -1, scale: new Vector3(), color: new Color(),
        position: new Vector3(), previous: new Vector3(),
        rotation: new Quaternion(), previousRotation: new Quaternion(),
      };
      this.pieces.push(piece);
    }
    this.cursor = (this.cursor + 1) % MAX_DEBRIS;

    piece.kind = kind;
    piece.age = 0;
    piece.scale.copy(scale);
    piece.color.copy(color);
    piece.position.copy(at);
    piece.previous.copy(at);
    piece.rotation.copy(rotation);
    piece.previousRotation.copy(rotation);
    const round = kind === 'foliage' || kind === 'rock' || kind === 'crystal' ? 0.35 : 0.5;
    piece.collider.setHalfExtents({
      x: Math.max(0.05, scale.x * round), y: Math.max(0.05, scale.y * round), z: Math.max(0.05, scale.z * round),
    });
    const body = piece.body;
    body.setEnabled(true);
    body.setTranslation(at, true);
    body.setRotation(rotation, true);
    body.setLinvel(velocity, true);
    body.setAngvel({ x: velocity.z, y: velocity.x * 0.5, z: -velocity.x }, true);
  }

  /** Call once after each physics step. */
  step(dt: number): void {
    for (const piece of this.pieces) {
      if (piece.age < 0) continue;
      piece.age += dt;
      piece.previous.copy(piece.position);
      piece.previousRotation.copy(piece.rotation);
      piece.body.translation(piece.position);
      piece.body.rotation(piece.rotation);
      const { x, y, z } = piece.position;
      if (piece.age > LIFETIME || y < this.terrain.heightAt(x, z) - 1.5) {
        piece.age = -1;
        piece.body.setEnabled(false);
      }
    }
  }

  render(alpha: number): void {
    for (const kind of PART_KINDS) this.meshes[kind].count = 0;
    for (const piece of this.pieces) {
      if (piece.age < 0) continue;
      const mesh = this.meshes[piece.kind];
      const shrink = Math.min(1, LIFETIME - piece.age); // fade out by shrinking
      this.p.lerpVectors(piece.previous, piece.position, alpha);
      this.q.slerpQuaternions(piece.previousRotation, piece.rotation, alpha);
      mesh.setMatrixAt(mesh.count, this.matrix.compose(this.p, this.q, this.s.copy(piece.scale).multiplyScalar(shrink)));
      mesh.setColorAt(mesh.count++, piece.color);
    }
    for (const kind of PART_KINDS) {
      const mesh = this.meshes[kind];
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const piece of this.pieces) this.physics.removeRigidBody(piece.body);
    this.pieces = [];
    for (const kind of PART_KINDS) {
      this.scene.remove(this.meshes[kind]);
      this.meshes[kind].dispose();
      this.geometries[kind].dispose();
    }
    this.material.dispose();
  }
}
