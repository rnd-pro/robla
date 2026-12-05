// PNG reading and writing for the avatar packer (Node only: it uses zlib). Reads 8-bit, non-interlaced greyscale,
// grey+alpha, RGB, RGBA and palette images into RGBA; writes RGBA with a per-row filter chosen by the usual
// smallest-sum heuristic.
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** Reverses the PNG row filters in place. `bpp` is bytes per pixel, `stride` bytes per row. */
function unfilter(data, height, stride, bpp) {
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const type = data[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? out[row + x - bpp] : 0;
      const b = y > 0 ? out[row - stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[row - stride + x - bpp] : 0;
      const raw = data[src + x];
      const predicted = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : paeth(a, b, c);
      if (type > 4) throw new Error(`PNG: unknown filter ${type}`);
      out[row + x] = (raw + predicted) & 0xff;
    }
  }
  return out;
}

/** Decodes a PNG into `{ width, height, data }`, data being RGBA bytes. */
export function decodePng(buffer) {
  if (!SIGNATURE.equals(buffer.subarray(0, 8))) throw new Error('PNG: bad signature');
  let header;
  let palette;
  let transparency;
  const chunks = [];
  for (let at = 8; at < buffer.length;) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') transparency = body;
    else if (type === 'IDAT') chunks.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  if (!header) throw new Error('PNG: no header');
  const { width, height, depth, color, interlace } = header;
  const channels = CHANNELS[color];
  if (depth !== 8 || !channels || interlace) throw new Error('PNG: only 8-bit, non-interlaced images are read');
  const pixels = unfilter(inflateSync(Buffer.concat(chunks)), height, width * channels, channels);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const s = i * channels;
    const d = i * 4;
    if (color === 6) data.set(pixels.subarray(s, s + 4), d);
    else if (color === 2) {
      data.set(pixels.subarray(s, s + 3), d);
      data[d + 3] = 255;
    } else if (color === 3) {
      const index = pixels[s];
      data.set(palette.subarray(3 * index, 3 * index + 3), d);
      data[d + 3] = transparency && index < transparency.length ? transparency[index] : 255;
    } else {
      data[d] = data[d + 1] = data[d + 2] = pixels[s];
      data[d + 3] = color === 4 ? pixels[s + 1] : 255;
    }
  }
  return { width, height, data };
}

function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

/** Encodes RGBA bytes `{ width, height, data }` as a PNG buffer. */
export function encodePng({ width, height, data }) {
  const stride = width * 4;
  const filtered = Buffer.alloc(height * (stride + 1));
  const candidate = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    let best = Infinity;
    for (let type = 0; type <= 4; type += 1) {
      let sum = 0;
      for (let x = 0; x < stride; x += 1) {
        const i = y * stride + x;
        const a = x >= 4 ? data[i - 4] : 0;
        const b = y > 0 ? data[i - stride] : 0;
        const c = x >= 4 && y > 0 ? data[i - stride - 4] : 0;
        const predicted = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : paeth(a, b, c);
        const value = (data[i] - predicted) & 0xff;
        candidate[x] = value;
        sum += value < 128 ? value : 256 - value;
      }
      if (sum < best) {
        best = sum;
        filtered[y * (stride + 1)] = type;
        filtered.set(candidate, y * (stride + 1) + 1);
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(filtered, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
