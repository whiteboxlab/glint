import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const ASSETS_DIR = path.resolve(process.cwd(), 'assets');
fs.mkdirSync(ASSETS_DIR, { recursive: true });

// Canonical Glint SVG emblem: crimson porcelain tile + open optical aperture ring + 4-point glint spark
const SVG_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256" fill="none">
  <rect x="16" y="16" width="224" height="224" rx="60" fill="#E11D48"/>
  <path d="M186.5 134 A59 59 0 1 1 122 69.5" stroke="#FFFFFF" stroke-width="22" stroke-linecap="round"/>
  <circle cx="128" cy="128" r="20" fill="#FFFFFF"/>
  <path d="M174 52 C175.8 70.5 185.5 80.2 204 82 C185.5 83.8 175.8 93.5 174 112 C172.2 93.5 162.5 83.8 144 82 C162.5 80.2 172.2 70.5 174 52 Z" fill="#FFFFFF"/>
</svg>
`;
fs.writeFileSync(path.join(ASSETS_DIR, 'icon.svg'), SVG_ICON, 'utf8');

function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Signed distance to an open circular arc with rounded caps.
 * Angles in radians using standard screen coords (0 = right, +PI/2 = down, -PI/2 = up).
 * Draws from startAngle clockwise to endAngle (with endAngle > startAngle).
 */
function sdArc(px, py, cx, cy, radius, halfThickness, startAngle, endAngle) {
  const dx = px - cx;
  const dy = py - cy;
  let ang = Math.atan2(dy, dx);
  while (ang < startAngle) ang += Math.PI * 2;
  if (ang <= endAngle) {
    return Math.abs(Math.hypot(dx, dy) - radius) - halfThickness;
  }
  const sx = cx + Math.cos(startAngle) * radius;
  const sy = cy + Math.sin(startAngle) * radius;
  const ex = cx + Math.cos(endAngle) * radius;
  const ey = cy + Math.sin(endAngle) * radius;
  return Math.min(Math.hypot(px - sx, py - sy), Math.hypot(px - ex, py - ey)) - halfThickness;
}

/**
 * Exact 4-point concave glint spark (astroid-like diamond formed by subtracting 4 corner circles).
 */
function insideGlintSpark(px, py, cx, cy, radius) {
  const ax = Math.abs(px - cx);
  const ay = Math.abs(py - cy);
  if (ax > radius || ay > radius) return false;
  // Slightly fuller than pure astroid so tips stay crisp even at 16px/24px
  const k = radius * 1.06;
  const dCorner = Math.hypot(k - ax, k - ay);
  return dCorner > k * 0.945;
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
  const x = u * 256;
  const y = v * 256;

  // 1. Crimson rounded tile (#E11D48)
  const boxDist = sdRoundedBox(x, y, 128, 128, 112, 112, 60);
  let col = [0, 0, 0, 0];
  if (boxDist < 0) {
    col = [225, 29, 72, 1];
  }

  // 2. Open optical aperture ring (leaves clean 100-degree opening at top-right for the glint spark)
  // Screen coords: 0 = 3 o'clock, PI/2 = 6 o'clock, PI = 9 o'clock, 3*PI/2 = 12 o'clock
  const arcDist = sdArc(x, y, 128, 128, 59, 11, 0.10, Math.PI * 1.47);
  if (arcDist <= 0) {
    col = blend(col, [255, 255, 255, 1]);
  }

  // 3. Center optical core dot
  if (Math.hypot(x - 128, y - 128) <= 20) {
    col = blend(col, [255, 255, 255, 1]);
  }

  // 4. Crisp 4-point glint spark nestled in the top-right aperture opening
  if (insideGlintSpark(x, y, 174, 82, 30)) {
    col = blend(col, [255, 255, 255, 1]);
  }

  return col;
}

function sampleRecordingTrayIcon(u, v) {
  const x = u * 256;
  const y = v * 256;
  let col = [0, 0, 0, 0];
  const d = Math.hypot(x - 128, y - 128);
  // Crisp solid crimson circular badge with crisp white outer rim & recording core
  if (d <= 116) {
    col = [225, 29, 72, 1];
  }
  if (d >= 86 && d <= 104) {
    col = blend(col, [255, 255, 255, 0.96]);
  }
  if (d <= 46) {
    col = blend(col, [255, 255, 255, 1]);
  }
  return col;
}

function renderRgba(size, supersample = 4, sampler = sampleIcon) {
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
          const s = sampler(u, v);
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
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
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
  header.writeUInt16LE(1, 2);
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
  const rgba = renderRgba(size, size <= 48 ? 6 : 4, sampleIcon);
  return { size, png: encodePng(size, size, rgba) };
});

const traySizes = [16, 24, 32, 48, 64];
const renderedRecTray = traySizes.map((size) => {
  const rgba = renderRgba(size, 6, sampleRecordingTrayIcon);
  return { size, png: encodePng(size, size, rgba) };
});

const png256 = rendered.find((r) => r.size === 256).png;
fs.writeFileSync(path.join(ASSETS_DIR, 'icon-256.png'), png256);
fs.writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), encodeIco(rendered));
fs.writeFileSync(path.join(ASSETS_DIR, 'tray-recording.ico'), encodeIco(renderedRecTray));

console.log(
  `Generated Glint assets/icon.svg, icon-256.png (${png256.length} B), icon.ico (${sizes.length} sizes), and tray-recording.ico (${traySizes.length} sizes)`
);
