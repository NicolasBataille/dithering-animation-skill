# Perfect loops

An animation that loops without a seam replays forever without the join showing. One rule: **everything that moves is a function of `t`, periodic over `period`**.

## The rules

1. Never accumulate state (`x += speed * dt`): compute the position from `t`. The engine can jump in time (`seek`), and so can the capture.
2. Frequencies in **whole numbers of cycles per period**: `L.sin(t, 3)` comes back exactly, `Math.sin(t * 2)` does not.
3. Noise loops if it is read on a circle: `L.noise(t, seed, cycles)` or `loopNoise(phase, seed)`.
4. Movement along a closed circuit: `u = L.saw(t, n)` then `K.follow(obj, path, u)`. On an open route: back-and-forth (`L.pingpong`), or leave the frame and come back from the other side.
5. Walk cycles: a whole number of steps per lap (`Math.round(length / stride)`).
6. Rotations: turn by an angle that leaves the shape identical (a wheel with 12 spokes in alternating colours: 2/12 of a turn per period).
7. Scrolling: shift by a whole multiple of the pattern width.
8. Random draws happen in `build`/`setup` with `k.rng` (fixed seed), never in `update`/`draw`.

## Gentle motion, never stiff

- Replace linear ramps with `ease.inOutSine` or `L.wave` (start and end at zero speed).
- Add pauses: a schedule by phase slices (climb 0–40 %, pray 40–50 %, walk down 50–90 %, turn round 90–100 %).
- Varying speed on a circuit: `u = ph + sin(2π·2·ph)·0.9/(2π·2)` slows down twice per lap (the derivative stays positive); scale the leg animation with the speed.
- Layer two close frequencies (`L.sin(t, 3) + 0.4 * L.sin(t, 5)`) to break the regularity.
- The rhythms of the different signs of life are coprime (1, 2, 3, 5, 7): the eye never sees the loop.

## Choosing the period

| Use | Period |
|---|---|
| page background, banner | 8–16 s |
| diorama | 16–30 s |
| GIF to share | 4–8 s (fewer frames) |

## Check

- `t = 0` and `t = period` give exactly the same image (automatic test: `node --test tests/`).
- Motion between two instants: `scripts/preview.mjs` and `scripts/capture.mjs` measure it.
