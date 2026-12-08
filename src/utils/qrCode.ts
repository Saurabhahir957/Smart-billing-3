// Pure TypeScript ISO/IEC 18004 QR Code Generator (Byte Mode, ECC Level M, Versions 1-10)
// Zero native dependencies - 100% compatible with Expo & React Native Android builds.

const EXP_TABLE = new Array<number>(256);
const LOG_TABLE = new Array<number>(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP_TABLE[i] = x;
    LOG_TABLE[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  EXP_TABLE[255] = EXP_TABLE[0];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP_TABLE[(LOG_TABLE[a] + LOG_TABLE[b]) % 255];
}

function getRsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const factor = EXP_TABLE[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeRsEcc(data: number[], eccCount: number): number[] {
  const gen = getRsGenerator(eccCount);
  const res = new Array<number>(data.length + eccCount).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];

  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

interface VersionSpec {
  version: number;
  totalDataBytes: number;
  eccPerBlock: number;
  blocks: [number, number][]; // [count, dataBytesPerBlock]
  alignments: number[];
}

// Level M specifications for Versions 1 to 10
const VERSION_SPECS: VersionSpec[] = [
  { version: 1, totalDataBytes: 16, eccPerBlock: 10, blocks: [[1, 16]], alignments: [] },
  { version: 2, totalDataBytes: 28, eccPerBlock: 16, blocks: [[1, 28]], alignments: [6, 18] },
  { version: 3, totalDataBytes: 44, eccPerBlock: 26, blocks: [[1, 44]], alignments: [6, 22] },
  { version: 4, totalDataBytes: 64, eccPerBlock: 18, blocks: [[2, 32]], alignments: [6, 26] },
  { version: 5, totalDataBytes: 86, eccPerBlock: 24, blocks: [[2, 43]], alignments: [6, 30] },
  { version: 6, totalDataBytes: 108, eccPerBlock: 16, blocks: [[4, 27]], alignments: [6, 34] },
  { version: 7, totalDataBytes: 124, eccPerBlock: 18, blocks: [[4, 31]], alignments: [6, 22, 38] },
  { version: 8, totalDataBytes: 154, eccPerBlock: 22, blocks: [[2, 38], [2, 39]], alignments: [6, 24, 42] },
  { version: 9, totalDataBytes: 182, eccPerBlock: 22, blocks: [[3, 36], [2, 37]], alignments: [6, 26, 46] },
  { version: 10, totalDataBytes: 216, eccPerBlock: 26, blocks: [[4, 43], [1, 44]], alignments: [6, 28, 50] },
];

function utf8Bytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      bytes.push(c);
    } else if (c < 0x800) {
      bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else {
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return bytes;
}

function encodeData(payload: number[], spec: VersionSpec): number[] {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode indicator: 0100 (Byte mode)
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1-9, 16 bits for version 10+)
  pushBits(payload.length, spec.version >= 10 ? 16 : 8);
  for (const b of payload) {
    pushBits(b, 8);
  }

  const maxBits = spec.totalDataBytes * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);

  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    codewords.push(byte);
  }

  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < spec.totalDataBytes) {
    codewords.push(pads[padIdx % 2]);
    padIdx++;
  }

  // Split into blocks & compute RS ECC
  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let offset = 0;
  for (const [count, size] of spec.blocks) {
    for (let i = 0; i < count; i++) {
      const block = codewords.slice(offset, offset + size);
      offset += size;
      dataBlocks.push(block);
      eccBlocks.push(computeRsEcc(block, spec.eccPerBlock));
    }
  }

  const finalBytes: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const b of dataBlocks) {
      if (i < b.length) finalBytes.push(b[i]);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const e of eccBlocks) {
      if (i < e.length) finalBytes.push(e[i]);
    }
  }
  return finalBytes;
}

function getBchFormatInfo(maskPattern: number): number {
  // ECC Level M = 00
  const data = (0b00 << 3) | maskPattern;
  let d = data << 10;
  const poly = 0b10100110111;
  while (d >= 1 << 10) {
    const shift = Math.floor(Math.log2(d)) - 10;
    d ^= poly << shift;
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

function getBchVersionInfo(version: number): number {
  let d = version << 12;
  const poly = 0b1111100100101;
  while (d >= 1 << 12) {
    const shift = Math.floor(Math.log2(d)) - 12;
    d ^= poly << shift;
  }
  return (version << 12) | d;
}

export function generateQrMatrix(text: string): boolean[][] {
  const payload = utf8Bytes(text);
  const spec = VERSION_SPECS.find((s) => {
    const headerBits = 4 + (s.version >= 10 ? 16 : 8);
    return headerBits + payload.length * 8 <= s.totalDataBytes * 8;
  });
  if (!spec) {
    throw new Error('QR payload too long for supported versions (1-10).');
  }

  const size = spec.version * 4 + 17;
  const grid: (boolean | null)[][] = Array.from({ length: size }, () =>
    new Array<boolean | null>(size).fill(null)
  );
  const isFunc: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false)
  );

  const setFunc = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = val;
      isFunc[r][c] = true;
    }
  };

  const drawFinder = (row: number, col: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = row + r;
        const cc = col + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFunc(rr, cc, inOuter && (onBorder || inCenter));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  for (const r of spec.alignments) {
    for (const c of spec.alignments) {
      if (isFunc[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const val = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(r + dr, c + dc, val);
        }
      }
    }
  }

  // Dark module & reserve format info
  setFunc(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
    if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
  }

  // Version info for v7+
  if (spec.version >= 7) {
    const vInfo = getBchVersionInfo(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vInfo >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data bits (mask pattern 0: (r + c) % 2 === 0)
  const codewords = encodeData(payload, spec);
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = upward ? size - 1 - i : i;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (isFunc[r][c]) continue;
        let bit = false;
        if (bitIdx < totalBits) {
          bit = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        if ((r + c) % 2 === 0) bit = !bit;
        grid[r][c] = bit;
      }
    }
    upward = !upward;
  }

  // Write format info for mask 0
  const fmt = getBchFormatInfo(0);
  for (let i = 0; i < 15; i++) {
    const bit = ((fmt >> i) & 1) === 1;
    if (i < 6) grid[i][8] = bit;
    else if (i < 8) grid[i + 1][8] = bit;
    else grid[size - 15 + i][8] = bit;

    if (i < 8) grid[8][size - 1 - i] = bit;
    else if (i < 9) grid[8][15 - i] = bit;
    else grid[8][14 - i] = bit;
  }

  return grid.map((row) => row.map((cell) => Boolean(cell)));
}
