import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const bg = [28, 25, 23, 255]; // #1C1917 warm charcoal
  const border = [63, 59, 53, 255];
  const ivory = [250, 249, 246, 255]; // #FAF9F6
  const gold = [217, 119, 6, 255]; // #D97706 saffron amber

  const pad = Math.round(size * 0.08);
  const stroke = Math.max(2, Math.round(size * 0.015));

  // Simple crisp geometric editorial "L" glyph + amber period dot
  const lLeft = Math.round(size * 0.31);
  const lTop = Math.round(size * 0.24);
  const lBottom = Math.round(size * 0.74);
  const lStemW = Math.round(size * 0.11);
  const lBaseW = Math.round(size * 0.29);
  const lBaseH = Math.round(size * 0.095);
  const serifTop = Math.round(size * 0.045);
  const serifOut = Math.round(size * 0.04);

  const dotCx = size * 0.695;
  const dotCy = size * 0.695;
  const dotR = size * 0.062;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      let color = bg;

      // Subtle inner frame border
      const inOuter =
        x >= pad && x < size - pad && y >= pad && y < size - pad;
      const inInner =
        x >= pad + stroke &&
        x < size - pad - stroke &&
        y >= pad + stroke &&
        y < size - pad - stroke;
      if (inOuter && !inInner) {
        color = border;
      }

      // Vertical stem of L
      const inStem =
        x >= lLeft && x < lLeft + lStemW && y >= lTop && y < lBottom;
      // Top serif cap
      const inTopSerif =
        x >= lLeft - serifOut &&
        x < lLeft + lStemW + serifOut &&
        y >= lTop &&
        y < lTop + serifTop;
      // Bottom base bar of L
      const inBase =
        x >= lLeft - serifOut &&
        x < lLeft + lBaseW &&
        y >= lBottom - lBaseH &&
        y < lBottom;
      // Small right foot serif
      const inRightSerif =
        x >= lLeft + lBaseW - Math.round(size * 0.05) &&
        x < lLeft + lBaseW &&
        y >= lBottom - lBaseH - serifTop &&
        y < lBottom;

      if (inStem || inTopSerif || inBase || inRightSerif) {
        color = ivory;
      }

      // Amber period dot
      const dx = x - dotCx;
      const dy = y - dotCy;
      if (dx * dx + dy * dy <= dotR * dotR) {
        color = gold;
      }

      const idx = rowStart + 1 + x * 4;
      raw[idx] = color[0];
      raw[idx + 1] = color[1];
      raw[idx + 2] = color[2];
      raw[idx + 3] = color[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve(process.cwd(), "public", "icons");
fs.mkdirSync(outDir, { recursive: true });

for (const [filename, size] of [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["apple-touch-icon.png", 180],
]) {
  fs.writeFileSync(path.join(outDir, filename), createIconPng(size));
}

console.log("Generated PWA icons in public/icons/");
