# Photoreal human avatars

How to build a realistic (photographic) human for robla: one generated master and same-image edits of it, cut and rigged by code. The editor serves each section below to agents through the catalog (`preset/human-photoreal-bust` and its recipes). Worked examples: `avatars/cyberpunk-woman/` (a layered human: half figure with hands and gesture poses, separate eyes, brows, nose, mouth, ear and earring, hair masses and coloured strands, a neon effect) and `avatars/school-teacher/build.mjs` (beard, depth layers, moving irises, mood warps). Tools: `avatars/tools/bust.mjs` (matte, cut, edit layers), `avatars/tools/bust-depth.mjs` (depth layers), `avatars/tools/bust-face.mjs` (irises and mood warps), `avatars/tools/bust-rig.mjs` (the bust rig), `avatars/tools/human-cut.mjs` and `avatars/tools/human-rig.mjs` (the layered human).

## Photoreal method

- One master is the only art source. Separately generated parts never share skin tone, light, grain and hair strands, so a photo is never redrawn per layer. Every pixel the rig shows is the master's or an edit's, on the master's pixel grid.
- Generation paints, code cuts. The image model makes the master and edits of it on a flat white studio background (it gives no alpha); code removes the background, splits head from torso along the jaw, and composites each edit back only where it differs from the master.
- What the rig is made of: the torso; five whole heads that differ only in the mouth (default, slight, a, ee, oh); closed lids for each face; an upper face and a closed mouth for each mood (happy, hint, wrong); optional effects drawn from the master. Eyes, brows and arms stay inside the images (see "Photoreal known limits"), unless the bust is cut into depth layers (see "Photoreal depth layers").
- Stages in the editor: S1 the master, S3 the edits and the cut, S4 the rig, S5 the checks, S6 the render review, S7 the owner's verdict.
- Generations follow the parts, never a fixed count: a bust needs about 15 (2 to 4 masters, 11 edits), a layered human one edit for each thing a moving part hides (see "Layered human"). Plan the edits before generating; image quotas are daily.

## Photoreal master brief

- Ask for: a front-facing portrait bust looking into the lens; a relaxed neutral face, lips closed, eyes open; soft even studio light; a plain pure white background; 1024x1536 portrait; no text.
- Framing (`check/framing.edges`, hard): the whole silhouette (hair, ears, both shoulders and sleeves) inside the canvas with white beyond it on the left, right and top (at least 6% of the width at each side, room above the hair); only the bottom edge cuts the figure. The workspace treats a flat background as empty, so `robla avatar-workspace` judges raw candidates directly.
- A model that keeps cutting the shoulders: attach an earlier candidate scaled down on the canvas, with flat grey where it does not reach, and ask for the same person repainted to fill that layout. Never shrink or pad a cut candidate yourself.
- Judge identity too: the face, implants, tattoos and hair streaks must stay those of the character brief. Keep the raw candidates in `candidates/`.
- Freeze the master before the first edit: every edit is made from it, and a new master makes them all stale.

## Photoreal edits

- Slots (`layers/<slot>/v1.png`, the raw image as generated): `closed`, `mouth-slight`, `mouth-a`, `mouth-ee`, `mouth-oh`, `mood-happy`, `mood-hint`, `mood-wrong`, then `closed-happy`, `closed-hint`, `closed-wrong`, each an edit of its mood image.
- One generation per dispatch, the reference image attached, the result saved without resizing or retouching.
- Common preamble: the output is an edit of the attached photo, one frame of a facial animation, identical pixel for pixel outside the named region: same person, framing, head position and angle, hair strands, skin, makeup, accessories, clothes, light and white background; no sharpening or smoothing; same size; no text. Then: change ONLY this.
- Mouths are conversational and graded: `slight` a lip gap; `a` a relaxed oval with the jaw dropping a little; `ee` a little wider with a small gap, never a grin; `oh` slightly rounded, never a pout. Nothing above the upper lip moves.
- Moods change the face only: `happy` a closed-lip smile with the cheeks lifting and the eyes narrowing; `hint` one brow raised with a small half smile; `wrong` the inner brows lifted and drawn together, lips pressed with the corners down.
- `closed-<mood>`: both eyes closed as in a blink, the brows exactly where the mood has them.
- Review each edit before cutting: the face of the master, the edit and their difference side by side. Reject an edit whose difference reaches the hair or clothes, that drifts in identity, or that `alignTo` places off the master (expect scale 1 and an offset within 2 px).

## Photoreal matte

- `removeWhiteBackground(image, { gap, reach, edgeGap, pockets, seeThrough })` makes the white studio background transparent from the canvas border and un-mixes the white from the edge pixels within `reach`.
- `pockets: { minArea, protect }` also clears white enclosed by the figure (between curls, beside the neck). Protect the face with an ellipse: eye whites, teeth and highlights are near white too.
- `seeThrough` ellipses un-mix every light pixel inside them, for curly or wispy hair that lets the background through. Keep them off piercings, metal and white clothing.
- Check the cut master on a saturated background (teal, magenta) at 100%: no white halos between curls, no holes in eyes, teeth or highlights.

## Photoreal cut

- The head is the bust above the jaw line plus a `fringe` (`headAboveJaw`). `findJaw` finds the jaw line between the neck's outlines from the shadow under the chin. Outside the neck pass the head's lower edge yourself (`line`, or a polyline per column): long hair that hangs to the shoulders, collar flaps.
- The torso is the bust below it (`torsoBelowJaw`). Between the neck columns it runs up under the head with `under`, the neck skin below the jaw shadow carried upward, so a lifted or turned head uncovers neck, never a second jaw or a hole.
- Beside the neck, `sideRunOn: [[fromX, toX, px], ...]` runs the torso up under the head's hair with the bust's own pixels (a collar, hair behind hair). Keep it short in the columns next to the face, where it would copy the cheek.
- Find what each needs on renders of the extreme poses (yaw, pitch and roll at both ends, and all at once) on a saturated background: every background-coloured wedge at the neck or the collar is a run-on that is too short.

## Photoreal edit layers

- Mouth frames: `compositeEdit(master, edit, { near, threshold, grow, feather })` with `near` a lip-sized ellipse. The difference outside it must be zero; then cut the head from it. The upper face never changes with the mouth.
- Mood faces: `editLayer(master, moodEdit, { near })` with `near` the upper face (brows, eyes, cheeks) ending above the upper lip. A band that reaches the lips shows the mood's mouth as a ghost over the speaking mouths.
- Lids: `editLayer(open, closed, { near, threshold, keepOut })`, where `open` is the face the eyes close on (the master for `closed`, the mood edit for `closed-<mood>`). Use a low threshold where lashes differ only faintly (behind tinted glass), and keep the brows out with `keepOut: browMask([open, closed], { near, seedRows, below })`: a closed edit moves its brows slightly, and those would land under the different brows of a mood. Let `below` follow a rim (a function of the column) where hair seen through glass would lead the brow search into the lashes.
- Effects drawn from the master (a glow over neon parts) go with the image they lie on: the part above the head's lower edge with the head, the rest with the torso.

## Photoreal rig

- `bustRig({ id, name, canvas, anchors, torso, head: { default, slight, a, ee, oh }, lids, moods: { happy, hint, wrong }, mouthMechanics, hair })` builds on `bipedRig` and leaves out the roles the bust keeps inside its images.
- A blink draws the lids over the eyes only, so the speaking mouth goes on during a blink.
- Each mood is `{ face, mouth, lids }`: the upper face over every mouth frame, the closed mood mouth while silent, and the mood's own closed eyes, which replace the neutral lids while the mood shows. Mood faces switch where their mouths do and never fade: the engine eases a mood over a few hundred milliseconds, and two photos half blended show doubled brows.
- `hint` is keyed on the brow angle at 1 (the rig's own `moods`), since a bust has no brows of its own to angle.
- `mouthMechanics: 'anatomical'`: the open frames drop the jaw a little (measure it: within 15% of the head height) and nothing above the eye line changes.
- `hair: { near: [x, y, r0, r1] }` bends long hair from the head (within r0 of the point) to the body (beyond r1).
- Optional extensions: effects as `add` layers on their own input, custom gestures (`gestures.custom`) such as a nod on `head.pitch` or a flare of the effect.

## Photoreal depth layers

- A head that is one image turns as a flat card, and a torso run up in a column under it shows straight edges at the neck at the smallest turn. Cut the master into parts the head turn moves at depths of their own. Choose the parts from the anatomy and the hairstyle, not a fixed count: the eyes and the nose apart from the face; the hair in front of the forehead, over the crown, and behind the ears and around the head where the hairstyle has volume there; the ears; the clothes apart from the skin.
- Order back to front: torso skin, clothes, rear hair, ears, head (the mouth frames), crown hair, eyes (the lids above them), nose, front hair.
- Two kinds of part (`avatars/tools/bust-depth.mjs`):
  - a decal lies inside the face, which keeps the master's pixels under it: its warp (`depthWarp` with an `ellipseWeight`) fades to no motion at its edge, so it slides without a seam (eyes, nose, front hair);
  - a silhouette part (ears, rear hair) moves whole, and the layer behind it reaches under it by more than their largest relative shift.
- At the outline only one layer may hold a semi-transparent pixel: two half-covering layers draw the edge too opaque. Split the silhouette into hard regions and feather only inside the figure.
- Depths as canvas units at a full turn, relative to the face (`depthWarp`'s `yaw` and `pitch`, parent the head turn): parts behind the face move against the turn (rear hair, ears), parts in front with it (the nose most). Keep them small; a photo carries no hidden sides.
- The neck belongs to the torso, never a column under the head: its outline inside the master's silhouette from under the ears into the collar; skin hidden by a beard from a clean-shaven edit, and where neither shows skin, skin carried outward along the row (`carrySkin`). Its upper part follows the head turn and the follow fades out above the collar (a `past` bind on the head turn), so the jaw and the neck turn together. The skin reaches a few pixels under the collar; the collar's shadow goes with the clothes.
- Frames that swap (a head per mouth shape) start at the same multiple of 8 texels in the atlas (`packAvatar({ align: 8 })`), or the scaled atlas copies sample them differently and the hair edge flickers when the mouth moves.
- Check: render yaw, pitch and roll at small (0.1) and full turns over two saturated backgrounds; count pixels opaque at rest that turn see-through inside the figure, and steps of the neck's outline; compare the rest render with the master (only the carried neck may differ).

## Photoreal irises and mood warps

- A bust cut into depth layers can move its face by warps of the master instead of switching mood faces (`avatars/tools/bust-face.mjs`). It needs no generation.
- Irises: `separateIrises(master, eyes)` takes each eye's iris circle and the opening polygon just inside its lid lines, measured on the master. It returns the plate (the master with each iris replaced by a smooth fill of the white and lid lines around it, which every face part is cut from), the whole iris discs (the part under the lids taken from the same ring at the nearest shown angle, darker above the middle) and the openings.
- Layers: the irises over the eyes on a `gaze` bone, clipped by the opening layer (opacity 0: a clip mask is drawn whatever its opacity), both hidden while the eyes are closed; the opening's edge fades over a few pixels, so an iris slides under the lid margin. The gaze moves the irises a little across and less up and down (about 0.7 and 0.25 of the iris radius); the lids cover the rest.
- Moods: warps keyed on the engine's mood inputs (`faceWarp`), parent the head turn, the eye and nose depth warps under them:
  - the brows and forehead on `brows.y` and `brows.angle`, the inner ends up for worry, down and together for doubt, in a warp of their own that ends above the lashes, so the upper lids stay;
  - the lower lids and cheeks up on `eyes.smile`;
  - the mouth corners on every mouth frame (`eyes.smile` up and out, `brows.angle` below 0 down, above 0 one corner up), and `mouth.form` on both corners, all below the nose base, so the anatomical mouth rules hold.
- Shape each mood warp by landmarks, not falloffs (`avatars/tools/mls.mjs`, `landmarkOffset`): the points that move (on the brows, the lower lids, the mouth corners) and the points that stay (the upper lid lines, the eyeballs, the hairline, the nose base, the chin and jaw), measured on the master; the skin between follows a rigid moving-least-squares map. A pin holds its landmark, but a layer moves linearly between its mesh vertices: a lid stays on screen only if the vertices just above it stay too, so end the brows' warp above the lashes, not at the lid line, and measure the lids on a render.
- Pack a dense mesh (`packAvatar({ cellSize })`, about 12 for a 1024 canvas): a warp's motion is sampled at the mesh's vertices, and coarse cells spread a brow lift into the lids and the neck's turn into the collar.
- Check: gaze at each end and diagonal, blink while gazing (no iris over the lids), each mood input alone and each mood state with the head held; measure changed pixels per band (forehead, brows, eyes, cheeks, mouth) against idle and the iris centres; the speech checks must still show no change above the nose base.

## Layered human

- When the character needs more than a bust (hands and gestures, eyes that look around, hair that moves apart from the head), cut every part a real head and body keep apart into its own layer: the face base, eyes (whites, irises, glints, the rim of lashes, the closed lids), brows, nose, mouth frames, ears and earrings, eyewear, hair behind the body, hair masses over the head and coloured strands, neck, torso, each arm at rest and each gesture pose. Choose the parts from the character, not from a template: there is no layer limit.
- The master: widen an approved master to the hands by sending it back to the model pasted 1:1 on a larger white canvas and asking for the figure continued to the waist, unchanged where it shows; compare the pasted area to the original (it must match to the pixel grid) before any edit.
- Edits paint what each part hides, never what shows: every visible pixel stays the master's. One edit per hidden area: the face with eyes closed, without the brows and nose (`face-bare`), without the hair (the scalp under it), without the ear and its jewellery, the hair seen from behind (what a swinging lock uncovers), the hair without the coloured strands, the eyewear taken off, each mouth shape, the torso without arms (the jacket under the hands), each gesture pose. Ask for the edit on a crop of the canvas when the part is small; `placeEdit` puts it back on whole canvas pixels.
- Register every edit to its input before use and record the match; a low match on a crop is expected where the edit changes most of it (a pose), so judge those by eye on the master.
- Cut by geometry measured on the master (polygons for brows, ears, the jaw, the arms and poses), never by an edit's difference alone, which reaches into hair and clothes. `human-cut.mjs` holds the tools: `eyeParts` (whites with the iris painted out and smoothed, iris, glints), `unmixLayer` (a part over what an edit shows without it: eyewear frames, earrings, brow hairs), `blurLayer`, `matchTone` (an edit's skin toned to the master's light where it runs on under hair), `strandMasks` (coloured strands as their own layers), `carryUp` (neck skin carried up under the jaw).
- Under every part that moves lies what is really behind it: more hair under hair, forehead skin under the fringe, the jacket under a hand, the background beside a raised arm. Where an edit invents something that would show (a hand hanging beside a sleeveless vest), cut it away instead.
- `humanRig` (`human-rig.mjs`) builds on `bipedRig`: each part turns with the head at its own depth (`head.depths`, `HUMAN_DEPTHS`) on a warp that covers the head and the whole part; hair masses, strands and earrings swing on their own physics chains, long hair hangs from the head to the body; gesture poses are separate arm layers switched in on `arm.r` (the greeting) and `arm.l.raise`, each swinging in about its shoulder with its hand (`hand` long from `wrist`) turning on the arm's wave. Measure the hand's length: a shorter one bends the fingers. Where raised fingertips touch the shoulder, `hold` planes keep the shoulder still while the hand waves; keep them clear of the fingers by a mesh cell or the tips tear.
- Depths of a photo stay small: the eyes, irises, brows and eyewear a little ahead of the face, the nose most, the ears and back hair behind it. A part far ahead slides over its neighbours at a full turn.
- Check every part at its extremes over a saturated background: head yaw, pitch and roll at both ends; gaze left, right and up; blink half and shut; every mouth and mood; each hair chain at plus and minus one; each pose with its wave at both ends; all at once. Look for skin or background uncovered under a moving part, a hand that bends, a part sliding off its place, a seam where an edit meets the master.

## Photoreal motion profile

- A photoreal human moves less and in a stricter order than a stylised character. The preset's motion traits give the values (`trait/motion-photoreal-human`, `trait/speech-mood-arbitration`), each naming the library default it overrides; the build writes them into the avatar's `motion`, `moods` and physics, and the editor's inspector tunes them within bounds (the `motion` and `moods` sections).
- Order of a turn: the eyes first, then the head, then the body (`motion.steering`); hair, earrings and arms on chains trail behind and settle without swinging far past (`motion.order`).
- Limits: the engine never turns the head or body further than the hidden, painted surface allows (`motion.limits`). Measure them with `robla avatar-check <avatar.json> --atlas <atlas.png>`: no background through the figure at a look to each side, up and down, the moods' tilt and every gesture.
- Speech and smile take turns: while a phrase plays the mood keeps only its `speakingSmile` share of the smile, and the smile comes back over `smileReturnMs` in a pause and after the phrase.
- The head turns, it does not slide: `head.rotation` rotates every part about an axis through the ears by its depth in a head proxy (`headRotation` in `avatars/tools/rig-nodes.mjs`; the parts' groups in `ROTATION_GROUPS`), so the middle of the face moves most, the ears and crown little and the back hair the other way. Give the brow line, the skull's top under the hair and the chin from the master; keep the angles small (about 7 degrees across and 3.5 up and down), as the painted layers have no hidden sides. Where a face is painted up to the ears and hair beside it, keep its outline with them (`width` at the outline, a higher `sharpness`): an outline that turns away from a layer cut under it doubles the contour there, which `motion.limits` does not see and a render of the turned head does. Measured against a rigid head, relative to the eyes: nose 1.30 to 1.45, ears at most 0.15, crown at most 0.3, forehead and chin 0.9 to 1.1 in a nod.
- The neck bends: `neck` (with `head.rotation`) gives the column the torso's skin bends along, turning and nodding with the head at the jaw and held by the body at the collar, evenly between, so no band under the jaw shears against the rest of the neck.

## Photoreal checks

- `robla avatar-check out/avatar.json`, then the workspace (`robla avatar-workspace <folder> --preset preset/human-photoreal-bust`) and the editor's `robla_base_report` and `robla_issues_list`: every viseme, emotion, blink and breath present.
- The three anatomical mouth criteria are left to review for frame-swap mouths. Measure them: changed pixels above the eye line (zero), the chin's drop for `a` and `oh` as a share of the head height.
- Render contact sheets with the WebGL renderer (`createAvatarRenderer` and `createRig`) on a saturated background, at 100% on the face:
  - face: rest, half and full blink, each mouth, a blink while speaking, each mood silent, speaking and blinking, and each mood half way (the switch must not show two faces);
  - body: yaw, pitch and roll at both ends, breath, each custom gesture, all inputs at once.
- Look for: lashes or brows ghosting over closed lids, a band's edge, doubled lines or tattoos, a mood's mouth over a speaking one, holes at the neck and collar, halos.
- Expected gate findings of the method: `input.unseen` for gaze and arms, and `head.depths` for a head without depth layers. Propose waivers with the reason; the owner grants them and gives the S7 verdict.

## Photoreal known limits

These are limits of the bust and depth-layer methods, not of a photoreal character: a layered human removes the first two.

- Gaze: unless the irises are lifted off the master ("Photoreal irises and mood warps") or cut as their own layer (a layered human), they are part of the eye image, so `gaze.x` and `gaze.y` change nothing and the face looks into the lens. Lifted irises move only a few pixels: a photo carries no eyeball turn.
- Arms: a bust's arms belong to the torso image; arm gestures change nothing. A layered human's arms and gesture poses are their own layers.
- Head turns: without depth layers one image moves at one or two depths and reads flat (`head.depths`). With them the turn stays subtle too: the parts show no sides the photo does not have.
- Extreme combined poses (every input at its end, past what the runtime reaches) can show the torso's run-on copy under the moving head.
- Mood faces switch at one point of their input; there is no cross-fade. Mood warps ease, but stay small: a warp bends the photo's skin, it adds no new wrinkles.
