export const EDGE_TEXT = {
  protect: 'Protect frame edge',
  choose: 'Choose edge',
  sides: {
    left: 'Left',
    right: 'Right',
    top: 'Top',
    bottom: 'Bottom',
  },
  margin: (side) => `${side} margin`,
  pivot: 'Scale pivot Y (0–1)',
  clear: 'Clear edge protection',
  help: 'Enter a margin below 0.5. Zero protects the image edge. Clear a field to release a side. Clear all sides to animate this layer.',
  moving: 'Only static layers support edge protection. Remove the motion or clear edge protection.',
};
