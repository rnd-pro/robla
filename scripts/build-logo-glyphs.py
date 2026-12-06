#!/usr/bin/env python3
"""Builds src/logo/glyphs.js: the letters r, o, b, l, a of the robla logo's font pool as ready outlines.

Downloads the open (SIL Open Font License) Google Fonts families listed below into tmp/logo/fonts,
instances variable fonts at weight 400 (light letters) and 700 (bold letters; heavy display faces 400
only), and writes each glyph as an SVG path normalised to an x-height of 100 units, baseline 0, y down,
with its ink box, plus the white width inside the font's "n" (its counter), which sets the air.

Run from the repository root:
  python3 -m venv tmp/logo/.venv && tmp/logo/.venv/bin/pip install fonttools
  tmp/logo/.venv/bin/python scripts/build-logo-glyphs.py
"""
import concurrent.futures, json, pathlib, urllib.parse, urllib.request
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.pointInsidePen import PointInsidePen

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONTS = ROOT / 'tmp' / 'logo' / 'fonts'
OUT = ROOT / 'src' / 'logo' / 'glyphs.js'
SOURCE = 'https://raw.githubusercontent.com/google/fonts/main/ofl/'
DOWNLOADS = """playfairdisplay PlayfairDisplay[wght].ttf
librebodoni LibreBodoni[wght].ttf
ebgaramond EBGaramond[wght].ttf
librebaskerville LibreBaskerville[wght].ttf
lora Lora[wght].ttf
sourceserif4 SourceSerif4[opsz,wght].ttf
crimsonpro CrimsonPro[wght].ttf
fraunces Fraunces[SOFT,WONK,opsz,wght].ttf
literata Literata[opsz,wght].ttf
merriweather Merriweather[opsz,wdth,wght].ttf
inter Inter[opsz,wght].ttf
worksans WorkSans[wght].ttf
spacegrotesk SpaceGrotesk[wght].ttf
manrope Manrope[wght].ttf
dmsans DMSans[opsz,wght].ttf
outfit Outfit[wght].ttf
jost Jost[wght].ttf
nunito Nunito[wght].ttf
archivo Archivo[wdth,wght].ttf
ibmplexsans IBMPlexSans[wdth,wght].ttf
firasans FiraSans-Regular.ttf
firasans FiraSans-Bold.ttf
josefinsans JosefinSans[wght].ttf
jetbrainsmono JetBrainsMono[wght].ttf
ibmplexmono IBMPlexMono-Regular.ttf
ibmplexmono IBMPlexMono-Bold.ttf
spacemono SpaceMono-Regular.ttf
spacemono SpaceMono-Bold.ttf
firacode FiraCode[wght].ttf
courierprime CourierPrime-Regular.ttf
courierprime CourierPrime-Bold.ttf
archivoblack ArchivoBlack-Regular.ttf
anton Anton-Regular.ttf
alfaslabone AlfaSlabOne-Regular.ttf
abrilfatface AbrilFatface-Regular.ttf""".splitlines()

CHARS = 'robla'
# name, category, {weight: file}
POOL = [
    ('Playfair Display', 'book', 'PlayfairDisplay[wght].ttf'),
    ('Libre Bodoni', 'book', 'LibreBodoni[wght].ttf'),
    ('EB Garamond', 'book', 'EBGaramond[wght].ttf'),
    ('Libre Baskerville', 'book', 'LibreBaskerville[wght].ttf'),
    ('Lora', 'book', 'Lora[wght].ttf'),
    ('Source Serif 4', 'book', 'SourceSerif4[opsz,wght].ttf'),
    ('Crimson Pro', 'book', 'CrimsonPro[wght].ttf'),
    ('Fraunces', 'book', 'Fraunces[SOFT,WONK,opsz,wght].ttf'),
    ('Literata', 'book', 'Literata[opsz,wght].ttf'),
    ('Merriweather', 'book', 'Merriweather[opsz,wdth,wght].ttf'),
    ('Inter', 'sans', 'Inter[opsz,wght].ttf'),
    ('Work Sans', 'sans', 'WorkSans[wght].ttf'),
    ('Space Grotesk', 'sans', 'SpaceGrotesk[wght].ttf'),
    ('Manrope', 'sans', 'Manrope[wght].ttf'),
    ('DM Sans', 'sans', 'DMSans[opsz,wght].ttf'),
    ('Outfit', 'sans', 'Outfit[wght].ttf'),
    ('Jost', 'sans', 'Jost[wght].ttf'),
    ('Nunito', 'sans', 'Nunito[wght].ttf'),
    ('Archivo', 'sans', 'Archivo[wdth,wght].ttf'),
    ('IBM Plex Sans', 'sans', 'IBMPlexSans[wdth,wght].ttf'),
    ('Fira Sans', 'sans', {400: 'FiraSans-Regular.ttf', 700: 'FiraSans-Bold.ttf'}),
    ('Josefin Sans', 'sans', 'JosefinSans[wght].ttf'),
    ('JetBrains Mono', 'mono', 'JetBrainsMono[wght].ttf'),
    ('IBM Plex Mono', 'mono', {400: 'IBMPlexMono-Regular.ttf', 700: 'IBMPlexMono-Bold.ttf'}),
    ('Space Mono', 'mono', {400: 'SpaceMono-Regular.ttf', 700: 'SpaceMono-Bold.ttf'}),
    ('Fira Code', 'mono', 'FiraCode[wght].ttf'),
    ('Courier Prime', 'mono', {400: 'CourierPrime-Regular.ttf', 700: 'CourierPrime-Bold.ttf'}),
    ('Archivo Black', 'heavy', {400: 'ArchivoBlack-Regular.ttf'}),
    ('Anton', 'heavy', {400: 'Anton-Regular.ttf'}),
    ('Alfa Slab One', 'heavy', {400: 'AlfaSlabOne-Regular.ttf'}),
    ('Abril Fatface', 'heavy', {400: 'AbrilFatface-Regular.ttf'}),
]


def load(file, weight):
    font = TTFont(FONTS / file)
    if 'fvar' in font:
        axes = {a.axisTag: a.defaultValue for a in font['fvar'].axes}
        lo, hi = next((a.minValue, a.maxValue) for a in font['fvar'].axes if a.axisTag == 'wght')
        axes['wght'] = max(lo, min(hi, weight))
        font = instancer.instantiateVariableFont(font, axes)
    return font


def outline(font, char, scale):
    glyphs = font.getGlyphSet()
    name = font.getBestCmap()[ord(char)]
    pen = SVGPathPen(glyphs, ntos=lambda v: ('%.1f' % v).rstrip('0').rstrip('.'))
    glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, 0, 0)))
    bounds = BoundsPen(glyphs)
    glyphs[name].draw(bounds)
    x0, y0, x1, y1 = bounds.bounds
    return {'d': pen.getCommands(), 'x0': round(x0 * scale, 1), 'x1': round(x1 * scale, 1),
            'top': round(-y1 * scale, 1), 'bot': round(-y0 * scale, 1)}


def counter(font, scale):
    """Mean white width inside 'n' between 25% and 70% of the x-height, in x-height units of 100."""
    glyphs = font.getGlyphSet()
    glyph = glyphs[font.getBestCmap()[ord('n')]]
    bounds = BoundsPen(glyphs)
    glyph.draw(bounds)
    x0, _, x1, _ = bounds.bounds
    total, rows, xh = 0, 0, 100 / scale
    for k in range(12):
        y = xh * (0.25 + 0.45 * k / 11)
        steps = 240
        inside = []
        for i in range(steps + 1):
            x = x0 + (x1 - x0) * i / steps
            pen = PointInsidePen(glyphs, (x, y))
            glyph.draw(pen)
            inside.append(pen.getResult())
        if True in inside:
            first, last = inside.index(True), len(inside) - 1 - inside[::-1].index(True)
            white = sum(1 for v in inside[first:last + 1] if not v)
            total += white * (x1 - x0) / steps
            rows += 1
    return round(total / rows * scale, 2) if rows else 40


def x_height(font):
    glyphs = font.getGlyphSet()
    bounds = BoundsPen(glyphs)
    glyphs[font.getBestCmap()[ord('x')]].draw(bounds)
    return bounds.bounds[3]

def fetch():
    FONTS.mkdir(parents=True, exist_ok=True)

    def get(line):
        folder, file = line.split(' ', 1)
        target = FONTS / file
        if not target.exists():
            urllib.request.urlretrieve(SOURCE + folder + '/' + urllib.parse.quote(file), target)

    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        list(pool.map(get, DOWNLOADS))


def copyright_of(font):
    names = font['name']
    return str(names.getDebugName(0) or '').strip()


def main():
    fetch()
    fonts, credits = [], {}
    for name, cat, files in POOL:
        weights = files if isinstance(files, dict) else {400: files, 700: files}
        if cat == 'heavy':
            weights = {400: weights[400]}
        for weight, file in weights.items():
            font = load(file, weight)
            credits.setdefault(name, copyright_of(TTFont(FONTS / file)))
            scale = 100 / x_height(font)
            fonts.append({'name': name, 'cat': cat, 'weight': weight, 'counter': counter(font, scale),
                          'glyphs': {c: outline(font, c, scale) for c in CHARS}})
    notice = '\n'.join(' * ' + name + ': ' + text for name, text in credits.items())
    OUT.write_text(
        '// Generated by scripts/build-logo-glyphs.py; do not edit by hand.\n'
        '/*\n * Letter outlines of the robla logo, derived from these fonts, each licensed under the\n'
        ' * SIL Open Font License 1.1 (https://openfontlicense.org):\n' + notice + '\n */\n'
        'export default ' + json.dumps({'xHeight': 100, 'fonts': fonts}, separators=(',', ':')) + ';\n')
    print(len(fonts), 'faces', round(OUT.stat().st_size / 1024), 'KB ->', OUT.relative_to(ROOT))


if __name__ == '__main__':
    main()
