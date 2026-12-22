# Spell Grammar

A spell is `Delivery × Element × up to 3 Modifiers`. IDs live in `contracts.ts`.

**Count:** 9 deliveries × 7 elements × 165 modifier loadouts = **10,395 spells**. Slot order does not matter and
repeated modifiers stack, so 165 is the number of multisets of 0 to 3 items from 8.

## Deliveries

| ID | Class | Behaviour |
|---|---|---|
| `ARROW` | Projectile | Fast and precise, scales most with charge |
| `ORB` | Projectile | Slow, explodes on impact |
| `LANCE` | Projectile | Heavy spear, high break damage |
| `RAIN` | Projectile | Several small hits falling on the aimed area |
| `BEAM` | Ray | Instant straight line (Zoltraak) |
| `SHATTER` | Area | Ground shock wave with the largest crater |
| `NOVA` | Area | Burst around the caster |
| `MINE` | Area | Placed on the ground, triggers on proximity |
| `BARRIER` | Shield | Hexagon shield that blocks frontal attacks |

## Modifiers

Every modifier must visibly change every delivery class.

| ID | Projectile / Ray | Area | Barrier |
|---|---|---|---|
| `SPLIT_3` | 3 at 45% damage each | 3 smaller areas | 3 small orbiting shields |
| `BOUNCE_2` | Ricochets twice | Repeats twice, weaker | Reflects 2 projectiles |
| `PIERCE_ARMOR` | Passes through, ignores part armour | Ignores part armour | Shield bash ignores armour |
| `DELAY_NOVA` | Second burst after 0.8 s | Second burst after 0.8 s | Bursts when it ends |
| `HOMING_ARC` | Curves to the nearest target | Centre shifts to the nearest target | Turns to face attackers |
| `GRAVITY_VORTEX` | Pulls enemies to the impact | Pulls enemies to the centre | Pulls projectiles into the shield |
| `CHAIN_CATALYST` | Jumps to 2 targets | Jumps to 2 targets | Retaliates against 2 attackers |
| `GIGANTIFY` | 1.6× size, 1.3× damage, slower | 1.6× radius, 1.3× damage | 1.6× size and durability |

Stacked `SPLIT_3` multiplies: 3, 9, then at most 27 projectiles per cast. Ricochets and chain jumps do not split again.

## Element matchups

Rows attack, columns defend.

| | earth | water | wind | fire | ice | lightning | gravity |
|---|---|---|---|---|---|---|---|
| **earth** | 0.6 | 0.6 | 1.0 | 1.5 | 1.0 | 1.5 | 0.6 |
| **water** | 1.5 | 0.6 | 1.0 | 1.5 | 0.6 | 0.6 | 1.0 |
| **wind** | 1.0 | 1.0 | 0.6 | 0.6 | 1.5 | 1.5 | 0.6 |
| **fire** | 0.6 | 0.6 | 1.5 | 0.6 | 1.5 | 1.0 | 1.0 |
| **ice** | 1.0 | 1.5 | 0.6 | 0.6 | 0.6 | 1.0 | 1.5 |
| **lightning** | 0.6 | 1.5 | 0.6 | 1.0 | 1.0 | 0.6 | 1.5 |
| **gravity** | 1.5 | 1.0 | 1.5 | 1.0 | 0.6 | 0.6 | 0.6 |

Each element beats 2, is resisted by those that beat it, and resists itself. No element is strictly best.

## Damage

`base × (0.5 + 0.5 × charge) × modifiers × matchup × weakPoint × reaction`

`weakPoint` is 2.0 on a weak point, otherwise 1.0.

## Reactions

A hit leaves its element on the target for 4 seconds. A second element that forms a pair triggers the reaction and
clears both. Order does not matter. The same target cannot react again for 1 second.

| Pair | Reaction | Effect |
|---|---|---|
| fire + wind | `FIRE_TORNADO` | Moving tornado, burns and lifts for 3 s |
| water + ice | `DEEP_FREEZE` | Frozen for 2.5 s. The next earth hit or `LANCE` shatters for 2.2× |
| water + lightning | `ELECTRO_CHAIN` | Arcs to up to 4 nearby targets, further on wet ones |
| fire + ice | `THERMAL_SHOCK` | 1.8× burst, large break damage |
| earth + lightning | `CRYSTAL_RESONANCE` | Crystals grow and pulse 3 times |
| gravity + earth | `METEOR_SINGULARITY` | Pulls in debris, then drops a meteor with a large crater |
| water + wind | `MIST_VEIL` | Mist for 5 s, monsters inside lose their target |

The 1.5 / 0.6 / 1.0 multipliers, 2.2× shatter and 2.0× weak point come from the brief. Which element beats which, and all
other numbers, are starting values to tune.
