/**
 * Fits the avatar's head rectangle into a screen-space area, preserving proportions.
 * Coordinates in `head` and the returned view are avatar canvas units.
 * Returns null for avatars without head metadata, allowing the caller's existing framing.
 */
export function fitAvatarHead(avatar, { width, height, area }) {
  if (!avatar.head) return null;
  const [x, y, headWidth, headHeight] = avatar.head;
  if (![width, height, area.width, area.height, headWidth, headHeight].every((value) => Number.isFinite(value) && value > 0)
    || ![x, y, area.x, area.y].every(Number.isFinite)) {
    throw new RangeError('Head framing needs finite coordinates and positive dimensions');
  }
  const eyeLine = avatar.eyeLine ?? y + headHeight / 2;
  if (!Number.isFinite(eyeLine) || eyeLine <= y || eyeLine >= y + headHeight) {
    throw new RangeError('Eye line must be inside the head rectangle');
  }
  const eyeY = area.y + area.height * .45;
  const scale = Math.min(
    area.width / headWidth,
    (eyeY - area.y) / (eyeLine - y),
    (area.y + area.height - eyeY) / (y + headHeight - eyeLine),
  );
  return {
    x: x + headWidth / 2 - (area.x + area.width / 2) / scale,
    y: eyeLine - eyeY / scale,
    width: width / scale,
    height: height / scale,
  };
}
