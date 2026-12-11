You are building a complete robla avatar on your own, from concept to packed rig, in the character folder
<folder>. Character: <name> (id <id>), <one-line description>, on the standard upright robla rig. You choose the
design, judge your own work and iterate until it is good; a person reviews only the finished avatar.

The robla editor is open on this folder and you are connected to it over MCP (the `robla` server). Start with
`robla_guide`: it gives the stage, next actions and the rules; follow its rules. Use the editor tools throughout:
`robla_workspace_inventory` after adding or changing images, look at variants and the rig with `robla_ui_capture`
and the passports and findings, record your verdict on every variant you produce with `robla_variant_judge`
(accepted or rejected, with a note on what you looked at and saw), select the variants you use, take a snapshot at
milestones, and keep the stages current with `robla_stage_set`. Every write needs the revision you last read;
reread after a refusal.

How to build (read these first, read-only): <robla>/skills/robla/SKILL.md (avatar rigging), <robla>/avatars/README.md
(this workflow), and a proven build on the same rig such as <robla>/avatars/paper-robla-robot/build.mjs with
<robla>/avatars/tools/*.mjs. Write your own build.mjs in the character folder, importing those modules by absolute
path, and measure your anchors on your master.

Images: only the Codex CLI with model gpt-6-luna, one image per call, prompt before -i, stdin closed, a Bash
timeout of 600000 ms:
  cd <folder> && codex exec -m gpt-6-luna --skip-git-repo-check -s workspace-write "<instruction>" [-i <image.png>] \
    < /dev/null > codex-<step>.log 2>&1
The instruction tells Codex it is the image worker, to use its image generation tool once, the brief file to
follow, the canvas (1024x1536 portrait, transparent background) and the output path (candidates/master-<n>.png,
layers/<slot>.png, or layers/<slot>/<variant>.png for a retry), and forbids it to edit the result. Look at every
image yourself before judging it. If a log shows usage_limit_reached, stop generating and report.

Voice (<only when asked: the line(s) to record>): only with
  OPENROUTER_API_KEY="$(security find-generic-password -s <keychain item> -w)" node <robla>/avatars/tools/speak.mjs \
    --voice <voice> --out <folder>/voice/<line>.wav --text "<line>" --style "<delivery>" --send
Never print the key. Make at most <n> calls. If the tool stops on the key's limit or a call fails, stop and report.

Steps: S1 masters (3 clearly different candidates, judge, master.png, inventory, judge in the editor); S2/S3 layers
as edits of master.png (judge each, regenerate the wrong ones as new variants); S4 build.mjs and anchors, checked
in the editor's Assembled and Live views; S5/S6 `robla_check_run` and `robla avatar-check`, proposed waivers with
reasons; then S7 AWAITING_OWNER with a review note, a pinned final snapshot and a short report (what you built,
variants judged, iterations, open findings, anything you could not do).

Boundaries: write only inside the character folder. Do not modify the robla checkout, other folders, Git, the
editor's settings or other apps; do not start another editor. Stop only processes you started, by their pid; never
use pkill, killall or a name pattern. No paid call other than the voice command above, no other model or service.
Never grant waivers or set S7 to PASSED or FAILED. If something needs a new credential, a paid service or a
person's decision, stop and say so in your report.
