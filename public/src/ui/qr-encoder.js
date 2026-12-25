// Zero-Dependency ISO/IEC 18004 QR-Code-Encoder (Byte-Mode, ECC Level L, Versionen 1–20)

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

export function gfMul(a, b) {
  if (a === 0 || b === 0) {
    return 0;
  }
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function polyMul(p, q) {
  const result = new Uint8Array(p.length + q.length - 1);
  for (let i = 0; i < p.length; i += 1) {
    for (let j = 0; j < q.length; j += 1) {
      result[i + j] ^= gfMul(p[i], q[j]);
    }
  }
  return result;
}

function rsGeneratorPoly(ecLength) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecLength; i += 1) {
    poly = polyMul(poly, new Uint8Array([1, GF_EXP[i]]));
  }
  return poly;
}

export function rsComputeEcc(dataBytes, ecLength) {
  const gen = rsGeneratorPoly(ecLength);
  const ecc = new Uint8Array(ecLength);
  for (let i = 0; i < dataBytes.length; i += 1) {
    const factor = dataBytes[i] ^ ecc[0];
    ecc.copyWithin(0, 1);
    ecc[ecLength - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLength; j += 1) {
        ecc[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return ecc;
}

// [totalDataBytes, ecPerBlock, g1Blocks, g1DataBytes, g2Blocks, g2DataBytes] — ISO/IEC 18004 Level L
const ECC_L_TABLE = [
  null,
  [19, 7, 1, 19, 0, 0], // v1
  [34, 10, 1, 34, 0, 0], // v2
  [55, 15, 1, 55, 0, 0], // v3
  [80, 20, 1, 80, 0, 0], // v4
  [108, 26, 1, 108, 0, 0], // v5
  [136, 18, 2, 68, 0, 0], // v6
  [156, 20, 2, 78, 0, 0], // v7
  [194, 24, 2, 97, 0, 0], // v8
  [232, 30, 2, 116, 0, 0], // v9
  [274, 18, 2, 68, 2, 69], // v10
  [324, 20, 4, 81, 0, 0], // v11
  [370, 24, 2, 92, 2, 93], // v12
  [428, 26, 4, 107, 0, 0], // v13
  [461, 30, 3, 115, 1, 116], // v14
  [523, 22, 5, 87, 1, 88], // v15
  [589, 24, 5, 98, 1, 99], // v16
  [647, 28, 1, 107, 5, 108], // v17
  [721, 30, 5, 120, 1, 121], // v18
  [795, 28, 3, 113, 4, 114], // v19
  [861, 28, 3, 107, 5, 108], // v20
];

const ALIGNMENT_CENTERS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
];

function selectVersion(byteLength) {
  for (let version = 1; version <= 20; version += 1) {
    const countBits = version <= 9 ? 8 : 16;
    const totalBits = ECC_L_TABLE[version][0] * 8;
    const requiredBits = 4 + countBits + byteLength * 8;
    if (requiredBits <= totalBits) {
      return version;
    }
  }
  throw new RangeError(`Text zu lang für QR-Code (max. 858 Bytes, erhalten: ${byteLength} Bytes).`);
}

function buildDataCodewords(bytes, version) {
  const [totalDataBytes] = ECC_L_TABLE[version];
  const bits = [];

  const pushBits = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const byte of bytes) {
    pushBits(byte, 8);
  }

  // Terminator
  const maxBits = totalDataBytes * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);

  // Auf Bytegrenze auffüllen
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = new Uint8Array(totalDataBytes);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) {
      b = (b << 1) | bits[i + j];
    }
    codewords[idx] = b;
    idx += 1;
  }

  const padBytes = [0xec, 0x11];
  let p = 0;
  while (idx < totalDataBytes) {
    codewords[idx] = padBytes[p % 2];
    idx += 1;
    p += 1;
  }

  return codewords;
}

function interleaveWithEcc(dataCodewords, version) {
  const [, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = ECC_L_TABLE[version];
  const dataBlocks = [];
  const eccBlocks = [];
  let offset = 0;

  for (let i = 0; i < g1Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(block);
    eccBlocks.push(rsComputeEcc(block, ecPerBlock));
  }
  for (let i = 0; i < g2Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(block);
    eccBlocks.push(rsComputeEcc(block, ecPerBlock));
  }

  const out = [];
  const maxDataLen = Math.max(g1Data, g2Data);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        out.push(block[i]);
      }
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (const ecc of eccBlocks) {
      out.push(ecc[i]);
    }
  }
  return out;
}

function createEmptyMatrix(size) {
  return {
    size,
    modules: Array.from({ length: size }, () => new Array(size).fill(false)),
    reserved: Array.from({ length: size }, () => new Array(size).fill(false)),
  };
}

function setModule(grid, r, c, value, isFunction = true) {
  if (r < 0 || c < 0 || r >= grid.size || c >= grid.size) {
    return;
  }
  grid.modules[r][c] = Boolean(value);
  if (isFunction) {
    grid.reserved[r][c] = true;
  }
}

function drawFinderPattern(grid, top, left) {
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || c < 0 || r >= grid.size || c >= grid.size) {
        continue;
      }
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setModule(grid, r, c, inOuter && (isBorder || isCenter), true);
    }
  }
}

function drawAlignmentPattern(grid, centerR, centerC) {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setModule(grid, centerR + dr, centerC + dc, dist !== 1, true);
    }
  }
}

function computeFormatBits(eccLevelBits, maskPattern) {
  const data = (eccLevelBits << 3) | maskPattern;
  let rem = data << 10;
  const poly = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  const poly = 0x1f25;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function drawFormatInfo(grid, maskPattern) {
  // ECC Level L = 01
  const bits = computeFormatBits(0b01, maskPattern);
  const getBit = (idx) => ((bits >>> idx) & 1) === 1;
  const s = grid.size;

  for (let i = 0; i <= 5; i += 1) {
    setModule(grid, 8, i, getBit(14 - i), true);
  }
  setModule(grid, 8, 7, getBit(8), true);
  setModule(grid, 8, 8, getBit(7), true);
  setModule(grid, 7, 8, getBit(6), true);
  for (let i = 0; i <= 5; i += 1) {
    setModule(grid, 5 - i, 8, getBit(5 - i), true);
  }

  for (let i = 0; i <= 6; i += 1) {
    setModule(grid, s - 1 - i, 8, getBit(14 - i), true);
  }
  for (let i = 0; i <= 7; i += 1) {
    setModule(grid, 8, s - 8 + i, getBit(7 - i), true);
  }
}

function drawVersionInfo(grid, version) {
  if (version < 7) {
    return;
  }
  const bits = computeVersionBits(version);
  const s = grid.size;
  for (let i = 0; i < 18; i += 1) {
    const bit = ((bits >>> i) & 1) === 1;
    const a = Math.floor(i / 3);
    const b = i % 3;
    setModule(grid, a, s - 11 + b, bit, true);
    setModule(grid, s - 11 + b, a, bit, true);
  }
}

function reserveFormatAndVersionAreas(grid, version) {
  const s = grid.size;
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      grid.reserved[8][i] = true;
      grid.reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    grid.reserved[8][s - 1 - i] = true;
    grid.reserved[s - 1 - i][8] = true;
  }
  if (version >= 7) {
    drawVersionInfo(grid, version);
  }
}

function placeDataBits(grid, codewords) {
  const bits = [];
  for (const byte of codewords) {
    for (let i = 7; i >= 0; i -= 1) {
      bits.push(((byte >>> i) & 1) === 1);
    }
  }

  let bitIdx = 0;
  let upward = true;
  const s = grid.size;

  for (let col = s - 1; col >= 1; col -= 2) {
    if (col === 6) {
      col -= 1;
    }
    for (let step = 0; step < s; step += 1) {
      const r = upward ? s - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc;
        if (!grid.reserved[r][c]) {
          grid.modules[r][c] = bitIdx < bits.length ? bits[bitIdx] : false;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }
}

function maskCondition(maskPattern, r, c) {
  switch (maskPattern) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(grid, maskPattern) {
  const copy = grid.modules.map((row) => row.slice());
  for (let r = 0; r < grid.size; r += 1) {
    for (let c = 0; c < grid.size; c += 1) {
      if (!grid.reserved[r][c] && maskCondition(maskPattern, r, c)) {
        copy[r][c] = !copy[r][c];
      }
    }
  }
  return copy;
}

function scorePenalty(modules) {
  const s = modules.length;
  let penalty = 0;

  // Regel 1: Aufeinanderfolgende gleiche Module in Zeilen/Spalten
  for (let r = 0; r < s; r += 1) {
    let runLen = 1;
    for (let c = 1; c < s; c += 1) {
      if (modules[r][c] === modules[r][c - 1]) {
        runLen += 1;
      } else {
        if (runLen >= 5) {
          penalty += 3 + (runLen - 5);
        }
        runLen = 1;
      }
    }
    if (runLen >= 5) {
      penalty += 3 + (runLen - 5);
    }
  }

  for (let c = 0; c < s; c += 1) {
    let runLen = 1;
    for (let r = 1; r < s; r += 1) {
      if (modules[r][c] === modules[r - 1][c]) {
        runLen += 1;
      } else {
        if (runLen >= 5) {
          penalty += 3 + (runLen - 5);
        }
        runLen = 1;
      }
    }
    if (runLen >= 5) {
      penalty += 3 + (runLen - 5);
    }
  }

  // Regel 2: 2x2-Blöcke
  for (let r = 0; r < s - 1; r += 1) {
    for (let c = 0; c < s - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Regel 4: Dunkel-Anteil nah an 50 %
  let dark = 0;
  for (let r = 0; r < s; r += 1) {
    for (let c = 0; c < s; c += 1) {
      if (modules[r][c]) {
        dark += 1;
      }
    }
  }
  const pct = (dark * 100) / (s * s);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return penalty;
}

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text ?? ''));
  const version = selectVersion(bytes.length);
  const size = 17 + 4 * version;

  const grid = createEmptyMatrix(size);
  drawFinderPattern(grid, 0, 0);
  drawFinderPattern(grid, 0, size - 7);
  drawFinderPattern(grid, size - 7, 0);

  const centers = ALIGNMENT_CENTERS[version];
  for (const r of centers) {
    for (const c of centers) {
      const nearTL = r <= 8 && c <= 8;
      const nearTR = r <= 8 && c >= size - 9;
      const nearBL = r >= size - 9 && c <= 8;
      if (!nearTL && !nearTR && !nearBL) {
        drawAlignmentPattern(grid, r, c);
      }
    }
  }

  // Timing-Patterns
  for (let i = 8; i < size - 8; i += 1) {
    const bit = i % 2 === 0;
    setModule(grid, 6, i, bit, true);
    setModule(grid, i, 6, bit, true);
  }

  // Dark Module
  setModule(grid, 4 * version + 9, 8, true, true);
  reserveFormatAndVersionAreas(grid, version);

  const dataCodewords = buildDataCodewords(bytes, version);
  const interleaved = interleaveWithEcc(dataCodewords, version);
  placeDataBits(grid, interleaved);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules = null;

  for (let mask = 0; mask < 8; mask += 1) {
    const trial = applyMask(grid, mask);
    const trialGrid = { size, modules: trial, reserved: grid.reserved };
    drawFormatInfo(trialGrid, mask);
    if (version >= 7) {
      drawVersionInfo(trialGrid, version);
    }
    const p = scorePenalty(trial);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = mask;
      bestModules = trial;
    }
  }

  return {
    version,
    size,
    mask: bestMask,
    modules: bestModules,
  };
}

export function renderQrSvg(text, {
  quietZone = 4,
  darkColor = '#0c1017',
  lightColor = '#ffffff',
} = {}) {
  const { size, modules } = encodeQrMatrix(text);
  const total = size + quietZone * 2;
  const parts = [];

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR-Code zum Teilen der HelixEar-Konfiguration">`,
    `<rect width="${total}" height="${total}" fill="${lightColor}" />`,
    `<path d="${parts.join('')}" fill="${darkColor}" />`,
    '</svg>',
  ].join('');
}
