// Shared contract between modules. Only the orchestrator edits this file (see CLAUDE.md).
import type { World } from '@dimforge/rapier3d-compat';
import type { Camera, EventDispatcher, Scene } from 'three';
import type { ElementId } from './elements';

export interface Vec3 { x: number; y: number; z: number }

export const WORLD = { chunkSize: 32, activeRadius: 2, chunkSegments: 64 } as const;

export const BIOMES = ['sunlit_meadow', 'ancient_ruins', 'frost_plains'] as const;
export type BiomeId = (typeof BIOMES)[number];

export const DELIVERIES = [
  'ARROW', 'BEAM', 'SHATTER', 'BARRIER', 'ORB', 'LANCE', 'NOVA', 'RAIN', 'MINE',
] as const;
export type DeliveryId = (typeof DELIVERIES)[number];

export const MODIFIERS = [
  'SPLIT_3', 'BOUNCE_2', 'PIERCE_ARMOR', 'DELAY_NOVA',
  'HOMING_ARC', 'GRAVITY_VORTEX', 'CHAIN_CATALYST', 'GIGANTIFY',
] as const;
export type ModifierId = (typeof MODIFIERS)[number];

export const REACTIONS = [
  'FIRE_TORNADO', 'DEEP_FREEZE', 'ELECTRO_CHAIN', 'THERMAL_SHOCK',
  'CRYSTAL_RESONANCE', 'METEOR_SINGULARITY', 'MIST_VEIL',
] as const;
export type ReactionId = (typeof REACTIONS)[number];

export interface SpellSpec {
  element: ElementId;
  delivery: DeliveryId;
  modifiers: [ModifierId | null, ModifierId | null, ModifierId | null];
}

// Wire format: docs/WS_CONTRACT.md
export const SPELL_POSES = [
  'IDLE', 'BOW_DRAWING', 'BOW_RELEASE', 'ZOLTRAAK_BEAM', 'EARTH_SHATTER', 'BARRIER_SHIELD',
] as const;
export type SpellPose = (typeof SPELL_POSES)[number];

export interface PoseMessage {
  v: 1;
  type: 'pose';
  seq: number;
  t_ms: number;
  tracking: boolean;
  spell_pose: SpellPose;
  charge: number;
  aim_dir: [number, number, number];
  hand_pos: { left: [number, number, number] | null; right: [number, number, number] | null };
  element: ElementId | null;
  cast_trigger: boolean;
}

export type GameEvents = {
  'spell:cast': { spell: SpellSpec; origin: Vec3; direction: Vec3; charge: number };
  'terrain:impact': { position: Vec3; radius: number; depth: number; element: ElementId };
  'reaction:triggered': { reaction: ReactionId; position: Vec3 };
  'damage:dealt': {
    targetId: string; amount: number; element: ElementId; position: Vec3; isCrit: boolean;
  };
  'player:hit': { amount: number; element: ElementId };
  'monster:partBroken': { monsterId: string; partId: string; position: Vec3 };
  'monster:died': { monsterId: string; position: Vec3; level: number; isBoss: boolean };
  'loot:collected': { xp: number; modifier: ModifierId | null };
  'camera:impulse': { hitStopSeconds: number; shake: number };
};

export interface WorldQuery {
  heightAt(x: number, z: number): number;
  biomeAt(x: number, z: number): BiomeId;
}

/** Live input, updated in place. Modules read it and never write it. */
export interface InputState {
  moveX: number;
  moveY: number;
  jump: boolean;
  yaw: number;
  pitch: number;
  element: ElementId;
  barrier: boolean;
  forgeOpen: boolean;
}

export type VfxKind =
  | 'circle' | 'bow' | 'barrier' | 'arrow' | 'beam' | 'orb' | 'lance' | 'rain_drop' | 'mine';

export interface VfxHandle {
  /** For a beam, `scale` is its length. Otherwise it is a size multiplier. */
  set(position: Vec3, direction: Vec3, scale: number): void;
  setCharge(charge: number): void;
  /** Fades out and returns to the pool. The handle must not be used afterwards. */
  release(): void;
}

/** Drawn by the vfx module, driven by spells. Reactions are drawn from `reaction:triggered`. */
export interface VfxApi {
  attach(kind: VfxKind, element: ElementId, position: Vec3, direction: Vec3, scale: number): VfxHandle;
  burst(kind: 'impact' | 'shatter' | 'nova', element: ElementId, position: Vec3, radius: number): void;
}

export interface GameContext {
  scene: Scene;
  camera: Camera;
  physics: World;
  events: EventDispatcher<GameEvents>;
  world: WorldQuery;
  input: Readonly<InputState>;
  vfx: VfxApi;
}

// Every module exposes a factory `(ctx: GameContext) => GameSystem`; main.ts composes them.
export interface GameSystem {
  update(dt: number): void;
  dispose(): void;
}
