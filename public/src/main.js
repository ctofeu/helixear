import { A4_ABS_CENTS, PRESET_DIVISIONS, centsToFrequency } from './core/tuning.js';
import { SCHEMA_VERSION, createDefaultState } from './core/state.js';
import { SynthEngine } from './audio/engine.js';

function createPill(text, accent = false) {
  const pill = document.createElement('span');
  pill.className = accent ? 'pill pill-accent' : 'pill';
  pill.textContent = text;
  return pill;
}

function appendSummaryRow(list, label, value) {
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  list.append(dt, dd);
}

function renderSummary(state, activeDivision, refFreq) {
  const statusContainer = document.getElementById('core-status');
  if (statusContainer) {
    statusContainer.replaceChildren(
      createPill('Kern & Audio bereit', true),
      createPill(`A4 = ${refFreq.toFixed(1)} Hz`),
      createPill(activeDivision.name),
      createPill(`neutrality = ${state.training.neutralityCents}¢`),
      createPill(`schema v${SCHEMA_VERSION}`),
    );
  }

  const summaryList = document.getElementById('state-summary');
  if (summaryList) {
    summaryList.replaceChildren();
    appendSummaryRow(summaryList, 'Layout-Modus', state.layout.mode);
    appendSummaryRow(summaryList, 'Teilung', `${activeDivision.name} (${activeDivision.stepsPerOctave} Schritte)`);
    appendSummaryRow(summaryList, 'Umdrehungen/Oktave', String(state.tuning.turnsPerOctave));
    appendSummaryRow(summaryList, 'Snap', state.input.snapEnabled ? `an (${state.input.snapRadiusCents}¢)` : 'aus');
    appendSummaryRow(summaryList, 'Radial-Ziel', state.input.radialTarget);
    appendSummaryRow(
      summaryList,
      'Auto-Gain / Limiter',
      `${state.synth.audio.autoGainPolyphony ? 'an' : 'aus'} / ${state.synth.audio.limiterEnabled ? 'an' : 'aus'}`,
    );
    appendSummaryRow(
      summaryList,
      'Profile',
      state.synth.separateTrainingProfiles ? 'getrennt (Vorgabe/Antwort)' : 'identisch',
    );
    appendSummaryRow(
      summaryList,
      'Retries / Verhalten',
      `${state.training.maxRetriesPerStep} (${state.training.retryExhaustedBehavior})`,
    );
  }
}

function initAudioTestPanel(state, engine, activeDivision, refFreq) {
  const telemetryList = document.getElementById('audio-telemetry');
  const btnEnable = document.getElementById('btn-audio-enable');
  const btnHoldA4 = document.getElementById('btn-hold-a4');
  const btnChord = document.getElementById('btn-play-chord');
  const btnGlide = document.getElementById('btn-glide-test');
  const btnStopAll = document.getElementById('btn-stop-all');
  const ctrlWaveform = document.getElementById('ctrl-waveform');
  const ctrlRadial = document.getElementById('ctrl-radial');
  const radialValue = document.getElementById('radial-value');
  const ctrlAutoGain = document.getElementById('ctrl-autogain');
  const ctrlLimiter = document.getElementById('ctrl-limiter');
  const ctrlOsc2 = document.getElementById('ctrl-osc2');
  const ctrlSeparateProfiles = document.getElementById('ctrl-separate-profiles');

  let radialNorm = 0.5;
  let rafId = null;
  let glideTimer = null;
  const heldPointers = new Set();

  function renderTelemetry() {
    if (!telemetryList) {
      return;
    }
    const t = engine.getTelemetry();
    const firstVoice = t.voices[0] ?? null;

    telemetryList.replaceChildren();
    appendSummaryRow(telemetryList, 'AudioContext', t.contextState);
    appendSummaryRow(telemetryList, 'Sample-Rate', t.sampleRate ? `${t.sampleRate} Hz` : '—');
    appendSummaryRow(telemetryList, 'Aktive Stimmen', String(t.activeVoiceCount));
    appendSummaryRow(telemetryList, 'Auto-Gain-Faktor', t.autoGainFactor.toFixed(3));
    appendSummaryRow(telemetryList, 'Limiter', t.limiterEnabled ? 'aktiv' : 'bypass');
    appendSummaryRow(
      telemetryList,
      'Real-Pitch (Stimme 1)',
      firstVoice ? `${firstVoice.realHz.toFixed(2)} Hz (${firstVoice.realCents.toFixed(1)}¢)` : '—',
    );
  }

  function scheduleTelemetryLoop() {
    if (rafId !== null) {
      return;
    }
    const tick = () => {
      renderTelemetry();
      const t = engine.getTelemetry();
      if (t.activeVoiceCount > 0 || engine.releasingVoices.size > 0) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };
    rafId = requestAnimationFrame(tick);
  }

  function syncAndRefresh() {
    engine.syncState(state);
    renderSummary(state, activeDivision, refFreq);
    renderTelemetry();
  }

  btnEnable?.addEventListener('click', async () => {
    try {
      await engine.ensureReady();
      renderTelemetry();
      btnEnable.textContent = 'Audio aktiv';
      btnEnable.classList.add('is-active');
    } catch (err) {
      btnEnable.textContent = 'Fehler (Audio)';
      console.error('AudioContext konnte nicht aktiviert werden:', err);
    }
  });

  if (btnHoldA4) {
    const startHold = async (event) => {
      event.preventDefault();
      try {
        btnHoldA4.setPointerCapture?.(event.pointerId);
      } catch {
        // Ignorieren falls Capture nicht verfügbar
      }
      heldPointers.add(event.pointerId);
      btnHoldA4.classList.add('is-active');
      await engine.ensureReady();
      engine.noteOn(`hold-${event.pointerId}`, A4_ABS_CENTS, { radialNorm, role: 'answer' });
      scheduleTelemetryLoop();
    };

    const endHold = (event) => {
      if (!heldPointers.has(event.pointerId)) {
        return;
      }
      heldPointers.delete(event.pointerId);
      engine.noteOff(`hold-${event.pointerId}`);
      if (heldPointers.size === 0) {
        btnHoldA4.classList.remove('is-active');
      }
      scheduleTelemetryLoop();
    };

    btnHoldA4.addEventListener('pointerdown', startHold);
    btnHoldA4.addEventListener('pointerup', endHold);
    btnHoldA4.addEventListener('pointercancel', endHold);
  }

  btnChord?.addEventListener('click', async () => {
    await engine.ensureReady();
    // C4 (4800), E4 (5200), G4 (5500)
    engine.playTimedChord([4800, 5200, 5500], {
      durationSec: 0.9,
      role: 'prompt',
      radialNorm,
    });
    scheduleTelemetryLoop();
  });

  btnGlide?.addEventListener('click', async () => {
    await engine.ensureReady();
    if (glideTimer !== null) {
      clearTimeout(glideTimer);
      glideTimer = null;
    }
    const voiceId = 'glide-demo';
    engine.noteOn(voiceId, 4800, { radialNorm, role: 'answer' });
    scheduleTelemetryLoop();

    glideTimer = setTimeout(() => {
      engine.noteMove(voiceId, 5500, { glideSec: 0.35, radialNorm });
      scheduleTelemetryLoop();
      glideTimer = setTimeout(() => {
        engine.noteOff(voiceId);
        glideTimer = null;
        scheduleTelemetryLoop();
      }, 650);
    }, 180);
  });

  btnStopAll?.addEventListener('click', () => {
    if (glideTimer !== null) {
      clearTimeout(glideTimer);
      glideTimer = null;
    }
    heldPointers.clear();
    btnHoldA4?.classList.remove('is-active');
    engine.stopAll();
    renderTelemetry();
  });

  ctrlWaveform?.addEventListener('change', () => {
    state.synth.answerProfile.waveform = ctrlWaveform.value;
    syncAndRefresh();
  });

  ctrlRadial?.addEventListener('input', () => {
    const pct = Number(ctrlRadial.value);
    radialNorm = pct / 100;
    if (radialValue) {
      radialValue.textContent = `${pct} %`;
    }
    for (const voiceId of engine.activeVoices.keys()) {
      engine.noteMove(voiceId, Number.NaN, { radialNorm });
    }
    scheduleTelemetryLoop();
  });

  ctrlAutoGain?.addEventListener('change', () => {
    state.synth.audio.autoGainPolyphony = ctrlAutoGain.checked;
    syncAndRefresh();
  });

  ctrlLimiter?.addEventListener('change', () => {
    state.synth.audio.limiterEnabled = ctrlLimiter.checked;
    syncAndRefresh();
  });

  ctrlOsc2?.addEventListener('change', () => {
    state.synth.answerProfile.osc2Enabled = ctrlOsc2.checked;
    syncAndRefresh();
  });

  ctrlSeparateProfiles?.addEventListener('change', () => {
    state.synth.separateTrainingProfiles = ctrlSeparateProfiles.checked;
    syncAndRefresh();
  });

  renderTelemetry();
}

function initShell() {
  const state = createDefaultState();
  const activeDivision = PRESET_DIVISIONS[state.tuning.divisionId] ?? PRESET_DIVISIONS['12-tet'];
  const refFreq = centsToFrequency(A4_ABS_CENTS, {
    a4Hz: state.tuning.a4Hz,
    microOffsetCents: state.tuning.microOffsetCents,
  });

  const engine = new SynthEngine(state);
  renderSummary(state, activeDivision, refFreq);
  initAudioTestPanel(state, engine, activeDivision, refFreq);
}

initShell();
