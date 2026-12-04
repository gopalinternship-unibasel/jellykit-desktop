// Draws the app icon and writes build/icon.png and build/icon-mac.png (1024 px) and build/icon.ico (16 to 256 px).
// The picture is this app's own "disk map": a grid of tool squares, part of them saved.
// It deliberately does not reuse the Jellykit logo.  Run: node scripts/make-icon.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const PLATE = hex('#2450d3');
const PLATE_EDGE = hex('#16379c');
const SAVED = hex('#f4f6fa');
const LIVE = hex('#5fe0ea');

// s = saved, l = being saved now, n = not saved yet
const GRID = ['sss', 'sln', 'snn'];
/** At 16 px three squares per row would blur, so the smallest size shows two. */
const GRID_SMALL = ['ss', 'ln'];

/** Signed distance from point to a rounded rectangle (negative inside). */
function roundedBox(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const qx = Math.abs(px - cx) - (w / 2 - r);
  const qy = Math.abs(py - cy) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Whole-pixel layout for one size, so every square lands exactly on the pixel grid. */
function layout(size) {
  if (size <= 16) return { grid: GRID_SMALL, inset: 0, margin: 2, gap: 2, cell: 5, radius: 0, stroke: 1 };
  const gap = Math.max(1, Math.round(size * 0.05));
  let margin = Math.round(size * 0.19);
  for (const tryMargin of [margin, margin + 1, margin - 1]) {
    if ((size - 2 * tryMargin - 2 * gap) % 3 === 0) {
      margin = tryMargin;
      break;
    }
  }
  return {
    grid: GRID,
    inset: size > 32 ? Math.round(size * 0.035) : 0,
    margin,
    gap,
    cell: (size - 2 * margin - 2 * gap) / 3,
    radius: size > 32 ? Math.round(size * 0.04) : 0,
    stroke: size <= 24 ? 1 : Math.max(2, Math.round(size * 0.034)),
  };
}

/** Returns RGBA pixels. All geometry is in pixels; edges are anti-aliased over one pixel. */
function render(size) {
  const px = new Uint8Array(size * size * 4);
  const { grid, inset, margin, gap, cell, radius, stroke } = layout(size);
  const plateSize = size - 2 * inset;
  const plateRadius = plateSize * 0.21;

  const over = (i, rgb, alpha) => {
    if (alpha <= 0) return;
    const a0 = px[i + 3] / 255;
    const a = alpha + a0 * (1 - alpha);
    for (let c = 0; c < 3; c++) px[i + c] = Math.round((rgb[c] * alpha + px[i + c] * a0 * (1 - alpha)) / a);
    px[i + 3] = Math.round(a * 255);
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x + 0.5;
      const v = y + 0.5;
      const i = (y * size + x) * 4;

      const inPlate = clamp01(0.5 - roundedBox(u, v, inset, inset, plateSize, plateSize, plateRadius));
      if (inPlate <= 0) continue;
      // A slightly darker lower edge gives the plate some body without a gradient wash.
      const shade = clamp01((v / size - 0.55) / 0.45) * 0.55;
      over(i, [0, 1, 2].map((c) => PLATE[c] + (PLATE_EDGE[c] - PLATE[c]) * shade), inPlate);

      for (let row = 0; row < grid.length; row++) {
        for (let col = 0; col < grid.length; col++) {
          const kind = grid[row][col];
          const d = roundedBox(u, v, margin + col * (cell + gap), margin + row * (cell + gap), cell, cell, radius);
          if (d > 1) continue;
          if (kind === 'n') {
            over(i, SAVED, clamp01(0.5 - d) * clamp01(0.5 + d + stroke) * 0.62);
          } else {
            over(i, kind === 'l' ? LIVE : SAVED, clamp01(0.5 - d));
          }
        }
      }
    }
  }
  return px;
}

// ---- PNG and ICO encoding -------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, data } of images) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4); // colour planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

/**
 * macOS draws app icons on a 1024 px canvas with a transparent margin: the plate takes about
 * 824 px in the middle, so that the icon sits at the same size as the other icons in the Dock.
 */
function withMargin(size, inner) {
  const small = render(inner);
  const px = new Uint8Array(size * size * 4);
  const offset = Math.round((size - inner) / 2);
  for (let y = 0; y < inner; y++) {
    px.set(small.subarray(y * inner * 4, (y + 1) * inner * 4), ((y + offset) * size + offset) * 4);
  }
  return px;
}

mkdirSync(path.join(root, 'build'), { recursive: true });
// Linux and the window icon: the full plate, large enough for every size the desktop asks for.
writeFileSync(path.join(root, 'build', 'icon.png'), png(1024, render(1024)));
// macOS: electron-builder turns this into the .icns file.
writeFileSync(path.join(root, 'build', 'icon-mac.png'), png(1024, withMargin(1024, 824)));
const sizes = [16, 24, 32, 48, 64, 128, 256];
writeFileSync(path.join(root, 'build', 'icon.ico'), ico(sizes.map((size) => ({ size, data: png(size, render(size)) }))));
console.log(`build/icon.png and build/icon-mac.png (1024 px) and build/icon.ico (${sizes.join(', ')} px) written`);
