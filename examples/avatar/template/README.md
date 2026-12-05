# Skin generation template (anime bust)

A skin for the example rig (`examples/avatar/avatar.json`) is generated in an image chat (ChatGPT, Gemini) from
`guide.png`: the rig's layout on a 600 x 800 canvas (the image is 1200 x 1600), on a flat `#00FF00` background.
The rig moves parts at fixed places, so the generated character must keep the guide's composition: the same head
size and position, eyes, nose and mouth on the same lines, the same shoulders.

## Step 1: the front view

Attach `guide.png` and send (fill in the character):

```text
Repaint the attached image as a high-quality anime character illustration, in the style of a polished 2D
VTuber / visual novel model: clean line art, soft cel shading with gentle gradients, detailed glossy hair with
many strands and highlights, large detailed eyes with several highlights.

Character: <describe her or him: hair colour and style, eye colour, outfit, age, mood>.

Keep the composition of the attached image exactly: the same canvas (portrait, 3:4), the same head size and
position, the eyes, nose and mouth at the same heights, the same neck and shoulders, the figure cut at the same
place at the bottom. Front view, facing the viewer, looking straight ahead, symmetric pose, arms down and out of
the frame. Eyes open, mouth slightly open, neutral friendly expression.

Background: one flat pure green colour (#00FF00) everywhere, no shadow, no gradient, no floor. Do not use
bright green anywhere on the character. No text, no watermark, no frame.
```

If the chat returns another shape (ChatGPT makes 2:3 portraits), keep it: the importer scales and aligns the image
to the guide. Save the result as PNG (`front.png`).

The next steps (one image per part, with the hidden areas drawn in) are described when the importer is ready.
