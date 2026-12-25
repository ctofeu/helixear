import { CENTS_PER_OCTAVE, createCustomDivision } from './tuning.js';

export const SCALA_EXAMPLES = Object.freeze({
  'werckmeister-3': {
    name: 'Werckmeister III (1691)',
    scl: [
      '! werckmeister_3.scl',
      '!',
      'Werckmeister III (1691)',
      ' 12',
      '!',
      ' 90.225',
      ' 192.18',
      ' 294.135',
      ' 390.225',
      ' 498.045',
      ' 588.27',
      ' 696.09',
      ' 792.18',
      ' 888.27',
      ' 996.09',
      ' 1092.18',
      ' 2/1',
    ].join('\n'),
  },
  'pythagorean-12': {
    name: 'Pythagoreische Stimmung (12)',
    scl: [
      '! pythagorean_12.scl',
      '!',
      'Pythagoreische Stimmung (12)',
      ' 12',
      '!',
      ' 256/243',
      ' 9/8',
      ' 32/27',
      ' 81/64',
      ' 4/3',
      ' 729/512',
      ' 3/2',
      ' 128/81',
      ' 27/16',
      ' 16/9',
      ' 243/128',
      ' 2/1',
    ].join('\n'),
  },
  'slendro-5': {
    name: 'Slendro (Gamelan 5)',
    scl: [
      '! slendro_5.scl',
      '!',
      'Slendro (Gamelan 5)',
      ' 5',
      '!',
      ' 240.0',
      ' 480.0',
      ' 720.0',
      ' 960.0',
      ' 2/1',
    ].join('\n'),
  },
});

function slugifyId(name) {
  const base = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base ? `scl-${base}` : 'scl-custom';
}

function parsePitchToken(line) {
  const token = line.trim().split(/\s+/)[0];
  if (!token) {
    throw new Error('Leere Tonhöhenzeile in .scl-Datei.');
  }
  if (token.includes('.')) {
    const cents = Number(token);
    if (!Number.isFinite(cents)) {
      throw new Error(`Ungültiger Cent-Wert in .scl: "${token}"`);
    }
    return { cents, label: `${Math.round(cents)}¢` };
  }
  if (token.includes('/')) {
    const [rawNum, rawDen, ...rest] = token.split('/');
    if (rest.length > 0) {
      throw new Error(`Ungültiges Verhältnis in .scl: "${token}"`);
    }
    const num = Number(rawNum);
    const den = Number(rawDen);
    if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) {
      throw new Error(`Ungültiges Verhältnis in .scl: "${token}"`);
    }
    const cents = CENTS_PER_OCTAVE * Math.log2(num / den);
    return { cents, label: `${rawNum}/${rawDen}` };
  }
  const intRatio = Number(token);
  if (!Number.isFinite(intRatio) || intRatio <= 0) {
    throw new Error(`Ungültiges Verhältnis in .scl: "${token}"`);
  }
  const cents = CENTS_PER_OCTAVE * Math.log2(intRatio);
  return { cents, label: `${token}/1` };
}

export function parseScalaScl(text, { fallbackName = 'Scala-Skala' } = {}) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new Error('Scala (.scl)-Inhalt ist leer.');
  }

  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const contentLines = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('!')) {
      continue;
    }
    contentLines.push(trimmed);
  }

  // Erste nicht-kommentierte Zeile ist die Beschreibung (darf leer sein), zweite ist die Anzahl N
  while (contentLines.length > 0 && contentLines[0] === '' && contentLines.length > 1 && contentLines[1] === '') {
    contentLines.shift();
  }
  if (contentLines.length < 2) {
    throw new Error('Ungültige .scl-Datei: Beschreibung oder Tonanzahl fehlt.');
  }

  const description = contentLines[0] || fallbackName;
  const countLineIdx = contentLines.findIndex((line, idx) => idx >= 1 && line !== '');
  if (countLineIdx < 0) {
    throw new Error('Ungültige .scl-Datei: Tonanzahl fehlt.');
  }
  const noteCount = Number(contentLines[countLineIdx].split(/\s+/)[0]);
  if (!Number.isInteger(noteCount) || noteCount < 1 || noteCount > 128) {
    throw new Error(`Ungültige Tonanzahl in .scl: "${contentLines[countLineIdx]}"`);
  }

  const pitchLines = contentLines.slice(countLineIdx + 1).filter((line) => line !== '');
  if (pitchLines.length < noteCount) {
    throw new Error(`Zu wenige Tonhöhenzeilen in .scl (erwartet ${noteCount}, gefunden ${pitchLines.length}).`);
  }

  const parsedPitches = [];
  for (let i = 0; i < noteCount; i += 1) {
    parsedPitches.push(parsePitchToken(pitchLines[i]));
  }

  const periodCents = parsedPitches[parsedPitches.length - 1].cents;
  const entries = [{ cent: 0, label: '1/1' }];

  for (let i = 0; i < parsedPitches.length; i += 1) {
    const item = parsedPitches[i];
    const isFinalOctave = i === parsedPitches.length - 1 && Math.abs(item.cents - CENTS_PER_OCTAVE) < 0.05;
    if (isFinalOctave) {
      continue;
    }
    const folded = ((item.cents % CENTS_PER_OCTAVE) + CENTS_PER_OCTAVE) % CENTS_PER_OCTAVE;
    const normalized = Math.abs(folded - CENTS_PER_OCTAVE) < 0.01 ? 0 : folded;
    if (entries.some((existing) => Math.abs(existing.cent - normalized) < 0.01)) {
      continue;
    }
    entries.push({ cent: normalized, label: item.label });
  }

  entries.sort((a, b) => a.cent - b.cent);
  const name = description.trim() || fallbackName;
  const division = createCustomDivision({
    id: slugifyId(name),
    name,
    cents: entries.map((e) => e.cent),
    labels: entries.map((e) => e.label),
  });

  return {
    id: division.id,
    name: division.name,
    cents: [...division.cents],
    labels: [...division.labels],
    periodCents,
    noteCount,
  };
}

export function parseScalaKbm(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new Error('Scala (.kbm)-Inhalt ist leer.');
  }

  const values = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('!'));

  if (values.length < 7) {
    throw new Error('Ungültige .kbm-Datei: Mindestens 7 Kopfzeilen erforderlich.');
  }

  const mapSize = Number(values[0]);
  const firstNote = Number(values[1]);
  const lastNote = Number(values[2]);
  const middleNote = Number(values[3]);
  const referenceNote = Number(values[4]);
  const referenceHz = Number(values[5]);
  const formalOctave = Number(values[6]);

  if (!Number.isInteger(referenceNote) || !Number.isFinite(referenceHz) || referenceHz <= 0) {
    throw new Error('Ungültige Referenzton- oder Frequenzangabe in .kbm-Datei.');
  }

  const mapping = [];
  for (let i = 7; i < values.length; i += 1) {
    const token = values[i].split(/\s+/)[0].toLowerCase();
    mapping.push(token === 'x' ? null : Number(token));
  }

  const derivedA4Hz = referenceHz * Math.pow(2, (69 - referenceNote) / 12);

  return {
    mapSize,
    firstNote,
    lastNote,
    middleNote,
    referenceNote,
    referenceHz,
    formalOctave,
    mapping,
    derivedA4Hz,
  };
}
