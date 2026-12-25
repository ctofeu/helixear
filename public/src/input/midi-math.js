export const MIDI_BEND_CENTER = 8192;
export const MIDI_BEND_MAX = 16383;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function midiNoteToAbsCents(midiNote, pitchBend14 = MIDI_BEND_CENTER, { bendRangeSemitones = 2 } = {}) {
  const note = clamp(Math.round(Number(midiNote) || 0), 0, 127);
  const rangeCents = Math.max(1, Number(bendRangeSemitones) || 2) * 100;
  const bend = clamp(Number.isFinite(pitchBend14) ? pitchBend14 : MIDI_BEND_CENTER, 0, MIDI_BEND_MAX);
  const bendCents = ((bend - MIDI_BEND_CENTER) / MIDI_BEND_CENTER) * rangeCents;
  // MIDI 60 = C4 = 4800¢, MIDI 69 = A4 = 5700¢
  return (note - 12) * 100 + bendCents;
}

export function absCentsToMidiWithBend(absCents, { bendRangeSemitones = 2 } = {}) {
  const safeRange = Math.max(1, Number(bendRangeSemitones) || 2);
  const rangeCents = safeRange * 100;
  const rawMidi = Math.round((Number(absCents) || 0) / 100) + 12;
  const midiNote = clamp(rawMidi, 0, 127);
  const baseCents = (midiNote - 12) * 100;
  const deltaCents = (Number(absCents) || 0) - baseCents;
  const norm = clamp(deltaCents / rangeCents, -1, 1);
  const bend14 = clamp(Math.round(MIDI_BEND_CENTER + norm * MIDI_BEND_CENTER), 0, MIDI_BEND_MAX);
  const lsb = bend14 & 0x7f;
  const msb = (bend14 >> 7) & 0x7f;

  return {
    midiNote,
    deltaCents,
    bend14,
    lsb,
    msb,
  };
}

export function parseMidiMessage(data) {
  if (!data || data.length < 1) {
    return null;
  }
  const status = data[0];
  const type = status & 0xf0;
  const channel = status & 0x0f;
  const data1 = data.length > 1 ? data[1] : 0;
  const data2 = data.length > 2 ? data[2] : 0;

  if (type === 0x90) {
    if (data2 === 0) {
      return { type: 'noteoff', channel, note: data1, velocity: 0 };
    }
    return { type: 'noteon', channel, note: data1, velocity: data2 };
  }

  if (type === 0x80) {
    return { type: 'noteoff', channel, note: data1, velocity: data2 };
  }

  if (type === 0xe0) {
    const bend14 = ((data2 & 0x7f) << 7) | (data1 & 0x7f);
    return { type: 'pitchbend', channel, bend14 };
  }

  if (type === 0xb0) {
    if (data1 === 123 || data1 === 120) {
      return { type: 'allnotesoff', channel, controller: data1 };
    }
    if (data1 === 1 || data1 === 74) {
      return { type: 'cc', channel, controller: data1, value: data2, radialNorm: clamp(data2 / 127, 0, 1) };
    }
    return { type: 'cc', channel, controller: data1, value: data2, radialNorm: null };
  }

  return null;
}
