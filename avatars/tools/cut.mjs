// Cuts a layer out of a drawn image: its pixels are copied unchanged, never redrawn.

/** The image with only the pixels `kept(x, y, rgba)` names; `kept` may also be a set of pixel indices. */
export function keep(image, kept) {
  let data = new Uint8Array(image.data.length);
  for (let i = 0; i < image.width * image.height; i += 1) {
    let rgba = image.data.subarray(i * 4, i * 4 + 4);
    let wanted = kept instanceof Set ? kept.has(i) : kept(i % image.width, Math.floor(i / image.width), rgba);
    if (wanted) data.set(rgba, i * 4);
  }
  return { width: image.width, height: image.height, data };
}

export const insidePolygon = (points) => (x, y) => points.reduce((inside, [ax, ay], n) => {
  let [bx, by] = points.at(n - 1);
  return (ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !inside : inside;
}, false);

/** The pixels reached from each seed point through neighbours that `alike(rgba, seedRgba)` accepts. */
export function connected(image, seeds, alike) {
  let { width, height, data } = image;
  let found = new Set();
  for (let [sx, sy] of seeds) {
    let seed = data.subarray((sy * width + sx) * 4, (sy * width + sx) * 4 + 4);
    let queue = [sy * width + sx];
    while (queue.length) {
      let i = queue.pop();
      if (found.has(i) || !alike(data.subarray(i * 4, i * 4 + 4), seed)) continue;
      found.add(i);
      let x = i % width;
      if (x > 0) queue.push(i - 1);
      if (x < width - 1) queue.push(i + 1);
      if (i >= width) queue.push(i - width);
      if (i < width * (height - 1)) queue.push(i + width);
    }
  }
  return found;
}

/** Peels the light blend a removed background leaves on an edge that has no outline: pixels within `reach` of
 * transparency that `blend(rgba)` names. */
export function defringe(image, reach, blend) {
  let { width, data } = image;
  let bare = (x, y) => data[(y * width + x) * 4 + 3] < 8;
  return keep(image, (x, y, rgba) => {
    if (!blend(rgba)) return true;
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        if (x + dx >= 0 && y + dy >= 0 && x + dx < width && y + dy < image.height && bare(x + dx, y + dy)) return false;
      }
    }
    return true;
  });
}
