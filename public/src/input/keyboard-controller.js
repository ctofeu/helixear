import { CENTS_PER_OCTAVE, PRESET_DIVISIONS } from '../core/tuning.js';

export const KEYBOARD_STEP_CODES = Object.freeze([
  'KeyA',
  'KeyW',
  'KeyS',
  'KeyE',
  'KeyD',
  'KeyF',
  'KeyT',
  'KeyG',
  'KeyY',
  'KeyH',
  'KeyU',
  'KeyJ',
  'KeyK',
  'KeyO',
  'KeyL',
  'KeyP',
]);

export function mapKeyCodeToStep(code, baseOctave = 4, division = PRESET_DIVISIONS['12-tet']) {
  const index = KEYBOARD_STEP_CODES.indexOf(code);
  if (index === -1) {
    return null;
  }
  if (!division || !Array.isArray(division.cents) || division.cents.length === 0) {
    return null;
  }

  const steps = division.cents.length;
  const octaveOffset = Math.floor(index / steps);
  const stepIndex = index % steps;
  const octave = baseOctave + octaveOffset;
  const absCents = octave * CENTS_PER_OCTAVE + division.cents[stepIndex];
  const label = division.labels?.[stepIndex] ?? `${stepIndex}`;

  return {
    code,
    index,
    octave,
    stepIndex,
    absCents,
    label,
  };
}

function isEditableTarget(target) {
  if (!target || typeof target.tagName !== 'string') {
    return false;
  }
  const tag = target.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target.isContentEditable;
}

export class KeyboardController {
  constructor({
    target = window,
    baseOctave = 4,
    minOctave = 2,
    maxOctave = 5,
    radialNorm = 0.5,
    getDivision,
    getOvertoneNodes = null,
    onVoiceStart,
    onVoiceMove,
    onVoiceEnd,
    onOctaveChange,
    onRadialChange,
    onPanic,
  }) {
    this.target = target;
    this.baseOctave = baseOctave;
    this.minOctave = minOctave;
    this.maxOctave = maxOctave;
    this.radialNorm = radialNorm;
    this.getDivision = getDivision;
    this.getOvertoneNodes = getOvertoneNodes;
    this.onVoiceStart = onVoiceStart;
    this.onVoiceMove = onVoiceMove;
    this.onVoiceEnd = onVoiceEnd;
    this.onOctaveChange = onOctaveChange;
    this.onRadialChange = onRadialChange;
    this.onPanic = onPanic;

    this.activeKeys = new Map();

    this._onKeyDown = (event) => this.handleKeyDown(event);
    this._onKeyUp = (event) => this.handleKeyUp(event);
    this._onBlur = () => this.releaseAll();

    this.target.addEventListener('keydown', this._onKeyDown);
    this.target.addEventListener('keyup', this._onKeyUp);
    this.target.addEventListener('blur', this._onBlur);
  }

  setOctave(nextOctave) {
    const clamped = Math.min(this.maxOctave, Math.max(this.minOctave, Math.round(nextOctave)));
    if (clamped !== this.baseOctave) {
      this.baseOctave = clamped;
      this.onOctaveChange?.(this.baseOctave);
    }
    return this.baseOctave;
  }

  setRadialNorm(nextRadial) {
    const clamped = Math.min(1, Math.max(0, Number(nextRadial)));
    if (!Number.isFinite(clamped)) {
      return this.radialNorm;
    }
    this.radialNorm = clamped;
    this.onRadialChange?.(this.radialNorm);

    for (const entry of this.activeKeys.values()) {
      this.onVoiceMove?.({
        voiceId: entry.voiceId,
        rawCents: entry.absCents,
        outputCents: entry.absCents,
        snapped: true,
        nearest: { label: entry.label, octave: entry.octave, deltaCents: 0 },
        radialNorm: this.radialNorm,
        source: 'keyboard',
      });
    }
    return this.radialNorm;
  }

  handleKeyDown(event) {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (isEditableTarget(event.target)) {
      return;
    }

    if (event.code === 'Escape') {
      this.releaseAll();
      this.onPanic?.();
      return;
    }
    if (event.code === 'ArrowUp') {
      event.preventDefault();
      this.setOctave(this.baseOctave + 1);
      return;
    }
    if (event.code === 'ArrowDown') {
      event.preventDefault();
      this.setOctave(this.baseOctave - 1);
      return;
    }
    if (event.code === 'ArrowRight') {
      event.preventDefault();
      this.setRadialNorm(this.radialNorm + 0.1);
      return;
    }
    if (event.code === 'ArrowLeft') {
      event.preventDefault();
      this.setRadialNorm(this.radialNorm - 0.1);
      return;
    }

    if (this.activeKeys.has(event.code)) {
      return;
    }

    const overtoneNodes = this.getOvertoneNodes ? this.getOvertoneNodes() : null;
    let mapped = null;
    if (Array.isArray(overtoneNodes) && overtoneNodes.length > 0) {
      const idx = KEYBOARD_STEP_CODES.indexOf(event.code);
      if (idx >= 0 && idx < overtoneNodes.length) {
        const node = overtoneNodes[idx];
        mapped = {
          code: event.code,
          index: idx,
          octave: node.octave,
          stepIndex: node.stepIndex,
          absCents: node.absCents,
          label: `#${node.partial}`,
        };
      }
    } else {
      mapped = mapKeyCodeToStep(event.code, this.baseOctave, this.getDivision());
    }
    if (!mapped) {
      return;
    }

    event.preventDefault();
    const voiceId = `key-${event.code}`;
    const entry = { ...mapped, voiceId };
    this.activeKeys.set(event.code, entry);

    this.onVoiceStart?.({
      voiceId,
      rawCents: mapped.absCents,
      outputCents: mapped.absCents,
      snapped: true,
      nearest: { label: mapped.label, octave: mapped.octave, deltaCents: 0 },
      radialNorm: this.radialNorm,
      source: 'keyboard',
    });
  }

  handleKeyUp(event) {
    const entry = this.activeKeys.get(event.code);
    if (!entry) {
      return;
    }
    this.activeKeys.delete(event.code);
    this.onVoiceEnd?.({ voiceId: entry.voiceId, source: 'keyboard' });
  }

  releaseAll() {
    for (const entry of this.activeKeys.values()) {
      this.onVoiceEnd?.({ voiceId: entry.voiceId, source: 'keyboard' });
    }
    this.activeKeys.clear();
  }

  destroy() {
    this.releaseAll();
    this.target.removeEventListener('keydown', this._onKeyDown);
    this.target.removeEventListener('keyup', this._onKeyUp);
    this.target.removeEventListener('blur', this._onBlur);
  }
}
