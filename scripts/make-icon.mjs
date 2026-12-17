/*
 * Generates icon.png (512x512) with no external dependencies.
 * The artwork mirrors the in-app brand mark: a rounded gradient tile with a
 * white sun and mountain range. Run with: npm run icon
 */
import { writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SIZE = 512;
const SCALE = 2;
const W = SIZE * SCALE;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}
const CRC_TABLE = crcTable();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, "ascii");
  const body = Buffer.concat([typeBuffer, data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  typeBuffer.copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ];
}

function gradient(t) {
  const stops = [
    [0, [111, 140, 255]],
    [0.58, [160, 107, 255]],
    [1, [255, 122, 182]]
  ];
  for (let i = 0; i < stops.length - 1; i += 1) {
    const [from, c1] = stops[i];
    const [to, c2] = stops[i + 1];
    if (t <= to) {
      const local = (t - from) / (to - from);
      return mix(c1, c2, Math.max(0, Math.min(1, local)));
    }
  }
  return stops[stops.length - 1][1];
}

function insideRoundRect(x, y, left, top, right, bottom, radius) {
  if (x < left || x > right || y < top || y > bottom) return false;
  const cx = Math.min(Math.max(x, left + radius), right - radius);
  const cy = Math.min(Math.max(y, top + radius), bottom - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function insideCircle(x, y, cx, cy, radius) {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const xi = points[i][0];
    const yi = points[i][1];
    const xj = points[j][0];
    const yj = points[j][1];
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

const margin = 14 * SCALE;
const radius = 118 * SCALE;
const left = margin;
const top = margin;
const right = W - 1 - margin;
const bottom = W - 1 - margin;

const sun = { x: W * 0.315, y: W * 0.305, r: W * 0.073 };
const mountains = [
  [W * 0.10, W * 0.86],
  [W * 0.29, W * 0.55],
  [W * 0.43, W * 0.69],
  [W * 0.59, W * 0.43],
  [W * 0.9, W * 0.86],
  [W * 0.9, W * 0.9],
  [W * 0.1, W * 0.9]
];

const hi = Buffer.alloc(W * W * 4);
for (let y = 0; y < W; y += 1) {
  for (let x = 0; x < W; x += 1) {
    const offset = (y * W + x) * 4;
    if (!insideRoundRect(x + 0.5, y + 0.5, left, top, right, bottom, radius)) continue;
    const t = (x + y) / (2 * (W - 1));
    const rgb = gradient(t);
    let r = rgb[0];
    let g = rgb[1];
    let b = rgb[2];

    const isSun = insideCircle(x + 0.5, y + 0.5, sun.x, sun.y, sun.r);
    const isMountain = insidePolygon(x + 0.5, y + 0.5, mountains);
    if (isSun || isMountain) {
      const strength = isSun ? 0.97 : 0.94;
      r = Math.round(r + (255 - r) * strength);
      g = Math.round(g + (255 - g) * strength);
      b = Math.round(b + (255 - b) * strength);
    }

    hi[offset] = r;
    hi[offset + 1] = g;
    hi[offset + 2] = b;
    hi[offset + 3] = 255;
  }
}

const rgba = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let sy = 0; sy < SCALE; sy += 1) {
      for (let sx = 0; sx < SCALE; sx += 1) {
        const o = ((y * SCALE + sy) * W + (x * SCALE + sx)) * 4;
        const alpha = hi[o + 3] / 255;
        r += hi[o] * alpha;
        g += hi[o + 1] * alpha;
        b += hi[o + 2] * alpha;
        a += hi[o + 3];
      }
    }
    const samples = SCALE * SCALE;
    const o = (y * SIZE + x) * 4;
    const alpha = a / samples;
    const weight = alpha / 255 || 0;
    if (weight > 0) {
      rgba[o] = Math.round(r / samples / weight);
      rgba[o + 1] = Math.round(g / samples / weight);
      rgba[o + 2] = Math.round(b / samples / weight);
    }
    rgba[o + 3] = Math.round(alpha);
  }
}

const target = resolve(root, "icon.png");
await writeFile(target, encodePng(SIZE, SIZE, rgba));
console.log(`Wrote ${target}`);
