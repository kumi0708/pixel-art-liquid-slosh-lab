# Pixel-Art Potion Liquid Slosh Lab

[日本語](README.md) | **English**

![Grabbing and shaking potions on a shelf](docs/img/hero.gif)

▶ **Play in your browser: https://kumi0708.github.io/pixel-art-liquid-slosh-lab/**

A lab that makes liquid slosh inside pixel-art potion bottles, written in plain JavaScript and Canvas 2D with no dependencies.
It rebuilds the technique from SpriteCook's post [Pixel art potion liquid slosh](https://www.spritecook.ai/blog/pixel-art-potion-liquid-slosh) (a Godot 4.6 implementation) from scratch for the web. The bottles, shelves and background art are all generated in code too.

**The key idea: the bottle never rotates, and there is no liquid sprite.** Each bottle has a fixed pixel mask for its interior, and every tick the code only decides *which of those pixels are liquid*. The pixel grid stays intact: no anti-aliasing, no rotation blur.

## How to play

| Input | What it does |
|---|---|
| Drag a bottle | Lift and shake it (fast left-right shakes lean it hard) |
| Release | It falls onto the shelf below, and the bottles on that shelf jolt |
| `Space` / "Knock the shelf" | Jolt every bottle at once |
| `D` | Debug view (colour-coded shading bands and the surface line) |
| "Play test path" | Replays the article's pick-up → wiggle → set-down path |
| Side panel | Change spring frequency/damping, fill, flat zone, velocity mode, etc. live |

The readout shows the selected bottle's lean angle, bounce, **liquid pixels / target**, and a scope of lean and bounce over time.

---

## Overview

Physics runs on a fixed 60 Hz tick. One tick does this:

```mermaid
flowchart LR
  A["Bottle position x, y<br/>(drag / fall / path)"] --> B["Finite differences<br/>velocity, acceleration"]
  B --> C["Lean spring<br/>(1.55 Hz, ζ=0.11)"]
  B --> D["Bounce spring<br/>(3.1 Hz, ζ=0.10)"]
  C --> E["Soft limit<br/>k = tan(0.85·tanh(θ/0.85))"]
  D --> F["Flat-zone check"]
  E --> F
  F --> G["Bisection on surface height<br/>(liquid pixels = target)"]
  G --> H["Classify pixels<br/>body/dark/light/surface/back/bubble"]
  H --> I["Composite<br/>back glass → liquid → front glass"]
```

This is not a fluid simulation. The surface is treated as **one line (a slope plus a bump in the middle)**, moved by **two damped springs**. A potion is only a few hundred pixels, so repainting every pixel on the CPU each tick is cheap: about 0.34 ms per frame for update plus render of the whole 8-bottle scene in Node.

---

## 1. Generating the bottle sprites

| ① Finished empty bottle | ② Inside of the shape function | ③ Mask, eroded by 1 px |
|:-:|:-:|:-:|
| ![](docs/img/pipe-1-sprite.png) | ![](docs/img/pipe-2-inside.png) | ![](docs/img/pipe-3-mask.png) |
| Outline, glass wall, cork, highlights | Light blue = glass, brown = cork, black = outline | White = pixels liquid may use, red = glass wall that was eroded away |

A bottle shape is a function that answers "is the pixel centre (x+0.5, y+0.5) inside?" ([src/bottles.js](src/bottles.js)). It is just unions of circles, ellipses and trapezoids.

```js
round: {
  w: 27, h: 42,
  glass: (px, py, cx) =>
    (inY(py, 3, 6) && ad(px, cx) < 5.2) ||   // rim
    (inY(py, 5, 17) && ad(px, cx) < 3.2) ||  // neck
    circ(px, py, cx, 28.5, 13.3),            // round body
}
```

Two details make the shapes read cleanly as pixel art:

- **Widths are odd**, so there is a single centre column and the bottle is symmetric.
- **Half-widths end in .2** (e.g. `3.2`). If a pixel centre landed exactly on a boundary, which side it falls on would be ambiguous and the left and right halves could differ.

From the shape, these layers are built:

| Layer | How |
|---|---|
| **Outline** | Pixels outside the silhouette with a 4-neighbour inside it → diagonals become 1-px lines |
| **Mask** | (inside − cork), **eroded by 1 px with 4-neighbour erosion** (a pixel stays only if up, down, left and right are inside). The removed 1-px ring is the visible glass wall |
| **Glass wall** | Inside but not in the mask. Top edge bright, left side light cyan, right side dark blue, bottom dark (translucent) |
| **Back glass** | The mask filled with translucent dark navy, a bit darker toward the bottom. Drawn **behind** the liquid |
| **Front glass** | Outline, wall, cap and highlights. Drawn **over** the liquid |

Caps come in three kinds: cork, metal screw cap, and wax seal with drips. Here are all eight bottles: mask / empty / filled.

![Eight bottles: mask, empty, filled](docs/img/bottles.png)

## 2. Volume is a pixel count

`fill` is a fraction of the mask's pixel count. It is turned into a target once:

```
amount = round(fill × mask pixel count)
```

From then on the surface height is searched so that **there are exactly `amount` liquid pixels no matter how far it leans** (see section 4). That removes the "liquid grows or shrinks when tilted" look.

## 3. Two damped springs

The bottle position (x, y) is differenced twice every tick to get velocity and acceleration. The host code (dragging and so on) only has to supply a position.

```
vx = (x − last x) / dt        ax = (vx − last vx) / dt     (same for y)
```

### Lean spring (side to side)

| Parameter | Value |
|---|---|
| Frequency | 1.55 Hz |
| Damping ratio ζ | 0.11 |
| Target | `ax / 2600` (2600 px/s² of sideways acceleration → 1 rad) |
| Substeps | 4 per tick (h = dt/4) |

```js
kt = (2π·1.55)²,  ct = 2·0.11·√kt
tiltSpeed += (kt·(ax/2600 − tilt) − ct·tiltSpeed) · h
tilt      += tiltSpeed · h
```

When it is used, a **soft limit** `t = 0.85·tanh(tilt / 0.85)` is applied and the slope is `k = tan(t)`. However hard you shake, the lean saturates smoothly at about 49° instead of hitting a hard stop.

### Bounce spring (the bump in the middle)

| Parameter | Value |
|---|---|
| Frequency | 3.1 Hz |
| Damping ratio ζ | 0.10 |
| Drive | `−ay × 0.2` |

```js
bobSpeed += (−kb·bob − cb·bobSpeed − ay·0.2) · h
bob      += bobSpeed · h
```

`bob` is how far the centre of the surface moves. It is added as a cosine bump across the mask width: `b · cos(π·dx / (halfW + 0.5))`. Setting a bottle down produces a large negative `ay` for one tick, so the middle of the surface bounces.

### Lean from acceleration, not velocity

![Left: lean from acceleration (correct). Right: lean from velocity (common mistake)](docs/img/accel-vs-velocity.gif)

Both bottles follow the same constant-speed drag. **Left (acceleration)** only sloshes when it starts and stops, and stays level while moving at a steady speed. **Right (velocity)** stays tilted for the whole move and does not read as liquid. A real cup carried at a steady speed has a level surface too. Try the "Lean from velocity" checkbox in the demo.

### Smoothing the drag input

Pointer positions arrive in discrete steps at 60–120 Hz, and differencing them raw gives acceleration spikes. A held bottle follows the pointer exponentially (`x += (target − x)·(1 − e^(−28·dt))`), which smooths both the feel of the drag and the acceleration.

## 4. Finding the surface height by bisection

The surface (y points down) is:

```
y = level + k·(x − midX) + b·cos(π·(x − midX)/(halfW + 0.5))
```

and **a pixel is liquid if its centre is below that line**. The springs give `k` (slope) and `b` (bump), so `level` is the only unknown. Raising `level` can only reduce the liquid count, so a **bisection** finds the level where the count equals `amount`.

![Bisection in action](docs/img/bisection.gif)

- The search runs from `−2 × bottle height` to `3 × bottle height`, halving 24 times.
- White line = level being tried, yellow = pixels that would be liquid, bottom bar = liquid fraction (the white tick is the target). Blue and red lines are the ends of the search range.
- At the end it keeps whichever of `lo` and `hi` gives a count closer to the target. **A flat surface can only sit on whole rows**, so this step matters.

The count stays exact while tilting (round flask, target 314 px):

![Volume stays constant as the lean changes](docs/img/tilt-strip.png)

| Lean | −43.2° | −29.6° | −13.9° | 0° | 13.9° | 29.6° | 43.2° |
|---|---|---|---|---|---|---|---|
| Liquid pixels | 314 | 314 | 314 | **303** | 314 | 314 | 314 |

Only the flat case is 303: a flat surface moves a whole row (about 22 px) at a time, and the row boundary closest to 314 is 303. The article reports the same kind of error at rest.

## 5. Flat zone: draw nearly-still liquid flat

![Left: no flat zone. Right: flat zone](docs/img/flat-zone.gif)

As the slosh dies down, the lean becomes tiny but the surface pixels keep flicking up and down by one row (left). So drawing uses two rules (right):

- if the surface rises less than **0.55 px** across the half-width (`|k|·halfW`), set `k = 0`
- if `|bob|` is less than **0.5 px**, set `b = 0`

The spring state itself is untouched. Only the drawing is flattened.

## 6. Give every pixel a role, then paint

| ④ Body colour only | ⑤ Bands colour-coded (debug) | ⑥ Final | ⑦ Leaning |
|:-:|:-:|:-:|:-:|
| ![](docs/img/pipe-4-fill.png) | ![](docs/img/pipe-5-bands.png) | ![](docs/img/pipe-6-final.png) | ![](docs/img/pipe-7-tilted.png) |

Each liquid pixel gets a role from the mask around it (later rules win):

| Role | Debug colour | Rule |
|---|---|---|
| Body | grey | every liquid pixel |
| Dark band | blue | no mask pixel 1 or 2 px to the right, or none 1 px below (a 2-px right wall and a 1-px bottom) |
| Light band | yellow | no mask pixel 1 px to the left |
| Surface line | red | the pixel above is in the mask but not liquid (top of each column) |
| Back face | green | the empty glass pixel right above a surface pixel; reads as the far side of the liquid |
| Bubble | white | only drawn on body pixels |

Because the light direction is fixed (bright left, dark right), the liquid keeps a consistent 3D look whatever shape it takes. Each potion uses only six colours.

![Normal view and debug view (cyan line = analytic surface)](docs/img/closeup.gif)

On the right is the debug view. The cyan line is the surface computed from the formula, and you can see a pixel becomes liquid when its centre is below the line.

### Bubbles

Six per potion. Single pixels rise from the bottom at 7–12 px/s on their own 2.5–5.5 s loops. They are **only drawn on body pixels**, so they vanish naturally at the surface and over the bands.

### Highlights go last

The glass highlights (a vertical streak on the left and a dot on the upper right) live in the front layer and are drawn **over** the liquid, so the glass still reads as glass when it is full.

## 7. Behaviour on the shelf

- **Landing kick**: setting a bottle down gives the other bottles on that shelf about 2 rad/s of lean speed with a random sign and 20 px/s of bounce speed (scaled by distance and drop speed, weaker on the other shelf). They also hop 1 px and rattle 1 px sideways for a few frames (visual only).
- **Magic glow**: some potions glow with two flat colour rings. The glow **stays at the shelf spot, not on the bottle**: it shrinks in steps when lifted and comes back when set down (a glow that follows the bottle looks stuck to it). Sparkles pop up at random on the glow ring.
- **Shadow**: the contact shadow narrows and fades with height and is drawn on the shelf the bottle will land on.
- **Placement**: on release the bottle drops at the nearest spot that does not overlap another bottle or prop.

## 8. Background art (all procedural)

![The full scene](docs/img/hero.png)

| Element | Technique |
|---|---|
| Light | Three candles (Gaussian falloff) + moonlight from the window + vignette, baked once into a **light map** |
| Stone wall | Per-brick tone, bevelled top edge, mortar, cracks → multiplied by the light map and quantised into a 9-step ramp with **4×4 Bayer dithering** |
| Wooden shelves | Top face, bright front edge, sine-wave grain, knots, dark underside → same ramp + dither; iron brackets |
| Props | Books, a book stack, a crystal ball, candles. Light is **stepped into 7 levels** before it is applied, to keep the colour count down |
| Window | Arched window, dithered night-sky gradient, stars, a crescent-shaded moon, mullions |
| Animation | Candle flames (3 poses) with two-step halos, dust motes that only show in the light, ivy, cobwebs |

Dithering mixes neighbouring ramp steps instead of adding new colours, so gradients keep the limited-palette look.

## 9. Comparison with the article (test path)

The round flask replaying the article's path (lift → wiggle left and right → hold → set down):

![Position, lean and bounce on the test path](docs/img/spring.svg)

| Measure | This repo | Article |
|---|---|---|
| Max lean | **44.2°** | about 44° |
| Centre bounce after landing | **1.44 px** | 1.44 px |
| Flat for good | 3.95 s (1.75 s after landing) | 1.50 s after landing |

With the same constants, the motion closely matches the article.

---

## Files

```
index.html            The page (UI switches between Japanese and English)
style.css
src/
  raster.js           RGBA raster, alpha compositing, Bayer dither, RNG
  bottles.js          Bottle shape functions and sprite generation (outline, wall, mask, glow rings)
  liquid.js           ★ The liquid: two springs, bisection, pixel roles, bubbles
  testpath.js         The article's test path (smootherstep)
  scene.js            Shelf scene: background art, drag / fall / landing, glow, shadows
  main.js             Browser side: canvas, input, fixed tick, panel, i18n
tools/
  figures.mjs         Generates every README figure (runs the same engine in Node)
  gif.js / png.js     Dependency-free GIF (LZW, frame diff) and PNG encoders
  serve.mjs           Static server for local preview
docs/img/             Generated figures
```

The engine (`raster.js` to `scene.js`) has no DOM dependency, so the same code runs in the browser and in Node. Every GIF and PNG in this README was drawn by `tools/figures.mjs` with that code.

## Run locally

No build step. It uses ES modules, so open it through a static server:

```bash
node tools/serve.mjs 8080
```

Then open http://localhost:8080. To regenerate the figures:

```bash
node tools/figures.mjs
```

## Credits

- Technique: SpriteCook, “[Pixel art potion liquid slosh](https://www.spritecook.ai/blog/pixel-art-potion-liquid-slosh)” (2026-11-26). The spring constants, bisection, band rules and landing kicks follow that post. The code and art in this repo were written independently.
- License: [MIT](LICENSE)
