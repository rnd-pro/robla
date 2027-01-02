# Photoreal human avatars

Choose the projection and supporting rig for the intended shot before generating artwork. The production editor exposes the sections below through its knowledge catalog.

## Photoreal method

- Keep a single approved master as the identity, light and pose reference. Generate every visible layer as a complete image with real alpha, including volume exposed at motion limits. Use separate generator conversations for different branches. Resume a conversation only for corrections with unchanged ordered references.
- For an interactive portrait start the avatar editor on a character folder containing `master.png`. In **Production graph**, choose **Plan interactive portrait**. The same commands are available to an agent through MCP. Existing image branches and decisions survive planning. Adapt the editable face, hair and torso breakdown to the actual subject. Review the decisions before generation.
- Image generation, registration, pose transfer and rendering run in the tools you choose. The editor validates the inputs and keeps the results and evidence. It neither runs an external provider nor makes a portrait by cutting the master into pieces.
- For an existing frame-based bust, use the frame vocabulary and checks below. Earlier `single-master-cut` recipes describe older projects. Do not apply those extraction steps to new artwork.

## Interactive portrait in the agent editor

1. Read `robla_workspace_get` and refresh `robla_workspace_inventory` on source changes. Run `robla_portrait_plan` once. Inspect `robla_production_graph`, then use `robla_production_plan` for extra artwork, such as near and far locks. Name each pose parent and each material, guide, mask and light reference in delivery order.
2. Call `robla_production_prepare` for one image branch. Send its verified references. Keep the raw PNG at `layers/<slot>/<version>.png`, refresh inventory and bind the actual prompt, conversation and input hashes with `robla_production_record`. Inspect the overlay, alpha, alignment and contact before a variant judgement. Never invent receipts for existing images.
3. Read `robla_portrait_status`. Each available step provides its own `input` fingerprint. Retain it **before** computing that step. Register the neutral mask to the chosen master. Derive turns, articulation and a graded expression bank from registered face motion. Derive separate hair and garment responses from their approved layers. Keep ears attached to the skull, protect the lip seal, and pin roots and seams.
4. Use `robla_portrait_record` with `step`, `input`, `state` and either a versioned external `job` or a list of relative `files` below `portrait/`. External states are `queued`, `running` and `failed`. Record only observed states. On success use `ready`, the same job id if applicable and the local outputs. Never store a credential or a temporary download URL. After reopening read the guide and status before submitting work. A changed input makes the previous result stale. **Check files** rechecks the local files without contacting a provider.
5. Record assembly outputs, then obtain the pose matrix from `robla_portrait_rehearse`. Sample the actual renderer in continuous takes. Save a JSON array of frames with `take` (string), increasing `ms`, `yaw`, `pitch`, `roll` (radians), `open`, `blink`, `weight` (0–1) and `expression`. Call the tool again with `path` set to that file. Inspect the returned frame indices for each expression at 35%, 68% and 100% in rest, both turns, speech and blink. Inspect intervals longer than 100 ms and adjacent angular changes over 0.08 radians. Missing coverage or flagged motion keeps rehearsal open.
6. Record the trace first and optional images next for `rehearsal`. Record the actual split mask view for `comparison` and the speaking character in the consumer for `tour`, each with a capture and a review note. **Perform** shows still captures from current results. Recheck after a source change. Fingerprints establish which files were reviewed. They cannot establish visual quality, lip sync or owner approval.

## Live review

The registered bust renderer `loadPortraitRig(canvas, directory, signal)` reads `portrait.json` from a directory ending in a slash. Use version 1 with `layers` ordered as `torso`, `face`, `hair` and optionally `tendrils`. Keep the source images and the original generator conversations. Register all the delivered layers and response maps to the same square camera. Record the manifest with the assembly, alongside the layered PNGs and the surface, gaze, seam and speech contact fields. Keep the view and articulation atlases, direction and speech tracks, and graded expression field in that directory. A manifest alone is insufficient.

- Check the **Dependencies** inspector. Select an input or output to follow its connections. The optional source branches `expressionMap`, `hairMap` and `clothMap` invalidate their respective motion results when changed. Compare on the actual master after switching branches.
- Keep an external comparison separate from the active performance. Use `robla_portrait_observe` with the original `step`, `input`, versioned opaque `job` and observed `state`. Only an external watcher should poll a provider. Use `review` for a completed download, `unknown` for unavailable status. Compare the download before registering any replacement.
- Select **Portrait** and try the combined poses with each expression. **Strain** marks reversed areas red and compression below half or stretch above twice the rest area amber. Inspect the chin on both light and dark backgrounds. Check each end of the jaw separately. A good central overlap can still leave a notch at one side. Toggle the head off to check that both the contact and soft cast shadows disappear. The registered neck joint fits small shortfalls. If it rejects a gap, regenerate the hidden neck under the jaw and update its dependent map.
- A fixed pose resets motion history. Return to the same pose from rest, speech and a turn to check that the frames match. Use **Live** and the continuous takes for jaw lag, hair and fabric motion.
- Check both signs of roll against each turn and nod. Isolate the head, torso and hair when a patch lights up. A mark under the cheek can come from the neck fit. Compare the neutral turn with the expressive turn before adjusting the pose field. Preserve the unmodified field, neutral frame, angles and facial landmarks. Repeat the same checks on the packed output with the original thresholds.
- With the editor open, `robla_ui_portrait_rehearse` samples 15 continuous takes of 33 frames at 40 ms intervals. Save its `trace` array to the character folder and use the rehearsal check above. Use `robla_ui_capture` with target `viewport` for the displayed pose. Confirm that the same line with emotion on and off retains lip closures and pupil position. Measure frame pacing separately during real-time playback and distinguish emulation from a physical device.

## Photoreal master brief

- A symmetric frontal mask needs an upright neutral pose facing the lens. For three-quarter, profile, seated or full-body shots choose the corresponding projection and register that view. Keep lips gently closed, eyes open, lighting even and hair, ears and shoulders clear of the edges.
- Framing (`check/framing.edges`, hard): the whole silhouette (hair, ears, both shoulders and sleeves) inside the canvas with white beyond it on the left, right and top (at least 6% of the width at each side, room above the hair); only the bottom edge cuts the figure. The workspace treats a flat background as empty, so `robla avatar-workspace` judges raw candidates directly.
- A model that keeps cutting the shoulders: attach an earlier candidate scaled down on the canvas, with flat grey where it does not reach, and ask for the same person repainted to fill that layout. Never shrink or pad a cut candidate yourself.
- Judge identity too: the face, implants, tattoos and hair streaks must stay those of the character brief. Keep the raw candidates in `candidates/`.
- Select a master before generating dependent layers. After replacement, check the new canvas dimensions and read edge findings against their actual candidate filenames.

## Photoreal edits

- For an existing frame-driven rig, the following face states are whole registered render variants. For continuous mesh motion use the graded expression bank above.
- One generation per dispatch, the reference image attached, the result saved without resizing or retouching.
- Common preamble: the output is an edit of the attached photo, one frame of a facial animation, identical pixel for pixel outside the named region: same person, framing, head position and angle, hair strands, skin, makeup, accessories, clothes, light and white background; no sharpening or smoothing; same size; no text. Then: change ONLY this.
- Mouths are conversational and graded: `slight` a lip gap; `a` a relaxed oval with the jaw dropping a little; `ee` a little wider with a small gap, never a grin; `oh` slightly rounded, never a pout. Nothing above the upper lip moves.
- Moods change the face only: `happy` a closed-lip smile with the cheeks lifting and the eyes narrowing; `hint` one brow raised with a small half smile; `wrong` the inner brows lifted and drawn together, lips pressed with the corners down.
- `closed-<mood>`: both eyes closed as in a blink, the brows exactly where the mood has them.
- Review each edit before acceptance: the face of the master, the edit and their difference side by side. Reject an edit whose difference reaches the hair or clothes, that drifts in identity, or that `alignTo` places off the master (expect scale 1 and an offset within 2 px).

## Photoreal matte

- Require transparent layer outputs. Inspect the actual alpha channel and view it against light, dark and saturated backgrounds. A white studio master can serve as a reference. Never use a drawn mask, a background removal path or a diagnostic heatmap as replacement artwork.
- Preserve fine wisps around the ears. Regenerate a failed silhouette in its own branch with the original inputs. Keep both files for comparison.

## Photoreal cut

- Plan the jaw, neck and collar boundary before generation. Ask for the complete head and the complete exposed neck on separate transparent layers. Include hidden surfaces on both sides of every moving joint.
- Use registered landmarks to measure clearance. Inspect the outline at each signed turn and combined jaw opening. Return a gap to the responsible generation branch.

## Photoreal edit layers

- Generate complete visible components, including lids, lashes and mouth interiors where separate articulation requires them. Use differences and local masks for alignment checks and motion influence. Never extract a visible feature with an outline or difference mask.
- Keep the expression displacement independent of the speech track. Compare the same audio with and without the expression and check jaw opening, lip closure and blink.

## Photoreal rig

- `bustRig({ id, name, canvas, anchors, torso, head: { default, slight, a, ee, oh }, lids, moods: { happy, hint, wrong }, mouthMechanics, hair })` builds on `bipedRig` and leaves out the roles the bust keeps inside its images.
- A blink draws the lids over the eyes only, so the speaking mouth goes on during a blink.
- Each mood is `{ face, mouth, lids }`: the upper face over every mouth frame, the closed mood mouth while silent, and the mood's own closed eyes, which replace the neutral lids while the mood shows. Mood faces switch where their mouths do and never fade: the engine eases a mood over a few hundred milliseconds, and two photos half blended show doubled brows.
- `hint` is keyed on the brow angle at 1 (the rig's own `moods`), since a bust has no brows of its own to angle.
- `mouthMechanics: 'anatomical'`: the open frames drop the jaw a little (measure it: within 15% of the head height) and nothing above the eye line changes.
- `hair: { near: [x, y, r0, r1] }` bends long hair from the head (within r0 of the point) to the body (beyond r1).
- Optional extensions: effects as `add` layers on their own input, custom gestures (`gestures.custom`) such as a nod on `head.pitch` or a flare of the effect.

## Photoreal depth layers

- Protect the back of the neck and temples during turns. Assign depths from the actual occlusions in the master.
- Order back to front: torso skin, clothes, rear hair, ears, head (the mouth frames), crown hair, eyes (the lids above them), nose, front hair.
- At the outline only one layer may hold a semi-transparent pixel: two half-covering layers draw the edge too opaque. Split the silhouette into hard regions and feather only inside the figure.
- Depths as canvas units at a full turn, relative to the face (`depthWarp`'s `yaw` and `pitch`, parent the head turn): parts behind the face move against the turn (rear hair, ears), parts in front with it (the nose most). Keep them small; a photo carries no hidden sides.
- Use the complete generated neck and shirt. Place the rear collar behind the neck, with the front edge in front and the contact shadow on the receiving garment.
- Frames that swap (a head per mouth shape) start at the same multiple of 8 texels in the atlas (`packAvatar({ align: 8 })`), or the scaled atlas copies sample them differently and the hair edge flickers when the mouth moves.
- Check: render yaw, pitch and roll at small (0.1) and full turns over two saturated backgrounds; count pixels opaque at rest that turn see-through inside the figure, and steps of the neck's outline; compare the rest render with the master (only the carried neck may differ).

## Photoreal irises and mood warps

- A depth rig can combine eye and mouth controls with a continuous pose field.
- If gaze is independent, generate clean eye whites and independent irises. Keep the eyeball behind the lids throughout the blink. Inspect the far eye at both turn limits.
- Layers: the irises over the eyes on a `gaze` bone, clipped by the opening layer (opacity 0: a clip mask is drawn whatever its opacity), both hidden while the eyes are closed; the opening's edge fades over a few pixels, so an iris slides under the lid margin. The gaze moves the irises a little across and less up and down (about 0.7 and 0.25 of the iris radius); the lids cover the rest.
- Moods: warps keyed on the engine's mood inputs (`faceWarp`), parent the head turn, the eye and nose depth warps under them:
  - the brows and forehead on `brows.y` and `brows.angle`, the inner ends up for worry, down and together for doubt, in a warp of their own that ends above the lashes, so the upper lids stay;
  - the lower lids and cheeks up on `eyes.smile`;
  - the mouth corners on every mouth frame (`eyes.smile` up and out, `brows.angle` below 0 down, above 0 one corner up), and `mouth.form` on both corners, all below the nose base, so the anatomical mouth rules hold.
- Shape each mood warp by landmarks, not falloffs (`avatars/tools/mls.mjs`, `landmarkOffset`): the points that move (on the brows, the lower lids, the mouth corners) and the points that stay (the upper lid lines, the eyeballs, the hairline, the nose base, the chin and jaw), measured on the master; the skin between follows a rigid moving-least-squares map. A pin holds its landmark, but a layer moves linearly between its mesh vertices: a lid stays on screen only if the vertices just above it stay too, so end the brows' warp above the lashes, not at the lid line, and measure the lids on a render.
- Pack a dense mesh (`packAvatar({ cellSize })`, about 12 for a 1024 canvas): a warp's motion is sampled at the mesh's vertices, and coarse cells spread a brow lift into the lids and the neck's turn into the collar.
- Check: gaze at each end and diagonal, blink while gazing (no iris over the lids), each mood input alone and each mood state with the head held; measure changed pixels per band (forehead, brows, eyes, cheeks, mouth) against idle and the iris centres; the speech checks must still show no change above the nose base.

## Layered human

- For a full body, plan the visible joints, sleeves, hand props, hair and garment layers around the intended actions. Use the same reference graph for face and body.
- Bind the angle and intensity of the head turn to the visible shoulder and neck motion. Check the figure from the closest and widest supported camera positions.
- Reconstruct covered areas by generation. A layer must contain enough hidden material for the largest allowed movement.
- Register every edit to its input before use and record the match; a low match on a crop is expected where the edit changes most of it (a pose), so judge those by eye on the master.
- Measure registration against the master in its visible support region. Keep procedural masks for guides, measurements and renderer effects only.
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

- Gaze needs separate eye control or a registered pose field. Test looking left, right and down while blinking and speaking.
- Arms: a bust's arms belong to the torso image; arm gestures change nothing. A layered human's arms and gesture poses are their own layers.
- Head turns: without depth layers one image moves at one or two depths and reads flat (`head.depths`). With them the turn stays subtle too: the parts show no sides the photo does not have.
- A motion limit is usable only when overlaps still hold at combined extremes. Return to the responsible branch for missing volume.
- Mood faces switch at one point of their input; there is no cross-fade. Mood warps ease, but stay small: a warp bends the photo's skin, it adds no new wrinkles.
