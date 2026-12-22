# Biomes and Monsters

## Biomes

Two low-frequency noise fields, temperature and moisture, each from 0 to 1. Weights blend across a 0.1-wide band, so
height, ground colour and prop density change gradually.

| Biome | Rule | Look | Destructible props |
|---|---|---|---|
| `frost_plains` | temperature < 0.35 | Snow, pale blue shade, drifting flakes | Crystal trees, ice boulders |
| `ancient_ruins` | otherwise, moisture < 0.45 | Dry grass, warm stone, moss | Towers, arches, pillars |
| `sunlit_meadow` | otherwise | Tall wind-swept grass, flowers, soft clouds | Modular trees, rocks |

The player always spawns in a meadow. Trees break into trunk, branch and canopy pieces. Ruins break block by block.

## Monster anatomy

Three levels, built by `MonsterFactory` from a seed:

```
Torso ─ sockets ─► BodyPartNode ─ sockets ─► SubPartSpec
                   head                      horns, eyes, jaw
                   arms                      pauldrons, elbow spikes, claws / fused weapon
                   legs                      claws, knee plates
                   back                      crystal wings, halo
                   tail                      segments, stinger
torso itself                                 core_glow
```

```ts
interface SubPartSpec {
  id: string;
  kind: string;
  socket: string;
  mirrorX: boolean;
  scale: number;
  isWeakPoint: boolean;    // 2.0x damage
  breakHp: number | null;  // null = cannot be broken off
  motion: 'breathe' | 'swing' | 'float_orbit' | 'flap' | 'wag' | null;
}
interface BodyPartNode extends SubPartSpec { children: SubPartSpec[] }
interface MonsterBlueprint {
  seed: number; level: number; isBoss: boolean;
  element: ElementId; torso: string; parts: BodyPartNode[];
}
```

- Every monster has at least one weak point that is visible from the front.
- `mirrorX` parts come in pairs. Asymmetry is limited to one feature per monster, such as an oversized boss arm.
- Part materials use the element palette. Weak points use `core` with bloom.

### Breaking parts

At 0 `breakHp` the part and its children leave the monster and become pooled Rapier debris with the hit's impulse.
A broken arm removes that arm's attack, broken legs slow the monster, and broken wings ground it.
Part damage also counts towards the monster's HP and the boss Break Bar.

## By biome

| Biome | Elements | Archetypes | Boss |
|---|---|---|---|
| `sunlit_meadow` | wind, water, fire | Horned beast, winged stalker | Antlered guardian |
| `ancient_ruins` | earth, lightning, gravity | Stone golem, floating sentinel | Golem with one giant arm |
| `frost_plains` | ice, water, gravity | Crystal wolf, ice wraith | Winged frost drake |

## AI

| State | Enters when | Leaves when |
|---|---|---|
| `PATROL` | Spawn, or target lost | Player within 18 units and visible |
| `AGGRO` | Player noticed | In attack range, or player beyond 30 units |
| `TELEGRAPH` | In range and off cooldown | After 0.8 s (boss 1.2 s). A red ground ring shows the exact hit area |
| `ATTACK` | Telegraph finished | Animation ends, back to `AGGRO` |
| `STAGGER` | Break Bar full, part broken, or strong knockback | After 1.5 s (boss 4 s) |

The hit area is fixed when the telegraph starts, so moving out of the ring always avoids the attack.
At most 15 monsters are active, spawning in loaded chunks at least 20 units from the player.

## Loot and levels

- XP orbs are pulled in within 5 units, or from any range by a gravity spell.
- XP for the next level: `100 × level^1.5`. Each level gives +10 HP, +5 mana and +4% damage.
- Modifier drop chance: 8% normal, 100% boss. Breaking a part adds 4%.
- Monster level is `1 + floor(distance from spawn / 150)`, within 1 level of that.

All numbers here except the 2.0× weak point are starting values to tune in Phase 4.
