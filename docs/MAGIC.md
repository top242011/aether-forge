# Magic: the lore and how to cast by hand

**Status: built, not yet tried by a player in front of a camera.** Personal seals are not built.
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

| Delivery | Movement |
|---|---|
| Arrow | Draw a bow, open the drawing hand |
| Beam | Push the right palm straight ahead, left hand down or in the loom |
| Shatter | Both hands above the head, slam down |
| Barrier | Both palms ahead at chest height, less than a shoulder width apart or with straight arms, held |
| Lance | Punch the right fist straight ahead |
| Orb | Throw overhand: right hand bent beside the head, then ahead |
| Rain | Right arm straight up, held |
| Nova | Arms crossed on the chest, then flung wide |
| Mine | Both hands in the loom, then joined low in front, held |

## Personal seals

A player can later teach the game any strange pose, for example a ninja seal, and bind it to one whole spell sentence.
It is a shortcut through the Weave, not a new kind of magic, so it costs the same mana.

## Measured, and still to check

- Roots on photos of people not used for tuning (HaGRID): 255 of 285 right, 22 read as nothing, 8 as another root.
  Weakest are Link (21 of 30) and Thread (22 of 29). Not yet tried on live video of a player.
- Leaf needs the fingers spread. Three may be index, middle and ring, or thumb, index and middle.
- A misread must be seen before the release, so the HUD shows the woven sentence. Lowering both hands for a second drops
  the knots.
- Forming roots must cast nothing. Raising and lowering the hands of 536 photographed people, with invented movement
  between: one hand gave 2 casts, both hands 8. Two open hands are most at risk, because they resemble a barrier.
- Orb, Beam and Lance all end with an arm ahead, so where the arm came from decides.
- Mine starts in the loom because hands joined on a desk look the same. It needs the waist in the picture, which a seated
  player may not have.
- The releases are tested on simulated arms only, and their thresholds are to be tuned on recordings of players.
