# Avatar examples: from generated layers to a checked rig

Two characters shipped in the dialog tour were built the way
[`skills/robla/SKILL.md`](../skills/robla/SKILL.md) (*Building a skeletal tour
character*) describes: layer images are generated externally with an image
model, registered against their parent images, assembled onto a rig, packed,
and verified. This page records those two builds as worked examples — what
each buildscript does, where its output went, and how to check the result.

## Shared route

Both examples follow the same downstream steps once generated layers exist:

1. A master portrait is the coordinate and colour reference. Generate each
   layer on the same canvas with real alpha (no white background); keep every
   layer whole, with hidden areas drawn in.
2. Register each generated layer against its parent with
   `avatars/tools/register.mjs`. Mind the unit flip: `register.mjs` reports
   `scale` as parent pixels per layer pixel, while `packAvatar`'s
   `placement.scale` expects `1 / scale` — the builds below encode this in an
   `onCanvas` helper.
3. Assemble the rig from the layers (the standard upright `bipedRig` in
   `avatars/tools/biped.mjs` where it fits), cut foreground/background parts
   with `avatars/tools/cut.mjs`, and add maps (`depth.png`, `mass.png`) where
   the character needs parallax or soft-tissue motion.
4. Pack with `packAvatar` / `writeAvatar` (or `robla avatar-pack`); WebP
   atlases need `ffmpeg` with libwebp in `PATH`.
5. Verify with `robla avatar-check <avatar.json>` and visually in the real
   WebGL renderer (`examples/avatar/check.html`, `examples/avatar/live.html`).
   Catalog/loading stills (`stand.webp`, `portrait.jpg`, `face.jpg`) are
   captured from the live render, never from the raw master.

## Example 1: Jade dinosaur (`dino`)

- Buildscript: [`avatars/jade-dinosaur/build.mjs`](../avatars/jade-dinosaur/build.mjs)
  — generated layer images, registered by `avatars/tools/register.mjs`, placed
  on the approved full-body master and put on the standard upright rig.
- Sources are read from `DINO_SOURCES` (default `tmp/avatar-dino/sources`);
  set `DINO_OUT=examples/dialog-tour/assets/dino` to write the tour assets
  directly.
- Shipped output: `examples/dialog-tour/assets/dino/avatar.json` with
  `atlas.webp` variants (1024/1536/full) plus `portrait.jpg`, `face.jpg`,
  `layers.jpg`, and `stand.webp` previews.

```sh
DINO_SOURCES=<generated-layer-images> DINO_OUT=examples/dialog-tour/assets/dino \
  node avatars/jade-dinosaur/build.mjs
npx robla avatar-check examples/dialog-tour/assets/dino/avatar.json
```

Current check result: `robla avatar-check OK` — 5 mouth positions, 3 physics
chains, 4 inner-parallax layers.

## Example 2: Coffee rocker (`rocker`)

- Buildscript: [`avatars/coffee-rocker/build.mjs`](../avatars/coffee-rocker/build.mjs)
  — mouthless static head base with separate mouth layers, arm bases between
  torso and head with foreground hands/mug, rigid goggles with a far strap,
  2-wisp physics steam, upward-gaze eyelid lift, depth-map inner parallax,
  and a soft-tissue mobility map (`mass.png`).
- Sources are read from `ROCKER_SOURCES` (default `tmp/avatar-rocker/sources`);
  output defaults to `examples/dialog-tour/assets/rocker`.
- Shipped output: `examples/dialog-tour/assets/rocker/avatar.json` with
  `atlas.webp` variants plus `portrait.jpg`, `face.jpg`, `layers.jpg`, and
  `stand.webp` previews.

```sh
ROCKER_SOURCES=<generated-layer-images> node avatars/coffee-rocker/build.mjs
npx robla avatar-check examples/dialog-tour/assets/rocker/avatar.json
```

Current check result: `robla avatar-check OK` — 5 mouth positions, 5 physics
chains, 9 inner-parallax layers.

## What these examples do not prove

- **The generated layer PNGs are not in Git.** Both builds read a sources
  folder outside the repo (see `DINO_SOURCES` / `ROCKER_SOURCES` above). The
  shipped `avatar.json` and atlases are reference outputs you can check and
  render today; the buildscripts show the downstream assembly once a sources
  folder exists.
- **No specific image generator is prescribed.** The bundled skill says "via
  the image model" on purpose: what matters for the rig is that layers arrive
  on the right canvas with real alpha and register cleanly against their
  parent. The anime-bust prompt in
  [`examples/avatar/template/README.md`](../examples/avatar/template/README.md)
  is a separate starting template for the example rig, not one of the checked
  dialog-tour characters above.

For the format itself see [avatars.md](./avatars.md); for the authoring rules
behind these builds see
[`skills/robla/SKILL.md`](../skills/robla/SKILL.md).
