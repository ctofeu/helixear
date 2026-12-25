import { SOUND_PRESETS, applySoundPreset } from '../audio/presets.js';
import { SAMPLE_CATALOG } from '../audio/sample-bank.js';
import { cutoffSliderToHz, hzToCutoffSlider } from './pitch-scope-math.js';

function setText(el, text) {
  if (el) {
    el.textContent = text;
  }
}

export class DspPanel {
  constructor(root, state, { onChange, onSampleChange = null, onUploadSample = null, onPreviewSample = null }) {
    this.root = root;
    this.state = state;
    this.onChange = onChange;
    this.onSampleChange = onSampleChange;
    this.onUploadSample = onUploadSample;
    this.onPreviewSample = onPreviewSample;
    this.editingRole = 'answer';

    this.els = {
      separateProfiles: root.querySelector('#ctrl-separate-profiles'),
      profileBtns: [...root.querySelectorAll('[data-profile-role]')],
      soundPreset: root.querySelector('#ctrl-sound-preset'),

      sourceType: root.querySelector('#ctrl-source-type'),
      sampleControlsRow: root.querySelector('#sample-controls-row'),
      sampleId: root.querySelector('#ctrl-sample-id'),
      btnPreviewSample: root.querySelector('#btn-preview-sample'),
      btnUploadSample: root.querySelector('#btn-upload-sample'),
      inputUploadSample: root.querySelector('#input-upload-sample'),
      sampleStatus: root.querySelector('#sample-status'),

      waveform: root.querySelector('#ctrl-waveform'),
      subLevel: root.querySelector('#ctrl-sub-level'),
      subLevelVal: root.querySelector('#val-sub-level'),
      osc2Enabled: root.querySelector('#ctrl-osc2'),
      osc2Waveform: root.querySelector('#ctrl-osc2-waveform'),
      osc2Detune: root.querySelector('#ctrl-osc2-detune'),
      osc2DetuneVal: root.querySelector('#val-osc2-detune'),
      osc2Level: root.querySelector('#ctrl-osc2-level'),
      osc2LevelVal: root.querySelector('#val-osc2-level'),

      attack: root.querySelector('#ctrl-attack'),
      attackVal: root.querySelector('#val-attack'),
      decay: root.querySelector('#ctrl-decay'),
      decayVal: root.querySelector('#val-decay'),
      sustain: root.querySelector('#ctrl-sustain'),
      sustainVal: root.querySelector('#val-sustain'),
      release: root.querySelector('#ctrl-release'),
      releaseVal: root.querySelector('#val-release'),

      filterType: root.querySelector('#ctrl-filter-type'),
      filterCutoff: root.querySelector('#ctrl-filter-cutoff'),
      filterCutoffVal: root.querySelector('#val-filter-cutoff'),
      filterQ: root.querySelector('#ctrl-filter-q'),
      filterQVal: root.querySelector('#val-filter-q'),
      glide: root.querySelector('#ctrl-glide'),
      glideVal: root.querySelector('#val-glide'),
      vibratoRate: root.querySelector('#ctrl-vibrato-rate'),
      vibratoRateVal: root.querySelector('#val-vibrato-rate'),
      vibratoDepth: root.querySelector('#ctrl-vibrato-depth'),
      vibratoDepthVal: root.querySelector('#val-vibrato-depth'),

      a4Hz: root.querySelector('#ctrl-a4-hz'),
      microOffset: root.querySelector('#ctrl-micro-offset'),
      microOffsetVal: root.querySelector('#val-micro-offset'),
      masterGain: root.querySelector('#ctrl-master-gain'),
      masterGainVal: root.querySelector('#val-master-gain'),
      autoGain: root.querySelector('#ctrl-autogain'),
      limiter: root.querySelector('#ctrl-limiter'),
      latencyHint: root.querySelector('#ctrl-latency-hint'),
    };

    this._populatePresets();
    this._populateSamples();
    this._bindEvents();
    this.syncFromState(state);
  }

  _populateSamples() {
    const selectEl = this.els.sampleId;
    if (!selectEl) {
      return;
    }
    selectEl.replaceChildren();
    for (const item of SAMPLE_CATALOG) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.name;
      selectEl.appendChild(opt);
    }
    const customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = 'Eigenes Sample';
    selectEl.appendChild(customOpt);
  }

  setSampleStatus(text) {
    setText(this.els.sampleStatus, text);
  }

  _populatePresets() {
    const selectEl = this.els.soundPreset;
    if (!selectEl) {
      return;
    }
    selectEl.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Sound-Preset…';
    selectEl.appendChild(placeholder);
    for (const preset of SOUND_PRESETS) {
      const opt = document.createElement('option');
      opt.value = preset.id;
      opt.textContent = preset.name;
      selectEl.appendChild(opt);
    }
  }

  _activeProfile() {
    if (this.state.synth.separateTrainingProfiles && this.editingRole === 'prompt') {
      return this.state.synth.promptProfile;
    }
    return this.state.synth.answerProfile;
  }

  _emit() {
    this._updateLabels();
    this.onChange?.(this.state);
  }

  _updateLabels() {
    const profile = this._activeProfile();
    const audio = this.state.synth.audio;

    setText(this.els.subLevelVal, `${Math.round(profile.subLevel * 100)} %`);
    setText(this.els.osc2DetuneVal, `${profile.osc2DetuneCents >= 0 ? '+' : ''}${Math.round(profile.osc2DetuneCents)}¢`);
    setText(this.els.osc2LevelVal, `${Math.round(profile.osc2Level * 100)} %`);

    setText(this.els.attackVal, `${Math.round(profile.adsr.attackSec * 1000)} ms`);
    setText(this.els.decayVal, `${Math.round(profile.adsr.decaySec * 1000)} ms`);
    setText(this.els.sustainVal, `${Math.round(profile.adsr.sustain * 100)} %`);
    setText(this.els.releaseVal, `${Math.round(profile.adsr.releaseSec * 1000)} ms`);

    const cutoffHz = profile.filter.cutoffHz;
    setText(this.els.filterCutoffVal, cutoffHz >= 1000 ? `${(cutoffHz / 1000).toFixed(2)} kHz` : `${Math.round(cutoffHz)} Hz`);
    setText(this.els.filterQVal, profile.filter.q.toFixed(1));
    setText(this.els.glideVal, `${Math.round(profile.glideSec * 1000)} ms`);
    setText(this.els.vibratoRateVal, `${profile.vibratoRateHz.toFixed(1)} Hz`);
    setText(this.els.vibratoDepthVal, `${Math.round(profile.vibratoDepthCents)}¢`);

    const micro = this.state.tuning.microOffsetCents;
    setText(this.els.microOffsetVal, `${micro >= 0 ? '+' : ''}${Math.round(micro)}¢`);
    setText(this.els.masterGainVal, `${Math.round(audio.masterGain * 100)} %`);

    const separated = Boolean(this.state.synth.separateTrainingProfiles);
    for (const btn of this.els.profileBtns) {
      const role = btn.dataset.profileRole;
      btn.disabled = !separated && role === 'prompt';
      btn.classList.toggle('is-active', role === (separated ? this.editingRole : 'answer'));
    }
  }

  syncFromState(nextState) {
    this.state = nextState;
    if (!this.state.synth.separateTrainingProfiles) {
      this.editingRole = 'answer';
    }

    const profile = this._activeProfile();
    const audio = this.state.synth.audio;

    if (this.els.separateProfiles) {
      this.els.separateProfiles.checked = Boolean(this.state.synth.separateTrainingProfiles);
    }
    if (this.els.sourceType) {
      this.els.sourceType.value = profile.sourceType ?? 'osc';
    }
    if (this.els.sampleControlsRow) {
      this.els.sampleControlsRow.hidden = (profile.sourceType ?? 'osc') !== 'sample';
    }
    if (this.els.sampleId) {
      this.els.sampleId.value = profile.sampleId ?? 'piano';
    }
    if (this.els.waveform) {
      this.els.waveform.value = profile.waveform;
    }
    if (this.els.subLevel) {
      this.els.subLevel.value = String(Math.round(profile.subLevel * 100));
    }
    if (this.els.osc2Enabled) {
      this.els.osc2Enabled.checked = Boolean(profile.osc2Enabled);
    }
    if (this.els.osc2Waveform) {
      this.els.osc2Waveform.value = profile.osc2Waveform;
    }
    if (this.els.osc2Detune) {
      this.els.osc2Detune.value = String(Math.round(profile.osc2DetuneCents));
    }
    if (this.els.osc2Level) {
      this.els.osc2Level.value = String(Math.round(profile.osc2Level * 100));
    }

    if (this.els.attack) {
      this.els.attack.value = String(Math.round(profile.adsr.attackSec * 1000));
    }
    if (this.els.decay) {
      this.els.decay.value = String(Math.round(profile.adsr.decaySec * 1000));
    }
    if (this.els.sustain) {
      this.els.sustain.value = String(Math.round(profile.adsr.sustain * 100));
    }
    if (this.els.release) {
      this.els.release.value = String(Math.round(profile.adsr.releaseSec * 1000));
    }

    if (this.els.filterType) {
      this.els.filterType.value = profile.filter.type;
    }
    if (this.els.filterCutoff) {
      this.els.filterCutoff.value = String(Math.round(hzToCutoffSlider(profile.filter.cutoffHz) * 1000));
    }
    if (this.els.filterQ) {
      this.els.filterQ.value = String(profile.filter.q);
    }
    if (this.els.glide) {
      this.els.glide.value = String(Math.round(profile.glideSec * 1000));
    }
    if (this.els.vibratoRate) {
      this.els.vibratoRate.value = String(profile.vibratoRateHz);
    }
    if (this.els.vibratoDepth) {
      this.els.vibratoDepth.value = String(Math.round(profile.vibratoDepthCents));
    }

    if (this.els.a4Hz) {
      this.els.a4Hz.value = String(this.state.tuning.a4Hz);
    }
    if (this.els.microOffset) {
      this.els.microOffset.value = String(Math.round(this.state.tuning.microOffsetCents));
    }
    if (this.els.masterGain) {
      this.els.masterGain.value = String(Math.round(audio.masterGain * 100));
    }
    if (this.els.autoGain) {
      this.els.autoGain.checked = Boolean(audio.autoGainPolyphony);
    }
    if (this.els.limiter) {
      this.els.limiter.checked = Boolean(audio.limiterEnabled);
    }
    if (this.els.latencyHint) {
      this.els.latencyHint.value = audio.latencyHint;
    }

    this._updateLabels();
  }

  _bindEvents() {
    this.els.separateProfiles?.addEventListener('change', () => {
      this.state.synth.separateTrainingProfiles = this.els.separateProfiles.checked;
      if (!this.state.synth.separateTrainingProfiles) {
        this.editingRole = 'answer';
      }
      this.syncFromState(this.state);
      this.onChange?.(this.state);
    });

    for (const btn of this.els.profileBtns) {
      btn.addEventListener('click', () => {
        if (!this.state.synth.separateTrainingProfiles) {
          return;
        }
        this.editingRole = btn.dataset.profileRole === 'prompt' ? 'prompt' : 'answer';
        this.syncFromState(this.state);
      });
    }

    this.els.soundPreset?.addEventListener('change', () => {
      const presetId = this.els.soundPreset.value;
      if (!presetId) {
        return;
      }
      if (applySoundPreset(this._activeProfile(), presetId)) {
        this.syncFromState(this.state);
        this.onChange?.(this.state);
      }
      this.els.soundPreset.value = '';
    });

    this.els.sourceType?.addEventListener('change', () => {
      const profile = this._activeProfile();
      profile.sourceType = this.els.sourceType.value;
      if (this.els.sampleControlsRow) {
        this.els.sampleControlsRow.hidden = profile.sourceType !== 'sample';
      }
      this._emit();
      if (profile.sourceType === 'sample') {
        this.onSampleChange?.(profile.sampleId);
      }
    });

    this.els.sampleId?.addEventListener('change', () => {
      const profile = this._activeProfile();
      profile.sampleId = this.els.sampleId.value;
      this._emit();
      this.onSampleChange?.(profile.sampleId);
    });

    this.els.btnPreviewSample?.addEventListener('click', () => {
      this.onPreviewSample?.(this._activeProfile().sampleId);
    });

    this.els.btnUploadSample?.addEventListener('click', () => {
      this.els.inputUploadSample?.click();
    });

    this.els.inputUploadSample?.addEventListener('change', async () => {
      const file = this.els.inputUploadSample.files?.[0];
      if (!file) {
        return;
      }
      try {
        await this.onUploadSample?.(file);
        const profile = this._activeProfile();
        profile.sourceType = 'sample';
        profile.sampleId = 'custom';
        this.syncFromState(this.state);
        this._emit();
      } finally {
        this.els.inputUploadSample.value = '';
      }
    });

    this.els.waveform?.addEventListener('change', () => {
      this._activeProfile().waveform = this.els.waveform.value;
      this._emit();
    });
    this.els.subLevel?.addEventListener('input', () => {
      this._activeProfile().subLevel = Number(this.els.subLevel.value) / 100;
      this._emit();
    });
    this.els.osc2Enabled?.addEventListener('change', () => {
      this._activeProfile().osc2Enabled = this.els.osc2Enabled.checked;
      this._emit();
    });
    this.els.osc2Waveform?.addEventListener('change', () => {
      this._activeProfile().osc2Waveform = this.els.osc2Waveform.value;
      this._emit();
    });
    this.els.osc2Detune?.addEventListener('input', () => {
      this._activeProfile().osc2DetuneCents = Number(this.els.osc2Detune.value);
      this._emit();
    });
    this.els.osc2Level?.addEventListener('input', () => {
      this._activeProfile().osc2Level = Number(this.els.osc2Level.value) / 100;
      this._emit();
    });

    this.els.attack?.addEventListener('input', () => {
      this._activeProfile().adsr.attackSec = Number(this.els.attack.value) / 1000;
      this._emit();
    });
    this.els.decay?.addEventListener('input', () => {
      this._activeProfile().adsr.decaySec = Number(this.els.decay.value) / 1000;
      this._emit();
    });
    this.els.sustain?.addEventListener('input', () => {
      this._activeProfile().adsr.sustain = Number(this.els.sustain.value) / 100;
      this._emit();
    });
    this.els.release?.addEventListener('input', () => {
      this._activeProfile().adsr.releaseSec = Number(this.els.release.value) / 1000;
      this._emit();
    });

    this.els.filterType?.addEventListener('change', () => {
      this._activeProfile().filter.type = this.els.filterType.value;
      this._emit();
    });
    this.els.filterCutoff?.addEventListener('input', () => {
      this._activeProfile().filter.cutoffHz = cutoffSliderToHz(Number(this.els.filterCutoff.value) / 1000);
      this._emit();
    });
    this.els.filterQ?.addEventListener('input', () => {
      this._activeProfile().filter.q = Number(this.els.filterQ.value);
      this._emit();
    });
    this.els.glide?.addEventListener('input', () => {
      this._activeProfile().glideSec = Number(this.els.glide.value) / 1000;
      this._emit();
    });
    this.els.vibratoRate?.addEventListener('input', () => {
      this._activeProfile().vibratoRateHz = Number(this.els.vibratoRate.value);
      this._emit();
    });
    this.els.vibratoDepth?.addEventListener('input', () => {
      this._activeProfile().vibratoDepthCents = Number(this.els.vibratoDepth.value);
      this._emit();
    });

    this.els.a4Hz?.addEventListener('input', () => {
      const val = Number(this.els.a4Hz.value);
      if (Number.isFinite(val)) {
        this.state.tuning.a4Hz = Math.min(500, Math.max(380, val));
        this._emit();
      }
    });
    this.els.microOffset?.addEventListener('input', () => {
      this.state.tuning.microOffsetCents = Number(this.els.microOffset.value);
      this._emit();
    });
    this.els.masterGain?.addEventListener('input', () => {
      this.state.synth.audio.masterGain = Number(this.els.masterGain.value) / 100;
      this._emit();
    });
    this.els.autoGain?.addEventListener('change', () => {
      this.state.synth.audio.autoGainPolyphony = this.els.autoGain.checked;
      this._emit();
    });
    this.els.limiter?.addEventListener('change', () => {
      this.state.synth.audio.limiterEnabled = this.els.limiter.checked;
      this._emit();
    });
    this.els.latencyHint?.addEventListener('change', () => {
      this.state.synth.audio.latencyHint = this.els.latencyHint.value;
      this._emit();
    });
  }
}
