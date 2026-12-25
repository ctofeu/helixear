import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_DIVISIONS } from '../public/src/core/tuning.js';
import {
  MIDI_BEND_CENTER,
  absCentsToMidiWithBend,
  midiNoteToAbsCents,
  parseMidiMessage,
} from '../public/src/input/midi-math.js';
import { MidiController } from '../public/src/input/midi-controller.js';

const EPS = 0.1;

test('midiNoteToAbsCents und absCentsToMidiWithBend sind mikrotonal rundtrip-konsistent', () => {
  // 12-TET exakt: C4 = MIDI 60 = 4800¢, A4 = MIDI 69 = 5700¢
  assert.equal(midiNoteToAbsCents(60), 4800);
  assert.equal(midiNoteToAbsCents(69), 5700);
  const c4 = absCentsToMidiWithBend(4800, { bendRangeSemitones: 2 });
  assert.equal(c4.midiNote, 60);
  assert.equal(c4.bend14, MIDI_BEND_CENTER);

  // Mikrotonal (z. B. 17-TET und 19-TET) mit 14-Bit Pitch-Bend
  for (const cents of [4800, 4870.59, 4926.32, 5131.58, 5673.68]) {
    const out = absCentsToMidiWithBend(cents, { bendRangeSemitones: 2 });
    const back = midiNoteToAbsCents(out.midiNote, out.bend14, { bendRangeSemitones: 2 });
    assert.ok(Math.abs(back - cents) < EPS, `Erwartet ~${cents}, erhalten ${back}`);
  }
});

test('parseMidiMessage dekodiert NoteOn, NoteOff, PitchBend, CC und AllNotesOff', () => {
  assert.deepEqual(parseMidiMessage([0x90, 60, 100]), { type: 'noteon', channel: 0, note: 60, velocity: 100 });
  assert.deepEqual(parseMidiMessage([0x90, 60, 0]), { type: 'noteoff', channel: 0, note: 60, velocity: 0 });
  assert.deepEqual(parseMidiMessage([0x82, 64, 50]), { type: 'noteoff', channel: 2, note: 64, velocity: 50 });
  assert.deepEqual(parseMidiMessage([0xe1, 0x00, 0x40]), { type: 'pitchbend', channel: 1, bend14: 8192 });
  const cc = parseMidiMessage([0xb0, 74, 127]);
  assert.equal(cc.type, 'cc');
  assert.equal(cc.radialNorm, 1);
  assert.equal(parseMidiMessage([0xb0, 123, 0]).type, 'allnotesoff');
});

test('MidiController verarbeitet MIDI In/Out inkl. Pitch-Bend ohne Endlosschleife', async () => {
  const sent = [];
  const fakeInput = { id: 'in-1', name: 'Mock Keyboard', onmidimessage: null };
  const fakeOutput = { id: 'out-1', name: 'Mock Synth', send: (msg) => sent.push(msg) };
  const mockAccess = {
    inputs: new Map([[fakeInput.id, fakeInput]]),
    outputs: new Map([[fakeOutput.id, fakeOutput]]),
    onstatechange: null,
  };

  const events = [];
  const ctrl = new MidiController({
    getDivision: () => PRESET_DIVISIONS['12-tet'],
    onVoiceStart: (ev) => events.push({ kind: 'start', ...ev }),
    onVoiceMove: (ev) => events.push({ kind: 'move', ...ev }),
    onVoiceEnd: (ev) => events.push({ kind: 'end', ...ev }),
    requestMIDIAccess: async () => mockAccess,
    bendRangeSemitones: 2,
  });

  const ports = await ctrl.enable();
  assert.equal(ports.inputs.length, 1);
  assert.equal(ports.outputs.length, 1);

  // MIDI In: NoteOn -> PitchBend -> NoteOff
  fakeInput.onmidimessage({ data: [0x90, 60, 110] });
  assert.equal(events[0].kind, 'start');
  assert.equal(events[0].source, 'midi');
  assert.equal(events[0].outputCents, 4800);

  // PitchBend auf +1 Halbton (mit range=2 -> bend14 = 12288)
  fakeInput.onmidimessage({ data: [0xe0, 12288 & 0x7f, (12288 >> 7) & 0x7f] });
  assert.equal(events[1].kind, 'move');
  assert.ok(Math.abs(events[1].outputCents - 4900) < 0.5);

  fakeInput.onmidimessage({ data: [0x80, 60, 0] });
  assert.equal(events[2].kind, 'end');

  // MIDI Out: sendNoteOn sendet Pitch-Bend VOR NoteOn
  ctrl.setOutputId('out-1');
  ctrl.sendNoteOn('v1', 4850);
  assert.equal(sent.length, 2);
  assert.equal(sent[0][0] & 0xf0, 0xe0);
  assert.equal(sent[1][0] & 0xf0, 0x90);
  ctrl.sendNoteOff('v1');
  assert.equal(sent[2][0] & 0xf0, 0x80);

  ctrl.destroy();
});
