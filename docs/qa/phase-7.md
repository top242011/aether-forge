# Phases 2-7 QA

Machine: MacBook with Apple M3 (8 GB), Chrome, 1710×903 at 2× pixel ratio, 15 monsters in the field.

## Frame rate

| Case | Machine quiet | Other programs busy (load 13-28) |
|---|---|---|
| Standing still | 60.2 FPS | 50.8 FPS |
| Casting without pause | 59.2-60 FPS | 44.6 FPS |
| Walking across chunks | not measured | 56.8 FPS |
| Walking and casting | not measured | 50.9 FPS |
| Heaviest spells (27 arrows, 27 raindrops, split nova, 9 beams), free mana | 45.2-49.4 FPS | 34.2 FPS (27 arrows) |

The quiet figures come from the development build before the final merge, the busy ones from the final production build.
The 27-arrow run was made while the load was rising, so it is a lower bound. Draw calls peaked at 160.
Single frames of 70-115 ms still occur, mostly when craters rebuild terrain. How much is machine load is not settled.

## Played

- All seven elements in `?gallery=<element>`: distinct shapes, no pure black, glow on cores only.
- Scripted 38 s fight: 32 casts, 6 kills, 2 broken parts, 4 reactions, loot, a level-up, a death and the respawn.
- Boss bar, Forge names, numbers and hints, Test Fire, `Tab` and `Esc`.
- Vision server replaying synthetic gestures: bow, beam, barrier and shatter all cast in the game.

## Found on a real GPU and fixed

- NaN pixels from the fog conversion, spread over the screen by bloom.
- The HDR composer ran at about 30 FPS. Glow is now a half-resolution pass of the effects alone.
- The first cast stalled for 192 ms while shaders compiled.
- Test Fire went off behind the Forge. The Forge now closes first.

## Open

- MediaPipe with a real camera has not been run on macOS, and gestures are not calibrated on a person.
- Mouse look with real pointer lock has not been tried by hand.
- Lost HP comes back only by levelling up (+10) or dying.
- Monsters have no body, so the player can walk through them.
- Walls do not block area hits.
- Balance numbers are untuned.
- In one replay cycle the held barrier was raised twice. Cause not traced; the machine was overloaded.
- Ruins collapse whole, and the crater list per chunk has no limit.
