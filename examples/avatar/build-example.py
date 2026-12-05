#!/usr/bin/env python3
"""Writes the example avatar: avatar.json (robla-avatar-v2) and its atlas.svg.

Run from anywhere:  python3 examples/avatar/build-example.py
With --skin DIR it also writes every layer frame as its own full-canvas SVG (DIR/<layer>.svg, <layer>@<frame>.svg),
the input build-raster.mjs renders and packs into the raster version of the example.

An anime-style bust (navy hair fading to turquoise, a star hairpin, a choker, a gold necklace, harness straps and a bustier, a slipped-off
jacket): long back hair, side locks, an eight-lock fringe, a curled ahoge, the hairpin's chain and the
pendant swing on physics chains; the head turns as in Live2D, by a warp per depth group that slides it and curves it;
the eyes blink and smile by a warp and follow the gaze; the mouth is layered (opening, inside clipped by it, lips)
and a warp opens it and shapes it; the brows rise and tilt; the forearms rise from the elbows with an open or a
pointing hand.
Every layer's art is drawn in canvas units (600 x 800); each frame is the layer's rect, packed into the atlas
with a 4 px gap, and the art is clipped to its frame. The atlas image is drawn at twice its unit size.
"""
import json
import pathlib
import re
import sys

import palm

HERE = pathlib.Path(__file__).resolve().parent
GAP = 4
ATLAS_WIDTH = 1024
ATLAS_SCALE = 2
CANVAS = {"width": 600, "height": 800}

HAIR_LIGHT, HAIR_DARK, LINE = "#6f9cf2", "#0d1a58", "#141a3d"
SKIN, SKIN_SHADE = "#fff0e8", "#f2c4b4"
# The skin has a warm, thin line; the dark outline is for hair and clothes.
SKIN_LINE_COLOR = "#b87468"
SKIN_LINE = f'stroke="{SKIN_LINE_COLOR}" stroke-width="1.3" stroke-linejoin="round"'
TOP, JACKET, LINING = "#f7f8fc", "#1c2242", "#2fc6cf"
GOLD, GOLD_DARK, CRYSTAL_DARK = "#e6b450", "#9c6c1c", "#0f8f95"
OUTLINE = f'stroke="{LINE}" stroke-width="1.6" stroke-linejoin="round"'

DEFS = """<defs>
<linearGradient id="iris" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a2a6e"/><stop offset=".5" stop-color="#1a73e8"/><stop offset="1" stop-color="#7cf3ff"/></linearGradient>
<linearGradient id="hair" gradientUnits="userSpaceOnUse" x1="0" y1="50" x2="0" y2="380"><stop offset="0" stop-color="#2a55b8"/><stop offset=".3" stop-color="#2f5cc4"/><stop offset=".62" stop-color="#1d3c97"/><stop offset=".82" stop-color="#25408f"/><stop offset="1" stop-color="#3b5498"/></linearGradient>
<linearGradient id="hairlong" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="550"><stop offset="0" stop-color="#244aa8"/><stop offset=".5" stop-color="#152b78"/><stop offset="1" stop-color="#2a55b6"/></linearGradient>
<linearGradient id="hand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde4d8"/><stop offset="1" stop-color="#f4c7b6"/></linearGradient>
<linearGradient id="palm" gradientUnits="userSpaceOnUse" x1="0" y1="400" x2="0" y2="660"><stop offset="0" stop-color="#fee6db"/><stop offset="1" stop-color="#fad3c4"/></linearGradient>
<linearGradient id="skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3ec"/><stop offset="1" stop-color="#fde0d3"/></linearGradient>
<linearGradient id="crystal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b8fff6"/><stop offset=".5" stop-color="#35e0d0"/><stop offset="1" stop-color="#0f8f95"/></linearGradient>
<filter id="soft" x="-40%" y="-80%" width="180%" height="260%"><feGaussianBlur stdDeviation="5"/></filter>
</defs>"""


def mirror(art):
    """The same art reflected across the canvas centre line."""
    return f'<g transform="matrix(-1 0 0 1 {CANVAS["width"]} 0)">{art}</g>'


def mirror_rect(rect):
    x, y, w, h = rect
    return [CANVAS["width"] - x - w, y, w, h]


def lock(body, light=(), dark=()):
    """A lock of hair: its outline path, with glossy and shadow strokes along it."""
    art = f'<path d="{body}" fill="url(#hair)" stroke="{LINE}" stroke-width="1.2" stroke-linejoin="round"/>'
    art += ''.join(f'<path d="{d}" fill="none" stroke="{HAIR_DARK}" stroke-width="2" stroke-linecap="round" opacity=".55"/>' for d in dark)
    art += ''.join(f'<path d="{d}" fill="none" stroke="{HAIR_LIGHT}" stroke-width="3" stroke-linecap="round" opacity=".75"/>' for d in light)
    return art


def path_rect(*paths, pad=6):
    """The box around the points (control points included) of absolute M, L, C and Q paths."""
    numbers = [float(n) for d in paths for n in re.findall(r"-?\d+(?:\.\d+)?", d)]
    xs, ys = numbers[0::2], numbers[1::2]
    left, top = int(min(xs)) - pad, int(min(ys)) - pad
    return [left, top, int(max(xs)) + pad - left, int(max(ys)) + pad - top]


# Face proportions come from the master reference (output/anime-avatar/000_master_reference.png): its face centre x 514
# and eye line y 171 map onto the rig's (300, 310) at 1.92 x. The separate face-base layer (263) has a longer chin
# than the master and is not used.
def smooth(points):
    """Cubic segments through `points` (Catmull-Rom), from the first point, which the path is already at."""
    out = []
    for i in range(len(points) - 1):
        p0, p1, p2 = points[max(i - 1, 0)], points[i], points[i + 1]
        p3 = points[min(i + 2, len(points) - 1)]
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        out.append(f"C{c1[0]:.1f} {c1[1]:.1f} {c2[0]:.1f} {c2[1]:.1f} {p2[0]:.1f} {p2[1]:.1f}")
    return "".join(out)


# The right edge of the face from the temple to the chin; the forehead above it is under the hair, a plain dome.
FACE_RIGHT = [(416, 282), (416, 312), (414.5, 330), (410, 348), (402, 368), (390, 386), (374, 404), (354, 422),
              (331, 439), (312, 451)]
FACE_CHIN = (300, 454.5)


def face_outline():
    left = [(600 - x, y) for x, y in reversed(FACE_RIGHT)]
    top = 146
    edge, side = FACE_RIGHT[0]
    return (f"M300 {top}C{300 + 0.62 * (edge - 300):.1f} {top} {edge} {top + 52} {edge} {side - 54}"
            f"L{edge} {side}{smooth([*FACE_RIGHT, FACE_CHIN, *left])}"
            f"L{600 - edge} {side - 54}C{600 - edge} {top + 52} {300 - 0.62 * (edge - 300):.1f} {top} 300 {top}Z")


# Physics chains. Every chain writes `<id>.sway` (its first segment) and `<id>.tip` (its last segment).
HEAD_INPUTS = [
    {"parameter": "head.yaw", "type": "x", "weight": 50},
    {"parameter": "head.roll", "type": "angle", "weight": 10},
    {"parameter": "head.pitch", "type": "y", "weight": -20},
]
CHAINS = {
    "hair.front.l": {"inputs": HEAD_INPUTS, "chain": {"segments": 3, "length": 22, "stiffness": 60, "damping": 0.1, "wind": 30}, "scale": 1 / 18},
    "hair.front.c": {"inputs": HEAD_INPUTS, "chain": {"segments": 3, "length": 20, "stiffness": 55, "damping": 0.1, "wind": 30}, "scale": 1 / 18},
    "hair.front.r": {"inputs": HEAD_INPUTS, "chain": {"segments": 3, "length": 23, "stiffness": 65, "damping": 0.1, "wind": 30}, "scale": 1 / 18},
    "hair.side.l": {"inputs": HEAD_INPUTS, "chain": {"segments": 4, "length": 50, "stiffness": 25, "damping": 0.07, "wind": 40}, "scale": 1 / 20},
    "hair.side.r": {"inputs": HEAD_INPUTS, "chain": {"segments": 4, "length": 48, "stiffness": 27, "damping": 0.07, "wind": 40}, "scale": 1 / 20},
    "hair.back": {"inputs": [
        {"parameter": "head.yaw", "type": "x", "weight": 30},
        {"parameter": "body.yaw", "type": "x", "weight": 30},
        {"parameter": "head.roll", "type": "angle", "weight": 6},
    ], "chain": {"segments": 4, "length": 60, "stiffness": 18, "damping": 0.06, "wind": 25}, "scale": 1 / 22},
    "ahoge": {"inputs": HEAD_INPUTS, "chain": {"segments": 2, "length": 18, "direction": 180, "gravity": 120, "stiffness": 300, "damping": 0.05, "wind": 20}, "scale": 1 / 15},
    "pin": {"inputs": HEAD_INPUTS, "chain": {"segments": 2, "length": 20, "stiffness": 40, "damping": 0.08, "wind": 25}, "scale": 1 / 16},
    "pendant": {"inputs": [
        {"parameter": "body.yaw", "type": "x", "weight": 30},
        {"parameter": "breath", "type": "y", "weight": -8},
    ], "chain": {"segments": 3, "length": 30, "stiffness": 30, "damping": 0.08, "wind": 15}, "scale": 1 / 20},
}

# The head turns as in Live2D Cubism: every depth group of the head hangs from a warp over its own box whose keyforms
# combine a slide by depth (near parts move further, the back hair against the turn) with a curve: the middle of the
# box moves more than its edges, so the near side widens and the far side narrows. The box is the group's own, so
# nothing is cut off or flattened, and the amplitudes are kept to a small turn (canvas pixels at full turn).
TURNS = {
    # id: (parent, yaw/pitch parameters, slide (x, y), curve (x, y))
    "turn.back": ("head", ("head.yaw", "head.pitch"), (-4, -2), (0, 0)),
    "turn.ears": ("head", ("head.yaw", "head.pitch"), (-2, -1), (0, 0)),
    "turn.face": ("head", ("head.yaw", "head.pitch"), (0, 0), (7, 4)),
    "turn.shade": ("head", ("head.yaw", "head.pitch"), (2, 1), (7, 4)),
    "turn.eyes": ("head", ("head.yaw", "head.pitch"), (5, 3), (3, 2)),
    "turn.brows": ("head", ("head.yaw", "head.pitch"), (6, 4), (3, 2)),
    "turn.nose": ("head", ("head.yaw", "head.pitch"), (9, 5), (0, 0)),
    "turn.mouth": ("head", ("head.yaw", "head.pitch"), (6, 3), (2, 0)),
    "turn.side": ("head", ("head.yaw", "head.pitch"), (3, 2), (2, 0)),
    "turn.crown": ("head", ("head.yaw", "head.pitch"), (2, 1), (6, 3)),
    "turn.ahoge": ("head", ("head.yaw", "head.pitch"), (3, 1), (0, 0)),
    # The fringe keeps its roots with the crown and slides further towards its tips (the slide grows down the box).
    "turn.fringe": ("head", ("head.yaw", "head.pitch"), (8, 4), (5, 2)),
    "turn.body": ("chest", ("body.yaw",), (3, 0), (6, 0)),
    "turn.pendant": ("chest", ("body.yaw",), (6, 0), (0, 0)),
}
TURN_GRID = (4, 4)
# Wider than the furthest a physics chain bends a lock (the back hair, 22 + 12), so a swinging lock stays inside its
# box: a warp leaves points outside its rect alone, which would tear the lock by the slide.
TURN_MARGIN = 40


def turn_nodes(boxes):
    """The turn warps; `boxes` gives the box each group's layers and child warps cover."""
    nodes = []
    cols, rows = TURN_GRID
    for node_id, (parent, axes, (sx, sy), (bx, by)) in TURNS.items():
        x0, y0, x1, y1 = boxes[node_id]
        rect = [x0 - TURN_MARGIN, y0 - TURN_MARGIN, x1 - x0 + 2 * TURN_MARGIN, y1 - y0 + 2 * TURN_MARGIN]
        cx, cy, hw, hh = rect[0] + rect[2] / 2, rect[1] + rect[3] / 2, rect[2] / 2, rect[3] / 2
        growing = node_id == "turn.fringe"

        def offset(values, r, c, px, py, sx=sx, sy=sy, bx=bx, by=by, growing=growing):
            yaw = values[0]
            pitch = values[1] if len(values) > 1 else 0
            u, v = (px - cx) / hw, (py - cy) / hh
            reach = r / rows if growing else 1
            dx = yaw * (sx * (0.25 + 0.75 * reach if growing else 1) + bx * (1 - u * u))
            dy = -pitch * (sy * (0.25 + 0.75 * reach if growing else 1) + by * (1 - v * v))
            return dx, dy

        nodes.append({"id": node_id, "type": "warp", "parent": parent, "rect": rect, "grid": {"cols": cols, "rows": rows},
                      "axes": list(axes), "keyforms": grid_keyforms(cols, rows, rect, [[-1, 0, 1]] * len(axes), offset)})
    return nodes


# Eyes from the master: a low, round iris under a lash line that peaks near the middle, thick towards the outer corner
# with two short flicks there, and a short lower lash under the outer half.
EYE_RECT = [172, 272, 102, 66]
EYE_WARP_RECT = [170, 270, 106, 70]
IRIS_RECT = [210, 284, 50, 52]
EYE_CLOSE_Y = 318

EYE_WHITE = '<path d="M196 307C206 292 222 286 240 287C254 288 263 297 266 314C259 326 249 332 235 332C217 331 204 322 196 307Z" fill="#fff"/>'
EYE_SHADE = '<path d="M190 304C204 284 222 280 242 281C258 283 268 296 271 310C258 298 244 294 230 294C214 294 200 298 190 304Z" fill="#c4cbe8"/>'
EYE_IRIS = ('<ellipse cx="235" cy="310" rx="20" ry="21.5" fill="url(#iris)" stroke="#0b2a66" stroke-width="1.6"/>'
            '<ellipse cx="235" cy="309" rx="7" ry="9" fill="#0a1a40"/>'
            '<path d="M222 323Q235 332 248 323" fill="none" stroke="#b6fbff" stroke-width="2.6" stroke-linecap="round" opacity=".85"/>')
# The catch lights come from one light, so they sit on the same side in both eyes: the right eye's art is mirrored,
# so its lights are reflected across the iris first and come back to the same side.
IRIS_CX = 235


def eye_glints(side):
    spots = ((227, 300, 5), (244, 319, 2.2))
    return "".join(f'<circle cx="{x if side == "l" else 2 * IRIS_CX - x}" cy="{y}" r="{r}" fill="#fff"/>' for x, y, r in spots)

EYE_LASH = ('<path d="M181 303C190 292 208 285 228 284.5C248 286 261 295 270 311L265 309C256 299 244 293.5 228 292.5C212 293 201 298 195 308L184 306Z" fill="#141a3d"/>'
            '<path d="M187 299L175 297L186 305ZM190 308L181 316L196 311Z" fill="#141a3d"/>'
            '<path d="M195 307Q199 316 206 321" fill="none" stroke="#3b2740" stroke-width="2" stroke-linecap="round"/>'
            '<path d="M208 326Q222 335 246 332" fill="none" stroke="#5a3b52" stroke-width="1.8" stroke-linecap="round"/>'
            '<path d="M196 284Q226 270 258 283" fill="none" stroke="#d29a89" stroke-width="1.3" stroke-linecap="round"/>')
BROW = '<path d="M204 258C219 248 243 244 267 250.5L266.5 253C244 248.5 222 252 205 261Z" fill="#1c2a6b"/>'
SIDE_OUTER = "M184 150C146 196 126 262 134 336C140 392 154 426 146 466C142 488 130 502 114 512C148 510 172 492 174 460C176 424 158 392 160 336C160 280 172 232 200 190Z"
SIDE_INNER = "M186 204C166 240 158 292 170 326C180 350 198 364 221 369C206 350 196 326 195 300C193 266 202 232 220 204Z"
SIDE_WISP = "M172 330C154 404 160 478 188 522C202 544 220 558 240 562C222 546 208 524 202 498C188 446 182 390 190 338Z"
SIDE_LOCK = (lock(SIDE_WISP, light=("M170 418C170 450 176 480 188 504",)) + lock(SIDE_OUTER, light=("M158 232C146 270 142 306 147 344",), dark=("M170 214C148 264 146 330 160 394C168 436 162 474 138 498",))
             + lock(SIDE_INNER, light=("M180 250C174 272 173 292 177 310",), dark=("M204 214C184 256 176 308 200 354",)))
SIDE_RECT = path_rect(SIDE_OUTER, SIDE_INNER, SIDE_WISP)

FRINGE = {
    # id: (chain, sway, tip, outline, glossy strokes, shadow strokes)
    "fringe.1": ("hair.front.l", 9, 5,
                 "M292 90C236 92 182 130 168 190C156 238 162 278 180 310C182 288 190 268 204 254C204 214 232 140 292 90Z",
                 ("M214 124C192 146 180 170 176 196",), ("M270 100C212 134 180 196 180 284",)),
    "fringe.2": ("hair.front.l", 11, 6,
                 "M292 92C244 118 210 170 204 222C200 258 200 282 190 306C214 290 228 268 234 244C240 192 260 136 292 92Z",
                 ("M244 134C228 154 218 176 214 196",), ("M272 118C236 160 216 220 204 286",)),
    "fringe.3": ("hair.front.l", 10, 6,
                 "M292 96C256 132 232 178 230 224C229 252 224 274 212 292C238 282 254 260 260 236C264 190 276 138 292 96Z",
                 ("M262 140C250 160 244 182 242 200",), ("M276 124C250 170 244 232 228 276",)),
    "fringe.4": ("hair.front.c", 9, 5,
                 "M292 98C264 138 248 188 249 232C250 262 254 286 248 312C264 298 274 276 279 252C288 202 296 148 292 98Z",
                 (), ("M282 144C266 190 260 246 258 288",)),
    "fringe.5": ("hair.front.c", 9, 6,
                 "M288 94C266 138 258 190 272 232C281 270 300 298 327 322C316 297 311 276 313 254C326 270 338 278 349 280C333 254 328 224 332 194C336 156 318 116 288 94Z",
                 ("M282 128C274 150 272 172 276 190", "M306 136C314 152 318 170 318 188"),
                 ("M294 110C280 160 282 232 318 304", "M304 150C298 192 304 232 330 266")),
    "fringe.6": ("hair.front.r", 8, 4,
                 "M290 92C316 108 334 140 338 182C352 204 374 232 392 260C399 274 399 288 394 302C412 288 420 268 419 244C422 174 374 106 290 92Z",
                 ("M334 124C352 140 366 160 374 182",), ("M312 108C344 140 346 190 394 246",)),
    "fringe.7": ("hair.front.r", 11, 7,
                 "M296 90C362 94 424 130 440 198C452 244 442 282 421 312C410 332 399 350 377 368C388 340 396 318 394 294C408 280 410 258 405 238C398 174 358 118 296 90Z",
                 ("M372 120C398 138 416 164 424 192",), ("M340 108C408 150 438 224 396 332",)),
    "fringe.8": ("hair.front.r", 10, 6,
                 "M296 90C384 84 454 136 462 220C466 268 456 302 434 332C438 300 436 280 430 264C428 180 380 114 296 90Z",
                 ("M392 112C420 130 440 158 448 186",), ("M360 104C430 146 456 214 446 292",)),
}
FRINGE_ORDER = ("fringe.1", "fringe.8", "fringe.2", "fringe.7", "fringe.3", "fringe.6", "fringe.4", "fringe.5")

# Layers in draw order: id -> spec. `parent` is a node; `bend` attaches the layer to a strand warp driven by a chain.
LAYERS = {}


def layer(layer_id, parent, rect, frames, grid=(1, 1), **extra):
    LAYERS[layer_id] = {"parent": parent, "rect": rect, "frames": frames, "grid": grid, **extra}


BACK_LOCKS = (
    "M196 150C158 200 148 270 154 330C160 384 138 420 140 456C142 482 134 500 120 510C152 508 172 486 170 456C168 424 190 396 186 340C180 280 184 216 214 168Z",
    "M190 300C172 350 192 396 180 436C170 468 182 504 214 526C204 498 204 476 214 448C230 404 204 362 214 316Z",
    "M404 150C442 200 452 270 446 330C440 384 462 420 460 456C458 482 466 500 480 510C448 508 428 486 430 456C432 424 410 396 414 340C420 280 416 216 386 168Z",
    "M410 300C428 350 408 396 420 436C430 468 418 504 386 526C396 498 396 476 386 448C370 404 396 362 386 316Z",
)
BACK_HAIR = "M292 58C218 58 160 98 143 168C130 220 134 260 116 292C104 314 88 322 70 324C90 342 114 344 130 334C124 374 102 396 98 426C94 456 104 474 82 498C108 502 126 488 134 470C128 504 140 524 122 552C156 546 180 524 188 500C194 526 214 542 240 550C232 530 244 538 258 540L300 546L342 540C356 538 368 530 360 550C386 542 406 526 412 500C420 524 444 546 478 552C460 524 472 504 466 470C474 488 492 502 518 498C496 474 506 456 502 426C498 396 476 374 470 334C486 344 510 342 530 324C512 322 496 314 484 292C466 260 470 220 457 168C440 98 380 58 292 58Z"
layer("hair.back", "turn.back", [64, 50, 472, 512], {"default": (
    f'<path d="{BACK_HAIR}" fill="url(#hairlong)" {OUTLINE}/>'
    f'<ellipse cx="300" cy="420" rx="110" ry="80" fill="{HAIR_DARK}" opacity=".45" filter="url(#soft)"/>'
    + "".join(f'<path d="{d}" fill="url(#hairlong)" stroke="{LINE}" stroke-width="1.1" stroke-linejoin="round"/>' for d in BACK_LOCKS) +
    f'<path d="M160 200C150 270 160 330 136 392C120 432 126 466 112 488M180 300C190 380 150 430 164 502M440 200C452 270 440 330 466 392C482 432 476 466 492 488M420 300C410 380 450 430 436 502M214 380C222 440 202 480 218 520M386 380C378 440 398 480 382 520" fill="none" stroke="{HAIR_DARK}" stroke-width="3" stroke-linecap="round" opacity=".6"/>'
    f'<path d="M148 240C144 268 138 284 124 304M142 372C130 398 116 414 112 436M452 240C456 268 462 284 476 304M458 372C470 398 484 414 488 436M178 420C180 448 172 468 160 484M422 420C420 448 428 468 440 484" fill="none" stroke="{HAIR_LIGHT}" stroke-width="3" stroke-linecap="round" opacity=".55"/>')},
    grid=(4, 8), bend=("hair.back", 22, 12, 0.35))
EAR = (f'<path d="M192 317C179 307 166 314 167 332C169 350 179 367 193 376Z" fill="{SKIN}" {SKIN_LINE}/>'
       f'<path d="M184 324C176 327 176 343 185 358" fill="none" stroke="{SKIN_SHADE}" stroke-width="3" stroke-linecap="round"/>')
layer("ear.l", "turn.ears", [162, 304, 36, 76], {"default": EAR})
layer("ear.r", "turn.ears", mirror_rect([162, 304, 36, 76]), {"default": mirror(EAR)})
# The bust after the master: bare shoulders with two buckled harness straps, a white bustier with a sweetheart neckline
# and a gold zip, and a navy jacket slipped down to the upper arms. It reaches past the canvas bottom, so breathing
# never uncovers that edge. Each side is drawn once and mirrored.
# The right outline from the neck: a sloping trapezius, the round of the shoulder and the upper arm.
SHOULDER_EDGE = "C348 506 354 514 366 519C386 528 412 534 456 543C492 551 518 566 534 593C547 617 550 644 553 668C556 696 563 718 568 742C572 766 574 790 576 814"
SHOULDER_HALF = (f'<path d="M298 488L348 488{SHOULDER_EDGE}L298 814Z" fill="{SKIN}"/>'
                 f'<path d="M348 488{SHOULDER_EDGE}" fill="none" {SKIN_LINE}/>')
BODY_SIDE = (
    # collarbone, the shoulder's shine and the crease where the arm meets the chest
    f'<path d="M232 531Q258 547 288 543" fill="none" stroke="{SKIN_SHADE}" stroke-width="2.6" stroke-linecap="round"/>'
    '<path d="M70 586Q84 565 114 556" fill="none" stroke="#fffaf7" stroke-width="5" stroke-linecap="round"/>'
    f'<path d="M122 610C140 634 142 666 126 696" fill="none" stroke="{SKIN_SHADE}" stroke-width="3" stroke-linecap="round"/>'
    # harness strap with its buckle
    f'<path d="M196 522L222 522C206 566 190 610 172 650C162 674 152 696 148 730L118 730C124 694 134 668 146 642C164 602 182 560 196 522Z" fill="#232947" {OUTLINE}/>'
    '<path d="M207 530C192 572 176 608 160 644" fill="none" stroke="#454d78" stroke-width="3" stroke-linecap="round"/>'
    f'<circle cx="196" cy="568" r="2.6" fill="{GOLD_DARK}"/>'
    f'<path d="M150 608L184 622L172 652L138 638Z" fill="none" stroke="{GOLD}" stroke-width="5" stroke-linejoin="round"/>'
    f'<path d="M146 620L178 633" fill="none" stroke="{GOLD_DARK}" stroke-width="2"/>')
# The jacket hangs on the upper arm and follows its outer contour, so the bust ends inside the canvas sides and only
# its bottom is cut: a page can seat it on an edge.
JACKET_SIDE = (
    f'<path d="M40 662C70 673 102 699 124 724L144 814L8 814C8 776 12 744 18 718C23 696 29 675 40 662Z" fill="{JACKET}" {OUTLINE}/>'
    f'<path d="M25 692C61 701 96 721 122 742L119 777C88 757 52 747 10 756C12 733 17 711 25 692Z" fill="#eef0f8" stroke="{LINE}" stroke-width="1.2"/>'
    '<path d="M40 662C70 673 102 699 124 724L125 737C100 713 70 691 31 679Z" fill="#12162d"/>'
    f'<path d="M105 752L137 814L116 814Z" fill="{LINING}"/>'
    f'<circle cx="32" cy="786" r="7" fill="{GOLD}" stroke="{GOLD_DARK}" stroke-width="1.6"/><circle cx="32" cy="786" r="2.4" fill="{JACKET}"/>'
    '<path d="M38 708Q70 721 106 733M52 770Q84 776 110 796" fill="none" stroke="#c6c9dd" stroke-width="2" stroke-linecap="round"/>')
BUSTIER = ("M135 695C150 662 175 647 202 647C236 649 276 666 300 683C324 666 364 649 398 647C425 647 450 662 465 695"
           "C479 722 480 752 471 775C465 791 456 803 450 814L150 814C144 803 135 791 129 775C120 752 121 722 135 695Z")
BUSTIER_SIDE = (
    '<path d="M127 732C130 774 164 797 208 797C250 797 283 780 294 752C272 772 242 783 208 781C172 778 142 762 127 732Z" fill="#d8d6ea" opacity=".85"/>'
    '<path d="M208 649C188 684 180 736 190 814" fill="none" stroke="#c3c2da" stroke-width="2"/>'
    '<path d="M146 690C166 667 200 659 234 665" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>'
    '<path d="M292 700Q268 712 246 708" fill="none" stroke="#cfcde4" stroke-width="2.4" stroke-linecap="round"/>')
layer("torso", "turn.body", [0, 484, 600, 330], {"default": (
    SHOULDER_HALF + mirror(SHOULDER_HALF) +
    f'<path d="M300 652Q297 668 300 684" fill="none" stroke="{SKIN_SHADE}" stroke-width="2.6" stroke-linecap="round"/>'
    f'{BODY_SIDE}{mirror(BODY_SIDE)}'
    f'{JACKET_SIDE}{mirror(JACKET_SIDE)}'
    f'<path d="{BUSTIER}" fill="{TOP}" {OUTLINE}/>'
    f'{BUSTIER_SIDE}{mirror(BUSTIER_SIDE)}'
    f'<path d="M296 706L296 814M304 706L304 814" fill="none" stroke="{GOLD}" stroke-width="3.4"/>'
    f'<path d="M300 679C309 679 314 686 312 695L305 712L295 712L288 695C286 686 291 679 300 679Z" fill="{GOLD}" stroke="{GOLD_DARK}" stroke-width="1.4"/>'
    f'<ellipse cx="300" cy="694" rx="3.6" ry="6" fill="{GOLD_DARK}"/>'
    )}, grid=(6, 4))
layer("neck", "neck.warp", [244, 394, 112, 170], {"default": (
    f'<path d="M253 400L252 512C272 532 328 532 348 512L347 400Z" fill="{SKIN}"/>'
    f'<path d="M253 400L347 400L347 442C326 470 274 470 253 442Z" fill="{SKIN_SHADE}"/>'
    f'<path d="M253 400L252 490M347 400L348 490" fill="none" {SKIN_LINE}/>'
    f'<path d="M251.5 468Q300 483 348.5 468L349 488Q300 504 251 488Z" fill="#151a33" {OUTLINE}/>'
    f'<path d="M300 480C307 488 311 494 310 500C308 512 292 512 290 500C289 494 293 488 300 480Z" fill="none" stroke="{GOLD}" stroke-width="3" stroke-linejoin="round"/>'
    f'<path d="M300 513L312 532L300 558L288 532Z" fill="url(#crystal)" stroke="{GOLD}" stroke-width="2" stroke-linejoin="round"/>')}, grid=(1, 2))
# A twisted gold necklace with an ornament and a crystal; it swings on the `pendant` chain.
NECKLACE = "M228 516C236 548 262 570 300 581C338 570 364 548 372 516"
layer("pendant", "turn.pendant", [216, 506, 168, 152], {"default": (
    f'<path d="{NECKLACE}" fill="none" stroke="{GOLD_DARK}" stroke-width="7" stroke-linecap="round"/>'
    f'<path d="{NECKLACE}" fill="none" stroke="{GOLD}" stroke-width="4.6" stroke-linecap="round"/>'
    f'<path d="{NECKLACE}" fill="none" stroke="#fbe3a0" stroke-width="1.6" stroke-dasharray="5 6" stroke-linecap="round"/>'
    f'<path d="M291 576C296 572 304 572 309 576L304 590L309 600L300 607L291 600L296 590Z" fill="{GOLD}" stroke="{GOLD_DARK}" stroke-width="1.4" stroke-linejoin="round"/>'
    f'<path d="M300 606L316 627L300 653L284 627Z" fill="url(#crystal)" stroke="{GOLD}" stroke-width="2.6" stroke-linejoin="round"/>'
    '<path d="M293 622L300 612L304 626" fill="none" stroke="#e8fffb" stroke-width="1.8" stroke-linecap="round"/>')},
    grid=(2, 4), bend=("pendant", 7, 4, 0.35))
layer("face.skin", "turn.face", [176, 140, 248, 322], {"default": (
    f'<path d="{face_outline()}" fill="url(#skin)" {SKIN_LINE}/>')},
    grid=(6, 6))
layer("face.shade", "turn.shade", [156, 90, 312, 296], {"default": (
    '<g transform="translate(0 7)" fill="#efbdae">' + "".join(f'<path d="{FRINGE[i][3]}"/>' for i in FRINGE_ORDER) + "</g>")},
    grid=(6, 4), blend="multiply", clip="face.skin")
layer("blush", "turn.mouth", [188, 328, 224, 46], {"default": (
    '<ellipse cx="226" cy="350" rx="24" ry="10" fill="#f59a9a" filter="url(#soft)"/>'
    '<ellipse cx="374" cy="350" rx="24" ry="10" fill="#f59a9a" filter="url(#soft)"/>')},
    grid=(4, 2), clip="face.skin", opacity={"axes": ["blush"], "keyforms": [[0], [1]]})
layer("nose", "turn.nose", [290, 344, 22, 26], {"default": (
    '<path d="M302 351Q300 358 298.5 362.5Q300.5 364 303 363" fill="none" stroke="#d58f7e" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>')})
# The mouth is drawn open; its warp closes it (the opening folds onto the lip line) and shapes it.
MOUTH_RECT = [272, 384, 56, 38]
MOUTH_OPENING = "M282 393Q300 397 318 393Q314 413 300 415Q286 413 282 393Z"
layer("mouth.shape", "mouth.warp", MOUTH_RECT, {"default": f'<path d="{MOUTH_OPENING}" fill="#8c2f37"/>'}, grid=(4, 4))
layer("mouth.inside", "mouth.warp", MOUTH_RECT, {"default": (
    '<path d="M283 393Q300 397 317 393L316 399Q300 402 284 399Z" fill="#fff"/>'
    '<ellipse cx="300" cy="413" rx="11" ry="6" fill="#e8787e"/>')}, grid=(4, 4), clip="mouth.shape")
layer("mouth.lips", "mouth.warp", MOUTH_RECT, {"default": (
    '<path d="M277 390.5Q300 399 323 389.5" fill="none" stroke="#a8524a" stroke-width="2.1" stroke-linecap="round"/>'
    '<path d="M292 403Q300 405 308 403" fill="none" stroke="#e3a194" stroke-width="1.6" stroke-linecap="round"/>')}, grid=(4, 4))
for side in ("l", "r"):
    flip = (lambda art: art) if side == "l" else mirror
    place = (lambda rect: rect) if side == "l" else mirror_rect
    layer(f"eye.white.{side}", f"blink.{side}", place(EYE_RECT), {"default": flip(EYE_WHITE)}, grid=(2, 2))
    layer(f"eye.iris.{side}", f"gaze.{side}", place(IRIS_RECT), {"default": flip(EYE_IRIS + eye_glints(side))}, grid=(2, 2), clip=f"eye.white.{side}")
    layer(f"eye.shade.{side}", f"blink.{side}", place(EYE_RECT), {"default": flip(EYE_SHADE)}, grid=(2, 2),
          blend="multiply", clip=f"eye.white.{side}")
    layer(f"eye.lash.{side}", f"blink.{side}", place(EYE_RECT), {"default": flip(EYE_LASH)}, grid=(2, 2))
layer("side.l", "turn.side", SIDE_RECT, {"default": SIDE_LOCK}, grid=(2, 8), bend=("hair.side.l", 18, 11, 0.15))
layer("side.r", "turn.side", mirror_rect(SIDE_RECT), {"default": mirror(SIDE_LOCK)}, grid=(2, 8), bend=("hair.side.r", 18, 11, 0.15))
CROWN = "M158 292C136 232 142 150 178 106C206 70 250 56 292 57C340 56 390 68 422 102C458 140 468 214 442 292C432 238 414 202 386 186C356 170 340 168 300 174C262 172 232 180 208 200C184 222 168 250 158 292Z"
layer("hair.crown", "turn.crown", [136, 50, 330, 250], {"default": (
    f'<path d="{CROWN}" fill="url(#hair)" {OUTLINE}/>')}, grid=(6, 4))
for strand_id in FRINGE_ORDER:
    chain, sway, tip, body, light, dark = FRINGE[strand_id]
    layer(strand_id, "turn.fringe", path_rect(body), {"default": lock(body, light=light, dark=dark)}, grid=(2, 5),
          bend=(chain, sway, tip, 0.1))
# The parting: short strokes fanning from the crown, and the gloss band across the locks.
layer("hair.parting", "turn.fringe", [176, 76, 240, 90], {"default": (
    f'<path d="M292 96C282 84 266 82 250 86M292 96C304 82 322 80 340 86M292 96C278 100 262 110 252 122M292 96C308 100 322 110 332 124" fill="none" stroke="{HAIR_DARK}" stroke-width="2" stroke-linecap="round" opacity=".7"/>'
    f'<path d="M188 152C206 128 232 114 262 110C238 124 214 140 194 164ZM312 108C348 104 384 118 410 146C378 128 346 120 316 120Z" fill="{HAIR_LIGHT}" opacity=".8"/>')})
# A thin looping lock that rises from the parting and swings out to the left.
AHOGE = "M298 94C296 52 280 18 244 14C196 10 138 38 122 74C110 102 126 120 152 118C136 106 132 90 142 76C162 46 206 24 244 25C270 28 282 52 286 94Z"
layer("ahoge", "turn.ahoge", path_rect(AHOGE, pad=4), {"default": (
    f'<path d="{AHOGE}" fill="url(#hair)" stroke="{LINE}" stroke-width="1.2" stroke-linejoin="round"/>'
    f'<path d="M290 70C282 40 266 20 240 19C204 18 164 36 142 62" fill="none" stroke="{HAIR_LIGHT}" stroke-width="2" stroke-linecap="round" opacity=".8"/>')},
    grid=(6, 4), bend=("ahoge", -10, -6, 0.0), root="bottom")
def star(cx, cy, outer, inner, points=5):
    import math
    coords = []
    for i in range(points * 2):
        r = outer if i % 2 == 0 else inner
        a = -math.pi / 2 + i * math.pi / points
        coords.append(f"{cx + r * math.cos(a):.1f} {cy + r * math.sin(a):.1f}")
    return "M" + "L".join(coords) + "Z"


# Crystal earrings hang at the jaw, in front of the side locks.
EARRING = (f'<circle cx="188" cy="378" r="4" fill="none" stroke="{GOLD}" stroke-width="2"/>'
           f'<path d="M188 382L188 400" stroke="{GOLD}" stroke-width="2"/>'
           f'<path d="M188 399L200 417L188 443L176 417Z" fill="url(#crystal)" stroke="{CRYSTAL_DARK}" stroke-width="1.2"/>'
           '<path d="M182 414L188 405L191 420" fill="none" stroke="#e8fffb" stroke-width="1.3" stroke-linecap="round"/>')
layer("earring.l", "turn.ears", [172, 372, 32, 74], {"default": EARRING})
layer("earring.r", "turn.ears", mirror_rect([172, 372, 32, 74]), {"default": mirror(EARRING)})
# A gold flower pin on the right of the fringe; its chains swing on the `pin` chain.
layer("hairpin.chain", "turn.fringe", [420, 226, 100, 118], {"default": (
    f'<path d="M446 236C448 290 484 316 508 296C520 284 508 260 494 238M446 236C450 310 478 352 500 328" fill="none" stroke="{GOLD}" stroke-width="2.4" stroke-linecap="round"/>'
    f'<path d="M500 322L507 332L500 342L493 332Z" fill="url(#crystal)" stroke="{CRYSTAL_DARK}" stroke-width="1"/>')},
    grid=(4, 4), bend=("pin", 6, 4, 0.1))
layer("hairpin", "turn.fringe", [398, 150, 100, 100], {"default": (
    f'<path d="{star(448, 200, 46, 17, 6)}" fill="{GOLD}" stroke="{GOLD_DARK}" stroke-width="1.6" stroke-linejoin="round"/>'
    f'<path d="{star(448, 200, 30, 12, 6)}" fill="#f6d27e"/>'
    f'<path d="M448 187C456 195 459 203 456 209C452 216 444 216 440 209C437 203 441 195 448 187Z" fill="url(#crystal)" stroke="{CRYSTAL_DARK}" stroke-width="1.4"/>')})
BROW_RECT = [200, 241, 72, 24]
BROW_WARP_RECT = [194, 233, 84, 40]
layer("brow.l", "brow.warp.l", BROW_RECT, {"default": BROW}, grid=(2, 1), opacity={"axes": [], "keyforms": [[0.85]]})
layer("brow.r", "brow.warp.r", mirror_rect(BROW_RECT), {"default": mirror(BROW)}, grid=(2, 1), opacity={"axes": [], "keyforms": [[0.85]]})


# The arms after the master's proportions: the upper arm hangs in the torso layer with its elbow below the canvas, and
# the forearm rises from there for a gesture, bent up in front of the chest; the hand turns on the wrist. The forearm
# is a puffy jacket sleeve gathered into a buckled cuff. The hands are traced from the reference drawings (a greeting
# wave and a pointing hand) and placed at the master's scale: a hand is about as long as the face.
# The forearm is drawn in its own frame: v across it (positive outwards), u along it from the wrist (0) to the elbow.
# A raster skin is drawn inside the canvas, so the raised arm is drawn as it is shown, both hands inside the frame.
# The elbow sits under the hanging upper arm and the forearm stands almost upright, so the hand continues its line
# with a slight bend instead of a zigzag at the wrist.
ELBOW, WRIST = (515, 1000), (505, 640)
FOREARM = (
    f'<path d="M-46 36C-74 44 -84 76 -80 112C-76 160 -62 210 -58 260L-60 520L60 520L58 260C62 210 80 160 84 112C88 72 76 44 48 36Z" fill="#29305e" {OUTLINE}/>'
    # the panels: a stripe up the inner side and a wider one on the outer side of the puff, as on the master
    # (lavender, so they do not read as holes against the white bustier behind)
    '<path d="M-28 108C-40 156 -48 226 -52 296L-54 520L-36 520L-34 296C-32 226 -30 166 -28 108Z" fill="#cfd2ea" stroke="#141a3d" stroke-width="1.4"/>'
    '<path d="M40 96C62 112 72 146 72 190C72 254 64 336 58 520L42 520C46 356 50 258 52 200C54 152 50 122 40 96Z" fill="#cfd2ea" stroke="#141a3d" stroke-width="1.4"/>'
    '<path d="M50 140C56 180 58 220 54 260" fill="none" stroke="#f2f3fb" stroke-width="3" stroke-linecap="round"/>'
    '<path d="M-66 70C-74 96 -72 122 -66 146" fill="none" stroke="#4a5694" stroke-width="5" stroke-linecap="round"/>'
    '<path d="M-52 44Q-58 62 -54 80M-14 40Q-10 58 -16 76M22 40Q30 60 24 82M6 130C8 250 10 380 12 520" fill="none" stroke="#56609a" stroke-width="2.4" stroke-linecap="round"/>'
    f'<path d="M-50 0L50 0C56 10 58 28 52 40L-52 40C-58 28 -56 10 -50 0Z" fill="#141831" {OUTLINE}/>'
    f'<path d="M8 4L34 4L34 36L8 36ZM14 10L28 10L28 30L14 30Z" fill="{GOLD}" fill-rule="evenodd" stroke="{GOLD_DARK}" stroke-width="1.2"/>'
    f'<path d="M14 20L40 20" stroke="{GOLD}" stroke-width="3" stroke-linecap="round"/>')
# The open palm is drawn as vector shapes (palm.py). The pointing hand, not used by the cues for now, is traced from
# its reference drawing (hands.json) with the wrist and fingertip it was measured at.
HANDS_DATA = json.loads((HERE / "hands.json").read_text())
HAND_LENGTH = 200


def transform_path(d, f):
    """Applies the point map f to every coordinate pair of an absolute M/L/C/Q/Z path."""
    numbers = iter(re.findall(r"-?\d+(?:\.\d+)?", d))
    pairs = [f(float(x), float(y)) for x, y in zip(numbers, numbers)]
    out, k = [], 0
    for command, args in re.findall(r"([MLCQZ])([^MLCQZ]*)", d):
        count = len(re.findall(r"-?\d+(?:\.\d+)?", args)) // 2
        out.append(command + " ".join(f"{x:.1f} {y:.1f}" for x, y in pairs[k:k + count]))
        k += count
    return "".join(out)


def transform_art(art, f):
    return re.sub(r'\bd="([^"]+)"', lambda m: f'd="{transform_path(m.group(1), f)}"', art)


def art_rect(art, pad=8):
    numbers = [float(n) for d in re.findall(r'\bd="([^"]+)"', art) for n in re.findall(r"-?\d+(?:\.\d+)?", d)]
    xs, ys = numbers[0::2], numbers[1::2]
    x0, y0 = int(min(xs)) - pad, int(min(ys)) - pad
    return [x0, y0, int(max(xs)) + pad - x0, int(max(ys)) + pad - y0]


def arm_frame():
    """The forearm's axis on the canvas: its unit vector towards the elbow and the outward normal."""
    import math
    dx, dy = ELBOW[0] - WRIST[0], ELBOW[1] - WRIST[1]
    length = math.hypot(dx, dy)
    return (dx / length, dy / length), (dy / length, -dx / length)


def place_forearm(art):
    (ax, ay), (nx, ny) = arm_frame()
    return transform_art(art, lambda v, u: (WRIST[0] + v * nx + u * ax, WRIST[1] + v * ny + u * ay))


def hand_map(hand, tilt, flip=False):
    """The map placing a hand drawn over a reference sheet: scaled to HAND_LENGTH, its wrist tucked into the cuff, turned `tilt` degrees outwards from the
    forearm; `flip` mirrors it across its wrist-to-tip line."""
    import math
    (ax, ay), _ = arm_frame()
    (wx, wy), (tx, ty) = hand["wrist"], hand["tip"]
    scale = HAND_LENGTH / math.hypot(tx - wx, ty - wy)
    base, target = math.atan2(ty - wy, tx - wx), math.atan2(-ay, -ax) + math.radians(tilt)
    cb, sb, ct, st = math.cos(base), math.sin(base), math.cos(target), math.sin(target)
    ox, oy = WRIST[0] + 14 * ax, WRIST[1] + 14 * ay

    def f(x, y):
        along, across = cb * (x - wx) + sb * (y - wy), -sb * (x - wx) + cb * (y - wy)
        across = -across if flip else across
        return ox + scale * (ct * along - st * across), oy + scale * (st * along + ct * across)
    return f


def place_hand(hand, tilt, flip=False):
    f = hand_map(hand, tilt, flip)
    # A shade warmer than the shoulders and with a firmer line, so a hand raised in front of them stands out.
    art = f'<path d="{hand["outline"]}" fill="url(#hand)" stroke="#a45f55" stroke-width="2" stroke-linejoin="round"/>'
    if "ink" in hand:
        art += f'<path d="{hand["ink"]}" fill="#a45f55" opacity=".85"/>'
    if "strokes" in hand:
        art += f'<path d="{hand["strokes"]}" fill="none" stroke="#a45f55" stroke-width="1.3" stroke-linecap="round" opacity=".55"/>'
    return transform_art(art, f)


SLEEVE = place_forearm(FOREARM)
# The pointing hand is traced from the reference's arm coming in from the side, palm down; on a forearm raised from
# below the palm faces the chest, so it is mirrored: the curled fingers turn inwards, the thumb over them.
OPEN_MAP = hand_map({"wrist": palm.WRIST, "tip": palm.TIP}, -8)
HANDS = {"default": palm.art(lambda d: transform_path(d, OPEN_MAP), "#a45f55", "url(#palm)", "#efb9a7"), "point": place_hand(HANDS_DATA["point"], 18, flip=True)}
ARM_RECT = art_rect(SLEEVE)
HAND_RECT = art_rect("".join(HANDS.values()))
for side in ("l", "r"):
    flip = mirror if side == "l" else (lambda art: art)
    place = mirror_rect if side == "l" else (lambda rect: rect)
    # The hand comes out of the cuff, so it is drawn first.
    layer(f"hand.{side}", f"wrist.{side}", place(HAND_RECT), {name: flip(art) for name, art in HANDS.items()},
          grid=(2, 2), frameSwitch={"parameter": f"arm.{side}.point", "steps": [[0.5, "point"]]})
    layer(f"sleeve.{side}", f"elbow.{side}", place(ARM_RECT), {"default": flip(SLEEVE)}, grid=(2, 4))


def arm_nodes():
    nodes = []
    hand_wrist = (WRIST[0] + 14 * arm_frame()[0][0], WRIST[1] + 14 * arm_frame()[0][1])
    for side, sign, mirrored in (("l", -1, True), ("r", 1, False)):
        at = (lambda p: [CANVAS["width"] - p[0], p[1]]) if mirrored else (lambda p: list(p))
        # lowered: dropped below the canvas, a little turned out; halfway; raised as drawn
        nodes.append({"id": f"elbow.{side}", "type": "bone", "parent": "chest", "pivot": at(ELBOW),
                      "axes": [f"arm.{side}", f"arm.{side}.point"],
                      "keyforms": [[10 * sign, 0, 440, 1, 1], [10 * sign, 0, 440, 1, 1],
                                   [6 * sign, 0, 170, 1, 1], [3 * sign, 0, 170, 1, 1],
                                   [0, 0, 0, 1, 1], [0, 0, 0, 1, 1]]})
        nodes.append({"id": f"wrist.{side}", "type": "bone", "parent": f"elbow.{side}", "pivot": at(hand_wrist),
                      "axes": [f"arm.{side}.wave"], "keyforms": [[-10 * sign, 0, 0, 1, 1], [0, 0, 0, 1, 1], [10 * sign, 0, 0, 1, 1]]})
    return nodes


def frame_list():
    items = []
    for layer_id, spec in LAYERS.items():
        for name, art in spec["frames"].items():
            items.append((layer_id, name, spec["rect"], art))
    return items


def pack(items):
    """Shelf packing, tallest first. Returns {(layer, frame): [x, y]} and the atlas height."""
    order = sorted(range(len(items)), key=lambda i: -items[i][2][3])
    placed = {}
    x = y = row_h = 0
    for i in order:
        layer_id, name, (_, _, w, h), _ = items[i]
        if x + w > ATLAS_WIDTH:
            x = 0
            y += row_h + GAP
            row_h = 0
        placed[(layer_id, name)] = [x, y]
        x += w + GAP
        row_h = max(row_h, h)
    return placed, y + row_h


def grid_keyforms(cols, rows, rect, axes_keys, offset):
    """Keyforms of a grid warp: `offset(values, row, col, x, y)` gives (dx, dy) for each grid point."""
    x0, y0, w, h = rect
    combos = [[]]
    for keys in axes_keys:
        combos = [combo + [key] for combo in combos for key in keys]
    keyforms = []
    for values in combos:
        flat = []
        for r in range(rows + 1):
            for c in range(cols + 1):
                dx, dy = offset(values, r, c, x0 + w * c / cols, y0 + h * r / rows)
                flat.extend([round(dx, 3), round(dy, 3)])
        keyforms.append(flat)
    return keyforms


def bend_warp(warp_id, parent, rect, chain, sway_amp, tip_amp, stiff, root):
    """A warp that bends a lock: the root stays, the rest sways with `<chain>.sway` and curls with `<chain>.tip`."""
    x, y, w, h = rect
    warp_rect = [x - 6, y - 6, w + 12, h + 12]
    rows = 6
    up = root == "bottom"

    def offset(values, r, c, px, py):
        sway, tip = values
        f = (rows - r) / rows if up else r / rows
        g = max(0.0, (f - stiff) / (1 - stiff))
        dx = sway_amp * sway * g ** 1.5 + tip_amp * tip * max(0.0, (g - 0.35) / 0.65) ** 2
        dy = 0.15 * abs(dx) * g * (1 if up else -1)
        return dx, dy

    return {"id": warp_id, "type": "warp", "parent": parent, "rect": warp_rect, "grid": {"cols": 2, "rows": rows},
            "axes": [f"{chain}.sway", f"{chain}.tip"],
            "keyforms": grid_keyforms(2, rows, warp_rect, [[-1, 0, 1], [-1, 0, 1]], offset)}


NECK_WARP_RECT = [238, 390, 124, 164]
MOUTH_WARP_RECT = [264, 372, 72, 60]  # columns on the corners (282, 318), a row on the lip line (392)
MOUTH_LINE_Y = 392


def mouth_offset(values, r, c, px, py):
    """Closed (open 0): everything below the lip line folds onto it. Form 1: the corners rise and widen; -1: narrow."""
    open_, form = values
    dy = (MOUTH_LINE_Y - py) * 0.97 * (1 - open_) if py > MOUTH_LINE_Y else 0
    side = -1 if px < 300 else 1 if px > 300 else 0
    corner = 1.0 if abs(px - 300) == 18 else 0.6 if abs(px - 300) > 18 else 0.0
    if form >= 0:
        dx = side * 5 * form * corner
        dy += -5 * form * corner + (2.5 * form if side == 0 and py > MOUTH_LINE_Y else 0)
    else:
        dx = -side * 7 * -form * corner
        dy += 2 * -form * corner
    return dx, dy


def eye_offset(values, r, c, px, py):
    """Closed (open 0): the eye folds onto the lash line. Smile 1: the lower lid rises in an arch."""
    open_, smile = values
    dy = (EYE_CLOSE_Y - py) * 0.92 * (1 - open_)
    if py > 305:
        dy -= (py - 305) * 0.5 * smile
    if c == 1:
        dy -= 5 * smile
    return 0, dy


def build_json(placed, atlas_height):
    unit = {"min": -1, "max": 1, "default": 0, "keys": [-1, 0, 1]}
    parameters = [
        {"id": "breath", "min": 0, "max": 1, "default": 0},
        {"id": "eyes.open", "min": 0, "max": 1, "default": 1},
        {"id": "mouth.open", "min": 0, "max": 1, "default": 0},
        {"id": "eyes.smile", "min": 0, "max": 1, "default": 0},
        {"id": "blush", "min": 0, "max": 1, "default": 0.4},
        *({"id": f"arm.{side}", "min": 0, "max": 1, "default": 0, "keys": [0, 0.3, 1]} for side in ("l", "r")),
        *({"id": f"arm.{side}.point", "min": 0, "max": 1, "default": 0} for side in ("l", "r")),
        *({"id": pid, **unit} for pid in ("head.yaw", "head.pitch", "head.roll", "body.yaw", "gaze.x", "gaze.y", "mouth.form", "brows.y", "brows.angle", "arm.l.wave", "arm.r.wave")),
        *({"id": f"{chain}.{part}", **unit} for chain in CHAINS for part in ("sway", "tip")),
    ]
    nodes = [
        {"id": "chest", "type": "bone", "pivot": [300, 800], "axes": ["breath"],
         "keyforms": [[0, 0, 0, 1, 1], [0, 0, -3, 1.01, 1.012]]},
        # head: roll turns it about the chin, yaw slides it a little; roll is the slower axis.
        {"id": "head", "type": "bone", "parent": "chest", "pivot": [300, 470], "axes": ["head.roll", "head.yaw"],
         "keyforms": [[5 * r, 5 * y, 0, 1, 1] for r in (-1, 0, 1) for y in (-1, 0, 1)]},
    ]
    for side in ("l", "r"):
        warp_rect = EYE_WARP_RECT if side == "l" else mirror_rect(EYE_WARP_RECT)
        nodes.append({"id": f"blink.{side}", "type": "warp", "parent": "turn.eyes", "rect": warp_rect,
                      "grid": {"cols": 2, "rows": 4}, "axes": ["eyes.open", "eyes.smile"],
                      "keyforms": grid_keyforms(2, 4, warp_rect, [[0, 1], [0, 1]], eye_offset)})
        brow_rect = BROW_WARP_RECT if side == "l" else mirror_rect(BROW_WARP_RECT)
        inner = 2 if side == "l" else 0
        nodes.append({"id": f"brow.warp.{side}", "type": "warp", "parent": "turn.brows", "rect": brow_rect,
                      "grid": {"cols": 2, "rows": 1}, "axes": ["brows.y", "brows.angle"],
                      "keyforms": grid_keyforms(2, 1, brow_rect, [[-1, 0, 1], [-1, 0, 1]],
                                                lambda v, r, c, px, py, inner=inner: (0, -7 * v[0] + (6 if c == inner else -2 if c != 1 else 2) * v[1]))})
        nodes.append({"id": f"gaze.{side}", "type": "warp", "parent": f"blink.{side}", "rect": warp_rect,
                      "grid": {"cols": 1, "rows": 1}, "axes": ["gaze.x", "gaze.y"],
                      "keyforms": grid_keyforms(1, 1, warp_rect, [[-1, 0, 1], [-1, 0, 1]],
                                                lambda v, r, c, px, py: (9 * v[0], 5 * v[1]))})
    # The neck follows the jaw when the head turns: its top moves most, its base not at all.
    nodes.append({"id": "neck.warp", "type": "warp", "parent": "chest", "rect": NECK_WARP_RECT,
                  "grid": {"cols": 1, "rows": 2}, "axes": ["head.yaw"],
                  "keyforms": grid_keyforms(1, 2, NECK_WARP_RECT, [[-1, 0, 1]], lambda v, r, c, px, py: ((5, 3, 0)[r] * v[0], 0))})
    nodes.append({"id": "mouth.warp", "type": "warp", "parent": "turn.mouth", "rect": MOUTH_WARP_RECT,
                  "grid": {"cols": 4, "rows": 3}, "axes": ["mouth.open", "mouth.form"],
                  "keyforms": grid_keyforms(4, 3, MOUTH_WARP_RECT, [[0, 1], [-1, 0, 1]], mouth_offset)})
    nodes.extend(arm_nodes())
    boxes = {}

    def cover(group, rect):
        x, y, w, h = rect
        box = boxes.get(group, [x, y, x + w, y + h])
        boxes[group] = [min(box[0], x), min(box[1], y), max(box[2], x + w), max(box[3], y + h)]

    for spec in LAYERS.values():
        if spec["parent"] in TURNS:
            cover(spec["parent"], spec["rect"])
    for node in nodes:
        if node.get("parent") in TURNS:
            cover(node["parent"], node["rect"])
    by_id = {node["id"]: node for node in nodes}
    for spec in LAYERS.values():
        warp = by_id.get(spec["parent"])
        if warp and warp.get("parent") in TURNS:
            cover(warp["parent"], spec["rect"])
    # Parents come before children: the turn warps go right after the head and chest bones.
    nodes[2:2] = turn_nodes(boxes)
    layers = []
    for order, (layer_id, spec) in enumerate(LAYERS.items()):
        parent = spec["parent"]
        if "bend" in spec:
            chain, sway_amp, tip_amp, stiff = spec["bend"]
            warp_id = f"bend.{layer_id}"
            nodes.append(bend_warp(warp_id, parent, spec["rect"], chain, sway_amp, tip_amp, stiff, spec.get("root", "top")))
            parent = warp_id
        w, h = spec["rect"][2], spec["rect"][3]
        cols, rows = spec["grid"]
        entry = {"id": layer_id, "parent": parent, "order": order}
        if "blend" in spec:
            entry["blend"] = spec["blend"]
        entry.update({"mesh": {"grid": {"cols": cols, "rows": rows}}, "rect": spec["rect"],
                      "frames": {name: [*placed[(layer_id, name)], w, h] for name in spec["frames"]}})
        for key in ("frameSwitch", "opacity", "clip"):
            if key in spec:
                entry[key] = spec[key]
        layers.append(entry)
    physics = []
    for chain_id, spec in CHAINS.items():
        last = spec["chain"]["segments"] - 1
        physics.append({"id": chain_id, "inputs": spec["inputs"], "chain": spec["chain"], "outputs": [
            {"parameter": f"{chain_id}.sway", "type": "angle", "segment": 0, "scale": round(spec["scale"], 5)},
            {"parameter": f"{chain_id}.tip", "type": "angle", "segment": last, "scale": round(spec["scale"], 5)},
        ]})
    return {
        "schemaVersion": "robla-avatar-v2",
        "id": "robla-example",
        "name": "Example avatar",
        "canvas": CANVAS,
        "atlas": {"file": "atlas.svg", "width": ATLAS_WIDTH, "height": atlas_height},
        "parameters": parameters,
        "nodes": nodes,
        "layers": layers,
        "physics": physics,
    }


def build_svg(items, placed, atlas_height):
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{ATLAS_WIDTH * ATLAS_SCALE}" height="{atlas_height * ATLAS_SCALE}" '
             f'viewBox="0 0 {ATLAS_WIDTH} {atlas_height}">', DEFS]
    for index, (layer_id, name, (x, y, w, h), art) in enumerate(items):
        if not art:
            continue
        fx, fy = placed[(layer_id, name)]
        clip = f"c{index}"
        parts.append(f'<clipPath id="{clip}"><rect x="{fx}" y="{fy}" width="{w}" height="{h}"/></clipPath>')
        parts.append(f'<g clip-path="url(#{clip})"><g transform="translate({fx - x} {fy - y})">{art}</g></g>')
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def write_skin(items, folder):
    """One full-canvas SVG per layer frame, the art clipped to the layer's rect, at the atlas scale."""
    folder.mkdir(parents=True, exist_ok=True)
    w, h = CANVAS["width"], CANVAS["height"]
    for layer_id, name, (x, y, rw, rh), art in items:
        file = f"{layer_id}.svg" if name == "default" else f"{layer_id}@{name}.svg"
        (folder / file).write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * ATLAS_SCALE}" height="{h * ATLAS_SCALE}" viewBox="0 0 {w} {h}">'
            f'{DEFS}<clipPath id="frame"><rect x="{x}" y="{y}" width="{rw}" height="{rh}"/></clipPath>'
            f'<g clip-path="url(#frame)">{art}</g></svg>\n', encoding="utf-8")


def write_guide(items, file):
    """The whole example at rest on a flat background: the composition guide for generating a skin."""
    w, h = CANVAS["width"], CANVAS["height"]
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * ATLAS_SCALE}" height="{h * ATLAS_SCALE}" viewBox="0 0 {w} {h}">',
             DEFS, f'<rect width="{w}" height="{h}" fill="#00ff00"/>']
    for index, (layer_id, name, (x, y, rw, rh), art) in enumerate(items):
        if name != "default" or not art:
            continue
        spec = LAYERS[layer_id]
        clip = f'mask="url(#k{spec["clip"].replace(".", "_")})"' if "clip" in spec else ""
        blend = f'style="mix-blend-mode:{spec["blend"]}"' if "blend" in spec else ""
        opacity = 'opacity="0.4"' if layer_id == "blush" else ""
        parts.append(f'<clipPath id="f{index}"><rect x="{x}" y="{y}" width="{rw}" height="{rh}"/></clipPath>')
        parts.append(f'<g {clip} {blend} {opacity}><g clip-path="url(#f{index})">{art}</g></g>')
        if any(other.get("clip") == layer_id for other in LAYERS.values()):
            parts.append(f'<mask id="k{layer_id.replace(".", "_")}" style="mask-type:alpha">{art}</mask>')
    parts.append("</svg>")
    file.write_text("\n".join(parts) + "\n", encoding="utf-8")


def main():
    items = frame_list()
    if "--guide" in sys.argv:
        write_guide(items, pathlib.Path(sys.argv[sys.argv.index("--guide") + 1]))
    if "--skin" in sys.argv:
        write_skin(items, pathlib.Path(sys.argv[sys.argv.index("--skin") + 1]))
    placed, atlas_height = pack(items)
    avatar = build_json(placed, atlas_height)
    (HERE / "avatar.json").write_text(json.dumps(avatar, indent=1) + "\n", encoding="utf-8")
    (HERE / "atlas.svg").write_text(build_svg(items, placed, atlas_height), encoding="utf-8")
    print(f"avatar.json and atlas.svg written; atlas {ATLAS_WIDTH} x {atlas_height} units, "
          f"{len(avatar['layers'])} layers, {len(avatar['nodes'])} nodes, {len(avatar['physics'])} chains")


if __name__ == "__main__":
    main()
