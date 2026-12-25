import { findNearestNode, findNearestOvertoneNode } from '../core/tuning.js';
import {
  MIDI_BEND_CENTER,
  absCentsToMidiWithBend,
  midiNoteToAbsCents,
  parseMidiMessage,
} from './midi-math.js';

export class MidiController {
  constructor({
    getDivision,
    getOvertoneNodes = null,
    onVoiceStart,
    onVoiceMove,
    onVoiceEnd,
    onPortsChange = null,
    requestMIDIAccess = null,
    bendRangeSemitones = 2,
  } = {}) {
    this.getDivision = getDivision;
    this.getOvertoneNodes = getOvertoneNodes;
    this.onVoiceStart = onVoiceStart;
    this.onVoiceMove = onVoiceMove;
    this.onVoiceEnd = onVoiceEnd;
    this.onPortsChange = onPortsChange;
    this._requestMIDIAccess = requestMIDIAccess;

    this.midiAccess = null;
    this.inputId = 'all';
    this.outputId = 'none';
    this.bendRangeSemitones = Math.max(1, Math.min(24, Number(bendRangeSemitones) || 2));

    this._channelBend = new Map();
    this._channelRadial = new Map();
    this._activeInputVoices = new Map(); // voiceId -> { channel, note, radialNorm }
    this._activeOutputVoices = new Map(); // voiceId -> { channel, midiNote }
    this._attachedInputs = new Set();

    this._onStateChange = () => {
      this._rebindInputs();
      this.onPortsChange?.(this.getPorts());
    };
  }

  get isSupported() {
    if (typeof this._requestMIDIAccess === 'function') {
      return true;
    }
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  async enable() {
    if (!this.isSupported) {
      throw new Error('Web MIDI API wird in diesem Browser nicht unterstützt.');
    }
    if (!this.midiAccess) {
      const request = this._requestMIDIAccess
        ? () => this._requestMIDIAccess({ sysex: false })
        : () => navigator.requestMIDIAccess({ sysex: false });
      this.midiAccess = await request();
      if (this.midiAccess) {
        this.midiAccess.onstatechange = this._onStateChange;
      }
    }
    this._rebindInputs();
    const ports = this.getPorts();
    this.onPortsChange?.(ports);
    return ports;
  }

  getPorts() {
    const inputs = [];
    const outputs = [];
    if (this.midiAccess) {
      for (const port of this.midiAccess.inputs?.values?.() ?? []) {
        inputs.push({ id: port.id, name: port.name || port.id });
      }
      for (const port of this.midiAccess.outputs?.values?.() ?? []) {
        outputs.push({ id: port.id, name: port.name || port.id });
      }
    }
    return { inputs, outputs, inputId: this.inputId, outputId: this.outputId };
  }

  setInputId(id) {
    this.inputId = id || 'all';
    this._rebindInputs();
  }

  setOutputId(id) {
    if (this.outputId !== (id || 'none')) {
      this.sendAllNotesOff();
    }
    this.outputId = id || 'none';
  }

  setBendRange(semitones) {
    const val = Number(semitones);
    if (Number.isFinite(val)) {
      this.bendRangeSemitones = Math.max(1, Math.min(24, Math.round(val)));
    }
  }

  _rebindInputs() {
    for (const input of this._attachedInputs) {
      input.onmidimessage = null;
    }
    this._attachedInputs.clear();

    if (!this.midiAccess || this.inputId === 'none') {
      return;
    }
    for (const input of this.midiAccess.inputs?.values?.() ?? []) {
      if (this.inputId === 'all' || input.id === this.inputId) {
        input.onmidimessage = (event) => this.handleMidiMessage(event.data);
        this._attachedInputs.add(input);
      }
    }
  }

  _nearestNode(absCents) {
    const overtoneNodes = this.getOvertoneNodes ? this.getOvertoneNodes() : null;
    if (Array.isArray(overtoneNodes) && overtoneNodes.length > 0) {
      return findNearestOvertoneNode(absCents, overtoneNodes);
    }
    return findNearestNode(absCents, this.getDivision());
  }

  handleMidiMessage(data) {
    const msg = parseMidiMessage(data);
    if (!msg) {
      return;
    }

    if (msg.type === 'noteon') {
      const voiceId = `midi-${msg.channel}-${msg.note}`;
      const bend14 = this._channelBend.get(msg.channel) ?? MIDI_BEND_CENTER;
      const absCents = midiNoteToAbsCents(msg.note, bend14, { bendRangeSemitones: this.bendRangeSemitones });
      const radialNorm = this._channelRadial.has(msg.channel)
        ? this._channelRadial.get(msg.channel)
        : Math.max(0.1, Math.min(1, msg.velocity / 127));

      this._activeInputVoices.set(voiceId, { channel: msg.channel, note: msg.note, radialNorm });
      this.onVoiceStart?.({
        voiceId,
        rawCents: absCents,
        outputCents: absCents,
        snapped: Math.abs(bend14 - MIDI_BEND_CENTER) < 16,
        nearest: this._nearestNode(absCents),
        radialNorm,
        source: 'midi',
      });
      return;
    }

    if (msg.type === 'noteoff') {
      const voiceId = `midi-${msg.channel}-${msg.note}`;
      if (!this._activeInputVoices.has(voiceId)) {
        return;
      }
      this._activeInputVoices.delete(voiceId);
      this.onVoiceEnd?.({ voiceId, source: 'midi' });
      return;
    }

    if (msg.type === 'pitchbend') {
      this._channelBend.set(msg.channel, msg.bend14);
      for (const [voiceId, info] of this._activeInputVoices.entries()) {
        if (info.channel !== msg.channel) {
          continue;
        }
        const absCents = midiNoteToAbsCents(info.note, msg.bend14, { bendRangeSemitones: this.bendRangeSemitones });
        this.onVoiceMove?.({
          voiceId,
          rawCents: absCents,
          outputCents: absCents,
          snapped: Math.abs(msg.bend14 - MIDI_BEND_CENTER) < 16,
          nearest: this._nearestNode(absCents),
          radialNorm: info.radialNorm,
          source: 'midi',
        });
      }
      return;
    }

    if (msg.type === 'cc' && msg.radialNorm !== null) {
      this._channelRadial.set(msg.channel, msg.radialNorm);
      const bend14 = this._channelBend.get(msg.channel) ?? MIDI_BEND_CENTER;
      for (const [voiceId, info] of this._activeInputVoices.entries()) {
        if (info.channel !== msg.channel) {
          continue;
        }
        info.radialNorm = msg.radialNorm;
        const absCents = midiNoteToAbsCents(info.note, bend14, { bendRangeSemitones: this.bendRangeSemitones });
        this.onVoiceMove?.({
          voiceId,
          rawCents: absCents,
          outputCents: absCents,
          snapped: Math.abs(bend14 - MIDI_BEND_CENTER) < 16,
          nearest: this._nearestNode(absCents),
          radialNorm: msg.radialNorm,
          source: 'midi',
        });
      }
      return;
    }

    if (msg.type === 'allnotesoff') {
      for (const [voiceId, info] of [...this._activeInputVoices.entries()]) {
        if (info.channel === msg.channel) {
          this._activeInputVoices.delete(voiceId);
          this.onVoiceEnd?.({ voiceId, source: 'midi' });
        }
      }
    }
  }

  _getOutputPort() {
    if (!this.midiAccess || !this.outputId || this.outputId === 'none') {
      return null;
    }
    if (typeof this.midiAccess.outputs?.get === 'function') {
      return this.midiAccess.outputs.get(this.outputId) ?? null;
    }
    for (const port of this.midiAccess.outputs?.values?.() ?? []) {
      if (port.id === this.outputId) {
        return port;
      }
    }
    return null;
  }

  sendNoteOn(voiceId, absCents, { channel = 0, velocity = 100 } = {}) {
    const out = this._getOutputPort();
    if (!out || typeof out.send !== 'function') {
      return;
    }
    const ch = channel & 0x0f;
    const { midiNote, lsb, msb } = absCentsToMidiWithBend(absCents, { bendRangeSemitones: this.bendRangeSemitones });
    const vel = Math.max(1, Math.min(127, Math.round(velocity)));
    out.send([0xe0 | ch, lsb, msb]);
    out.send([0x90 | ch, midiNote, vel]);
    this._activeOutputVoices.set(voiceId, { channel: ch, midiNote });
  }

  sendNoteMove(voiceId, absCents) {
    const out = this._getOutputPort();
    const active = this._activeOutputVoices.get(voiceId);
    if (!out || !active || typeof out.send !== 'function') {
      return;
    }
    const { midiNote, lsb, msb } = absCentsToMidiWithBend(absCents, { bendRangeSemitones: this.bendRangeSemitones });
    if (midiNote !== active.midiNote) {
      out.send([0x80 | active.channel, active.midiNote, 0]);
      out.send([0xe0 | active.channel, lsb, msb]);
      out.send([0x90 | active.channel, midiNote, 100]);
      active.midiNote = midiNote;
    } else {
      out.send([0xe0 | active.channel, lsb, msb]);
    }
  }

  sendNoteOff(voiceId) {
    const out = this._getOutputPort();
    const active = this._activeOutputVoices.get(voiceId);
    if (!active) {
      return;
    }
    this._activeOutputVoices.delete(voiceId);
    if (out && typeof out.send === 'function') {
      out.send([0x80 | active.channel, active.midiNote, 0]);
    }
  }

  sendAllNotesOff() {
    const out = this._getOutputPort();
    if (out && typeof out.send === 'function') {
      for (const active of this._activeOutputVoices.values()) {
        out.send([0x80 | active.channel, active.midiNote, 0]);
      }
      out.send([0xb0, 123, 0]);
    }
    this._activeOutputVoices.clear();
  }

  destroy() {
    this.sendAllNotesOff();
    for (const input of this._attachedInputs) {
      input.onmidimessage = null;
    }
    this._attachedInputs.clear();
    this._activeInputVoices.clear();
    if (this.midiAccess) {
      this.midiAccess.onstatechange = null;
    }
  }
}
