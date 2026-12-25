import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '..', 'public', 'samples');

const SAMPLE_RATE = 22050;
const C4_HZ = 261.6255653005986; // MIDI 60, C4 = 4800¢ bei A4 = 440 Hz
const TARGET_PEAK = Math.pow(10, -1.5 / 20); // -1.5 dBFS

function normalize(samples, targetPeak = TARGET_PEAK) {
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) {
      maxAbs = a;
    }
  }
  if (maxAbs < 1e-8) {
    return samples;
  }
  const scale = targetPeak / maxAbs;
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] *= scale;
  }
  return samples;
}

function applyFades(samples, fadeInSec = 0.004, fadeOutSec = 0.025) {
  const n = samples.length;
  const inCount = Math.min(n, Math.round(fadeInSec * SAMPLE_RATE));
  const outCount = Math.min(n, Math.round(fadeOutSec * SAMPLE_RATE));
  for (let i = 0; i < inCount; i += 1) {
    samples[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / inCount);
  }
  for (let i = 0; i < outCount; i += 1) {
    samples[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / outCount);
  }
  return samples;
}

function writeWavMono16(filePath, samples, sampleRate = SAMPLE_RATE) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  buf.writeUInt16LE(2, 32); // Block align
  buf.writeUInt16LE(16, 34); // Bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }

  writeFileSync(filePath, buf);
}

// Deterministischer PRNG für reproduzierbare Open-Source-Samples
function makePrng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function generatePianoC4() {
  const durationSec = 2.2;
  const n = Math.round(durationSec * SAMPLE_RATE);
  const out = new Float32Array(n);
  const rng = makePrng(4201);
  const inharmonicity = 0.00038;

  for (let i = 0; i < n; i += 1) {
    const t = i / SAMPLE_RATE;
    let sample = 0;

    // 16 leicht inharmonische Saiten-Modi mit frequenzabhängigem Ausklingen
    for (let k = 1; k <= 16; k += 1) {
      const f = C4_HZ * k * Math.sqrt(1 + inharmonicity * k * k);
      if (f >= SAMPLE_RATE * 0.48) {
        break;
      }
      const amp = (1 / Math.pow(k, 1.15)) * (k <= 3 ? 1.0 : (0.92 - k * 0.02));
      const decayRate = 1.15 + k * 0.55;
      const env = (1 - Math.exp(-t / 0.003)) * (0.62 * Math.exp(-t * decayRate) + 0.38 * Math.exp(-t * (decayRate * 0.42)));
      // Leichte Schwebung durch zweites minimal verstimmtes Saiten-Unisono
      const detune = k <= 8 ? 0.25 : 0;
      sample += amp * env * (
        0.55 * Math.sin(2 * Math.PI * f * t)
        + 0.45 * Math.sin(2 * Math.PI * (f + detune) * t + 0.4)
      );
    }

    // Kurzer Filzhammer-Anschlag (weiches Rausch-Transient)
    if (t < 0.028) {
      const hEnv = Math.exp(-t / 0.0055);
      const noise = (rng() * 2 - 1);
      sample += 0.22 * hEnv * noise;
    }

    out[i] = sample;
  }

  return normalize(applyFades(out, 0.002, 0.08));
}

function generateStringsC4() {
  const durationSec = 2.0;
  const n = Math.round(durationSec * SAMPLE_RATE);
  const out = new Float32Array(n);

  const voices = [
    { ratio: 0.9965, phase: 0.0, weight: 0.34 },
    { ratio: 1.0, phase: 1.1, weight: 0.38 },
    { ratio: 1.0038, phase: 2.4, weight: 0.34 },
  ];

  // Rohsignal mit Streicher-Obertonspektrum + sanftem Vibrato
  const raw = new Float32Array(n + Math.round(0.35 * SAMPLE_RATE));
  for (let i = 0; i < raw.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const vib = 1 + 0.0022 * Math.sin(2 * Math.PI * 5.2 * t);
    let sample = 0;
    for (const v of voices) {
      const baseF = C4_HZ * v.ratio * vib;
      for (let k = 1; k <= 12; k += 1) {
        const f = baseF * k;
        if (f >= SAMPLE_RATE * 0.48) {
          break;
        }
        const harmonicRoll = Math.exp(-k * 0.22) / k;
        sample += v.weight * harmonicRoll * Math.sin(2 * Math.PI * f * t + v.phase * k);
      }
    }
    raw[i] = sample;
  }

  // Nahtloser Crossfade-Loop zwischen 0.35 s und 1.75 s
  const loopStart = Math.round(0.35 * SAMPLE_RATE);
  const loopEnd = Math.round(1.75 * SAMPLE_RATE);
  const xfade = Math.round(0.18 * SAMPLE_RATE);
  for (let i = 0; i < n; i += 1) {
    if (i >= loopEnd - xfade && i < loopEnd) {
      const pos = (i - (loopEnd - xfade)) / xfade;
      const a = Math.cos(pos * Math.PI * 0.5);
      const b = Math.sin(pos * Math.PI * 0.5);
      out[i] = raw[i] * a + raw[loopStart - xfade + (i - (loopEnd - xfade))] * b;
    } else {
      out[i] = raw[i];
    }
  }

  return normalize(applyFades(out, 0.025, 0.06));
}

function generateMarimbaC4() {
  const durationSec = 1.3;
  const n = Math.round(durationSec * SAMPLE_RATE);
  const out = new Float32Array(n);
  const rng = makePrng(9901);

  // Typische Palisander-Klangstab-Moden (mit Resonator-Grundton)
  const modes = [
    { ratio: 1.0, amp: 1.0, decay: 2.9 },
    { ratio: 3.98, amp: 0.38, decay: 8.5 },
    { ratio: 9.2, amp: 0.14, decay: 18.0 },
    { ratio: 16.0, amp: 0.06, decay: 28.0 },
  ];

  for (let i = 0; i < n; i += 1) {
    const t = i / SAMPLE_RATE;
    let sample = 0;
    for (const m of modes) {
      const f = C4_HZ * m.ratio;
      if (f >= SAMPLE_RATE * 0.48) {
        continue;
      }
      sample += m.amp * (1 - Math.exp(-t / 0.002)) * Math.exp(-t * m.decay) * Math.sin(2 * Math.PI * f * t);
    }
    if (t < 0.014) {
      sample += 0.18 * Math.exp(-t / 0.003) * (rng() * 2 - 1);
    }
    out[i] = sample;
  }

  return normalize(applyFades(out, 0.0015, 0.04));
}

function generateNylonC4() {
  // Karplus-Strong Physical-Modeling für gezupfte Nylonsaite
  const durationSec = 1.8;
  const n = Math.round(durationSec * SAMPLE_RATE);
  const out = new Float32Array(n);
  const rng = makePrng(2026);
  const period = Math.round(SAMPLE_RATE / C4_HZ);
  const ring = new Float32Array(period);

  // Gefilterte Anregung (weicher Fingeranschlag)
  let prev = 0;
  for (let i = 0; i < period; i += 1) {
    const white = rng() * 2 - 1;
    prev = 0.65 * prev + 0.35 * white;
    ring[i] = prev;
  }

  let idx = 0;
  const damp = 0.9962;
  for (let i = 0; i < n; i += 1) {
    const cur = ring[idx];
    const next = ring[(idx + 1) % period];
    const filtered = damp * 0.5 * (cur + next);
    ring[idx] = filtered;
    out[i] = cur;
    idx = (idx + 1) % period;
  }

  // Leichte Korpus-Resonanz (Tiefpass-Sättigung)
  let lp = 0;
  for (let i = 0; i < n; i += 1) {
    lp = 0.72 * lp + 0.28 * out[i];
    out[i] = 0.65 * out[i] + 0.35 * lp;
  }

  return normalize(applyFades(out, 0.0015, 0.06));
}

mkdirSync(outDir, { recursive: true });

const catalog = [
  ['piano-c4.wav', generatePianoC4()],
  ['strings-c4.wav', generateStringsC4()],
  ['marimba-c4.wav', generateMarimbaC4()],
  ['nylon-c4.wav', generateNylonC4()],
];

for (const [name, data] of catalog) {
  const fullPath = path.join(outDir, name);
  writeWavMono16(fullPath, data, SAMPLE_RATE);
  console.log(`Generated ${name} (${data.length} samples, ${(data.length * 2 + 44)} bytes)`);
}
