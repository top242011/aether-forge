# Magic: the lore and how to cast by hand

**Status: agreed, being built.**
The spells themselves are in [SPELL_GRAMMAR.md](SPELL_GRAMMAR.md); this adds a way to speak them with two hands.

## Lore: the Weave

The world is woven from seven threads: earth, water, wind, fire, ice, lightning and gravity. Monsters are knots where
threads tangled. A mage is a weaver, and the two hands do different work:

- The **left hand holds** a thread. It says what the spell is made of.
- The **right hand knots** it. It says how the thread behaves.
- The **body lets go**. The release says what shape the spell takes in the world.

There are eight **roots**, the oldest hand shapes. Each root is one idea, and each hand reads it in its own way.
Reactions follow from the same story: two threads left on one target tangle, and the tangle bursts.

## The eight roots

| Root | Shape | Idea | Left hand: element | Right hand: knot |
|---|---|---|---|---|
| Stone | Fist | Closed, kept | Earth | Delay (`DELAY_NOVA`) |
| Needle | Index finger | A point | Fire, a candle flame | Pierce (`PIERCE_ARMOR`) |
| Fork | Index and middle | Two ways | Lightning | Bounce (`BOUNCE_2`) |
| Wave | Three fingers | Three crests | Water | Split (`SPLIT_3`) |
| Leaf | Open hand, fingers spread | Wide | Wind | Gigantify (`GIGANTIFY`) |
| Thread | Thumb and index touch, others straight | Held finely | Ice, a caught snowflake | Homing (`HOMING_ARC`) |
| Horns | Index and little finger | Two bodies pulling | Gravity | Vortex (`GRAVITY_VORTEX`) |
| Link | Thumb and little finger | Joined ends | None | Chain (`CHAIN_CATALYST`) |

## A cast

`left root (once) → 0 to 3 right roots → release`

- **The loom:** roots count only with the hand up beside its own shoulder, elbow bent, between chest and nose height,
  held for about 0.25 s. Elsewhere a hand is free, so holding the bow in a fist does not choose earth.
- The element stays until another is chosen, as with keys `1`-`7`. Both hands may form roots at the same time.
- The same knot twice needs the hand to change or leave the loom in between. A fourth knot is ignored.
- Knots need an owned modifier, as in the Forge. They are used up by the cast, and fade 6 s after the last one.
- Opening the hand to push it is not a Leaf. A root with the release's own hand shape does not count when it was formed
  just before the release: Leaf for Beam and Barrier, Stone for Lance, Orb and Arrow.
- With no knots, the forged modifiers apply, as today.

Example: left Needle, right Wave, right Thread, push the palm: three homing beams of fire.

**To learn:** 8 shapes and 9 releases, 17 in all, for all 10,395 spells.

## Releases

| Delivery | Movement | State |
|---|---|---|
| Arrow | Draw a bow, open the drawing hand | Exists |
| Beam | Push the right palm straight ahead, left hand down or in the loom | Exists; today the left hand must be down |
| Shatter | Both hands above the head, slam down | Exists |
| Barrier | Both palms ahead at chest height, held | Exists |
| Lance | Punch the right fist straight ahead | New |
| Orb | Throw overhand: right hand bent beside the head, then ahead | New |
| Rain | Right arm straight up, held | New |
| Nova | Arms crossed on the chest, then flung wide | New |
| Mine | Both hands together, low in front | New |

## Personal seals

A player can later teach the game any strange pose, for example a ninja seal, and bind it to one whole spell sentence.
It is a shortcut through the Weave, not a new kind of magic, so it costs the same mana.

## Measured, and still to check

- Roots on photos of people not used for tuning (HaGRID): 255 of 285 right, 22 read as nothing, 8 as another root.
  Weakest are Link (21 of 30) and Thread (22 of 29). Not yet tried on live video of a player.
- Leaf needs the fingers spread. Three may be index, middle and ring, or thumb, index and middle.
- A misread must be seen before the release, so the HUD shows the woven sentence. Lowering both hands for a second drops
  the knots.
- Orb against Beam and Lance: all end with an arm ahead, so the starting position must decide.
- Mine needs the waist in the picture, which a seated player may not have.
- The new releases are untested movements. Rest and ordinary gestures must cause no cast in two minutes.
