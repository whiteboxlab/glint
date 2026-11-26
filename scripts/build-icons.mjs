import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const ASSETS_DIR = path.resolve(process.cwd(), 'assets');
fs.mkdirSync(ASSETS_DIR, { recursive: true });

// Canonical SVG emblem
const SVG_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256" fill="none">
  <rect x="16" y="16" width="224" height="224" rx="58" fill="#18181B"/>
  <path d="M68 98V80C68 73.37 73.37 68 80 68H98M158 68H176C182.63 68 188 73.37 188 80V98M188 158V176C188 182.63 182.63 188 176 188H158M98 188H80C73.37 188 68 182.63 68 176V158" stroke="#FFFFFF" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="128" cy="128" r="34" fill="#E11D48"/>
  <circle cx="116" cy="116" r="9.5" fill="#FFFFFF" fill-opacity="0.88"/>
</svg>
`;
fs.writeFileSync(path.join(ASSETS_DIR, 'icon.svg'), SVG_ICON, 'utf8');

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const nx = x1 + t * dx;
  const ny = y1 + t * dy;
  return Math.hypot(px - nx, py - ny);
}

function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function blend(dst, src) {
  const sa = src[3];
  const da = dst[3];
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return [0, 0, 0, 0];
  return [
    (src[0] * sa + dst[0] * da * (1 - sa)) / outA,
    (src[1] * sa + dst[1] * da * (1 - sa)) / outA,
    (src[2] * sa + dst[2] * da * (1 - sa)) / outA,
    outA
  ];
}

function sampleIcon(u, v) {
  // Normalized to 256x256 coordinate space
  const x = u * 256;
  const y = v * 256;

  // 1. Rounded dark slate tile (#18181B)
  const boxDist = sdRoundedBox(x, y, 128, 128, 112, 112, 58);
  let col = [0, 0, 0, 0];
  if (boxDist < 0) {
    col = [24, 24, 27, 1];
  }

  // 2. White viewfinder corner brackets (rounded strokes)
  const strokeHalf = 7.5;
  const segs = [
    // top-left
    [68, 98, 68, 76],
    [68, 76, 76, 68],
    [76, 68, 98, 68],
    // top-right
    [158, 68, 180, 68],
    [180, 68, 188, 76],
    [188, 76, 188, 98],
    // bottom-right
    [188, 158, 188, 180],
    [188, 180, 180, 188],
    [180, 188, 158, 188],
    // bottom-left
    [98, 188, 76, 188],
    [76, 188, 68, 180],
    [68, 180, 68, 158]
  ];
  let minSeg = Infinity;
  for (const s of segs) {
    const d = distToSegment(x, y, s[0], s[1], s[2], s[3]);
    if (d < minSeg) minSeg = d;
  }
  if (minSeg <= strokeHalf) {
    col = blend(col, [255, 255, 255, 1]);
  }

  // 3. Record crimson lens dot (#E11D48)
  const dCenter = Math.hypot(x - 128, y - 128);
  if (dCenter <= 34) {
    col = blend(col, [225, 29, 72, 1]);
  }

  // 4. Micro lens glint highlight
  const dGlint = Math.hypot(x - 116, y - 116);
  if (dGlint <= 9.5) {
    col = blend(col, [255, 255, 255, 0.88]);
  }

  return col;
}

function renderRgba(size, supersample = 4) {
  const rgba = Buffer.alloc(size * size * 4);
  const invN = 1 / (supersample * supersample);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < supersample; sy++) {
        for (let sx = 0; sx < supersample; sx++) {
          const u = (x + (sx + 0.5) / supersample) / size;
          const v = (y + (sy + 0.5) / supersample) / size;
          const s = sampleIcon(u, v);
          r += s[0] * s[3];
          g += s[1] * s[3];
          b += s[2] * s[3];
          a += s[3];
        }
      }
      const outA = a * invN;
      const idx = (y * size + x) * 4;
      if (outA > 1e-5) {
        rgba[idx] = Math.round(Math.min(255, (r * invN) / outA));
        rgba[idx + 1] = Math.round(Math.min(255, (g * invN) / outA));
        rgba[idx + 2] = Math.round(Math.min(255, (b * invN) / outA));
        rgba[idx + 3] = Math.round(Math.min(255, outA * 255));
      }
    }
  }
  return rgba;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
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
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function encodeIco(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const item of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = item.size >= 256 ? 0 : item.size;
    dir[1] = item.size >= 256 ? 0 : item.size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(item.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += item.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

const sizes = [16, 24, 32, 48, 64, 128, 256];
const rendered = sizes.map((size) => {
  const rgba = renderRgba(size, size <= 48 ? 6 : 4);
  return { size, png: encodePng(size, size, rgba) };
});

const png256 = rendered.find((r) => r.size === 256).png;
fs.writeFileSync(path.join(ASSETS_DIR, 'icon-256.png'), png256);
fs.writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), encodeIco(rendered));

console.log(`Generated assets/icon.svg, icon-256.png (${png256.length} B), and icon.ico (${sizes.length} sizes)`);
