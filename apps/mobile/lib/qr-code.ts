/**
 * Zero-dependency ISO/IEC 18004 QR Code matrix generator (Byte mode, ECC Level M,
 * versions 1–14, up to 358 UTF-8 bytes) for rendering scannable QR codes via
 * `react-native-svg` without adding native or npm dependencies.
 *
 * Covers every Weixin iLink & WeCom install QR URL with generous margin.
 * Pure TypeScript — Hermes & Node compatible.
 */

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(ecLen: number): Uint8Array {
  let poly: Uint8Array = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j]! ^= poly[j]!;
      next[j + 1]! ^= gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j]! ^= gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

interface VersionSpec {
  version: number;
  /** Total data codewords at ECC Level M. */
  dataCodewords: number;
  /** EC codewords per block. */
  ecPerBlock: number;
  /** [group1Blocks, group1DataLen, group2Blocks, group2DataLen] */
  blocks: readonly [number, number, number, number];
  /** Alignment pattern center coordinates (empty for V1). */
  alignment: readonly number[];
}

// ISO/IEC 18004 Table 9 — ECC Level M, Versions 1..14
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, dataCodewords: 16, ecPerBlock: 10, blocks: [1, 16, 0, 0], alignment: [] },
  { version: 2, dataCodewords: 28, ecPerBlock: 16, blocks: [1, 28, 0, 0], alignment: [6, 18] },
  { version: 3, dataCodewords: 44, ecPerBlock: 26, blocks: [1, 44, 0, 0], alignment: [6, 22] },
  { version: 4, dataCodewords: 64, ecPerBlock: 18, blocks: [2, 32, 0, 0], alignment: [6, 26] },
  { version: 5, dataCodewords: 86, ecPerBlock: 24, blocks: [2, 43, 0, 0], alignment: [6, 30] },
  { version: 6, dataCodewords: 108, ecPerBlock: 16, blocks: [4, 27, 0, 0], alignment: [6, 34] },
  { version: 7, dataCodewords: 124, ecPerBlock: 18, blocks: [4, 31, 0, 0], alignment: [6, 22, 38] },
  { version: 8, dataCodewords: 154, ecPerBlock: 22, blocks: [2, 38, 2, 39], alignment: [6, 24, 42] },
  { version: 9, dataCodewords: 182, ecPerBlock: 22, blocks: [3, 36, 2, 37], alignment: [6, 26, 46] },
  { version: 10, dataCodewords: 216, ecPerBlock: 26, blocks: [4, 43, 1, 44], alignment: [6, 28, 50] },
  { version: 11, dataCodewords: 254, ecPerBlock: 30, blocks: [1, 50, 4, 51], alignment: [6, 30, 54] },
  { version: 12, dataCodewords: 290, ecPerBlock: 22, blocks: [6, 36, 2, 37], alignment: [6, 32, 58] },
  { version: 13, dataCodewords: 334, ecPerBlock: 22, blocks: [8, 37, 1, 38], alignment: [6, 34, 62] },
  { version: 14, dataCodewords: 365, ecPerBlock: 24, blocks: [4, 40, 5, 41], alignment: [6, 26, 46, 66] },
];

// ISO/IEC 18004 Annex D — 18-bit version info for versions 7..14
const VERSION_INFO: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
  11: 0x0bbf6,
  12: 0x0c762,
  13: 0x0d847,
  14: 0x0e60d,
};

// Format info bits for ECC Level M (00) + mask 0..7, pre-masked with 0x5412
const FORMAT_INFO_M: readonly number[] = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

function utf8Bytes(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const low = input.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i++;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

function selectSpec(byteLen: number): VersionSpec | null {
  for (const spec of VERSION_SPECS) {
    const countBits = spec.version < 10 ? 8 : 16;
    const totalBits = 4 + countBits + byteLen * 8;
    if (totalBits <= spec.dataCodewords * 8) {
      return spec;
    }
  }
  return null;
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version < 10 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i]!, 8);
  }

  const maxBits = spec.dataCodewords * 8;
  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let b = 0;
    for (let k = 0; k < 8; k++) {
      b = (b << 1) | bits[i * 8 + k]!;
    }
    data[i] = b;
  }
  // Pad bytes alternating 0xEC, 0x11
  for (let i = byteCount; i < spec.dataCodewords; i++) {
    data[i] = (i - byteCount) % 2 === 0 ? 0xec : 0x11;
  }

  // Split into RS blocks & interleave
  const [g1Count, g1Len, g2Count, g2Len] = spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < g1Count; i++) {
    const slice = data.subarray(offset, offset + g1Len);
    dataBlocks.push(slice);
    ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
    offset += g1Len;
  }
  for (let i = 0; i < g2Count; i++) {
    const slice = data.subarray(offset, offset + g2Len);
    dataBlocks.push(slice);
    ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
    offset += g2Len;
  }

  const totalBlocks = g1Count + g2Count;
  const maxDataLen = Math.max(g1Len, g2Len);
  const out = new Uint8Array(spec.dataCodewords + totalBlocks * spec.ecPerBlock);
  let pos = 0;
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      const blk = dataBlocks[b]!;
      if (i < blk.length) out[pos++] = blk[i]!;
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      out[pos++] = ecBlocks[b]![i]!;
    }
  }
  return out;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function computePenalty(modules: Uint8Array, size: number): number {
  let penalty = 0;

  // Rule 1: runs of 5+ same-color modules in rows/cols
  for (let r = 0; r < size; r++) {
    let runVal = modules[r * size]!;
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const v = modules[r * size + c]!;
      if (v === runVal) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runVal = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runVal = modules[c]!;
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const v = modules[r * size + c]!;
      if (v === runVal) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runVal = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c]!;
      if (
        v === modules[r * size + c + 1]! &&
        v === modules[(r + 1) * size + c]! &&
        v === modules[(r + 1) * size + c + 1]!
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 4: balance of dark modules
  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i]!;
  const pct = (dark * 100) / modules.length;
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return penalty;
}

export interface QrMatrix {
  version: number;
  size: number;
  /** Row-major flat grid (`1` = dark module, `0` = light module). */
  modules: Uint8Array;
}

/**
 * Generate a QR code matrix for `value`, or `null` if `value` is empty or
 * exceeds the supported capacity (358 UTF-8 bytes at ECC Level M).
 */
export function generateQrMatrix(value: string): QrMatrix | null {
  if (!value) return null;
  const bytes = utf8Bytes(value);
  const spec = selectSpec(bytes.length);
  if (!spec) return null;

  const size = spec.version * 4 + 17;
  const base = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    base[r * size + c] = dark ? 1 : 0;
    isFunc[r * size + c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inOuter &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setFunc(6, i, dark);
    setFunc(i, 6, dark);
  }

  // Alignment patterns
  const centers = spec.alignment;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const cr = centers[i]!;
      const cc = centers[j]!;
      // Skip corners overlapping the three finder patterns
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark =
            Math.max(Math.abs(dr), Math.abs(dc)) === 2 || (dr === 0 && dc === 0);
          setFunc(cr + dr, cc + dc, dark);
        }
      }
    }
  }

  // Reserve format info areas + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
  }
  for (let i = 0; i < 7; i++) {
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version info for versions >= 7
  const vInfo = VERSION_INFO[spec.version];
  if (vInfo !== undefined) {
    for (let i = 0; i < 18; i++) {
      const bit = ((vInfo >> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunc(r, c, bit);
      setFunc(c, r, bit);
    }
  }

  // Place interleaved codewords in upward/downward 2-column zig-zag
  const codewords = buildCodewords(bytes, spec);
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r * size + c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >> 3]! >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        base[r * size + c] = bit;
      }
    }
    upward = !upward;
  }

  // Choose lowest-penalty mask among 0..7
  let bestModules = new Uint8Array(size * size);
  let bestPenalty = Number.POSITIVE_INFINITY;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.slice();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r * size + c] && maskBit(mask, r, c)) {
          candidate[r * size + c]! ^= 1;
        }
      }
    }

    // Write format info for ECC M + mask
    const fmt = FORMAT_INFO_M[mask]!;
    for (let i = 0; i < 6; i++) {
      const bit = (fmt >> i) & 1;
      candidate[i * size + 8] = bit;
      candidate[8 * size + (size - 1 - i)] = bit;
    }
    candidate[7 * size + 8] = (fmt >> 6) & 1;
    candidate[8 * size + (size - 7)] = (fmt >> 6) & 1;
    candidate[8 * size + 8] = (fmt >> 7) & 1;
    candidate[8 * size + (size - 8)] = (fmt >> 7) & 1;
    candidate[8 * size + 7] = (fmt >> 8) & 1;
    candidate[(size - 7) * size + 8] = (fmt >> 8) & 1;
    for (let i = 9; i < 15; i++) {
      const bit = (fmt >> i) & 1;
      candidate[8 * size + (14 - i)] = bit;
      candidate[(size - 15 + i) * size + 8] = bit;
    }

    const penalty = computePenalty(candidate, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestModules = candidate;
    }
  }

  return { version: spec.version, size, modules: bestModules };
}

/**
 * Convert a QR matrix into a single compact SVG `<Path d="...">` string in
 * module coordinates (including a 4-module quiet zone offset).
 */
export function qrMatrixToSvgPath(matrix: QrMatrix, quietZone = 4): string {
  const { size, modules } = matrix;
  const parts: string[] = [];
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r * size + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < size && modules[r * size + c]) c++;
      const runLen = c - start;
      parts.push(`M${start + quietZone} ${r + quietZone}h${runLen}v1h-${runLen}z`);
    }
  }
  return parts.join("");
}
