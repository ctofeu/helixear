import { A4_ABS_CENTS, PRESET_DIVISIONS, centsToFrequency, findNearestNode } from './core/tuning.js';
import { SCHEMA_VERSION, createDefaultState } from './core/state.js';
import { SynthEngine } from './audio/engine.js';
import { SpiralCanvas } from './ui/spiral-canvas.js';
import { PointerController } from './input/pointer-controller.js';
import { KeyboardController } from './input/keyboard-controller.js';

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

function getActiveDivision(state) {
  return PRESET_DIVISIONS[state.tuning.divisionId] ?? PRESET_DIVISIONS['12-tet'];
}

function getRefFreq(state) {
  return centsToFrequency(A4_ABS_CENTS, {
    a4Hz: state.tuning.a4Hz,
    microOffsetCents: state.tuning.microOffsetCents,
  });
}

function renderSummary(state) {
  const activeDivision = getActiveDivision(state);
  const refFreq = getRefFreq(state);

  const statusContainer = document.getElementById('core-status');
  if (statusContainer) {
    statusContainer.replaceChildren(
      createPill('Kern, Audio & Spirale bereit', true),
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
    appendSummaryRow(summaryList, 'Trail', state.input.showSpiralTrail ? `an (${state.input.trailDurationMs} ms)` : 'aus');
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

function initApp() {
  const state = createDefaultState();
  const engine = new SynthEngine(state);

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

  const spiralCanvasEl = document.getElementById('spiral-canvas');
  const spiralHud = document.getElementById('spiral-hud');
  const ctrlDivision = document.getElementById('ctrl-division');
  const ctrlRadialTarget = document.getElementById('ctrl-radial-target');
  const ctrlSnapEnabled = document.getElementById('ctrl-snap-enabled');
  const ctrlSnapRadius = document.getElementById('ctrl-snap-radius');
  const snapRadiusValue = document.getElementById('snap-radius-value');
  const ctrlTrailEnabled = document.getElementById('ctrl-trail-enabled');
  const btnOctaveDown = document.getElementById('btn-octave-down');
  const btnOctaveUp = document.getElementById('btn-octave-up');
  const octaveLabel = document.getElementById('octave-label');

  let radialNorm = 0.5;
  let rafId = null;
  let glideTimer = null;
  const heldPointers = new Set();

  const spiral = spiralCanvasEl ? new SpiralCanvas(spiralCanvasEl, { minOctave: 2, maxOctave: 6 }) : null;
  if (spiral) {
    spiral.setState(state, getActiveDivision(state));
  }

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

  function updateSpiralHud(voiceEvent) {
    if (!spiralHud) {
      return;
    }
    if (!voiceEvent) {
      spiralHud.textContent = 'Bereit — Spirale berühren/klicken oder Tastatur A W S E D F T G Y H U J K nutzen';
      return;
    }

    const hz = centsToFrequency(voiceEvent.outputCents, state.tuning);
    const nearest = voiceEvent.nearest ?? findNearestNode(voiceEvent.outputCents, getActiveDivision(state));
    const delta = voiceEvent.rawCents - nearest.nodeCents;
    const deltaStr = `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}¢`;
    const snapStr = voiceEvent.snapped ? 'Snap' : 'Frei';
    const radialPct = Math.round((voiceEvent.radialNorm ?? radialNorm) * 100);

    spiralHud.replaceChildren();
    const parts = [
      ['Ton', `${nearest.label}${nearest.octave}`],
      ['Frequenz', `${hz.toFixed(1)} Hz`],
      ['Offset', deltaStr],
      ['Modus', snapStr],
      ['Radial', `${radialPct} %`],
      ['Stimmen', String(engine.activeVoices.size)],
    ];
    for (const [label, val] of parts) {
      const span = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = val;
      span.append(`${label}: `, strong);
      spiralHud.appendChild(span);
    }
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

  function markAudioActiveButton() {
    if (btnEnable) {
      btnEnable.textContent = 'Audio aktiv';
      btnEnable.classList.add('is-active');
    }
  }

  function syncAll() {
    engine.syncState(state);
    spiral?.setState(state, getActiveDivision(state));
    renderSummary(state);
    renderTelemetry();
  }

  function handleVoiceStart(ev) {
    const label = ev.nearest ? `${ev.nearest.label}${ev.nearest.octave}` : '';
    spiral?.setActiveVoice(ev.voiceId, { ...ev, label });
    updateSpiralHud(ev);

    void engine.ensureReady().then(() => {
      markAudioActiveButton();
      // Nur starten, falls Stimme inzwischen nicht schon wieder losgelassen wurde
      if (spiral && !spiral.activeVoices.has(ev.voiceId)) {
        return;
      }
      engine.noteOn(ev.voiceId, ev.outputCents, { radialNorm: ev.radialNorm, role: 'answer' });
      updateSpiralHud(ev);
      scheduleTelemetryLoop();
    }).catch((err) => {
      console.error('AudioContext konnte nicht aktiviert werden:', err);
    });
  }

  function handleVoiceMove(ev) {
    const label = ev.nearest ? `${ev.nearest.label}${ev.nearest.octave}` : '';
    spiral?.setActiveVoice(ev.voiceId, { ...ev, label });
    engine.noteMove(ev.voiceId, ev.outputCents, { radialNorm: ev.radialNorm });
    updateSpiralHud(ev);
    scheduleTelemetryLoop();
  }

  function handleVoiceEnd(ev) {
    spiral?.removeActiveVoice(ev.voiceId);
    engine.noteOff(ev.voiceId);
    if (engine.activeVoices.size === 0) {
      updateSpiralHud(null);
    }
    scheduleTelemetryLoop();
  }

  function stopEverything() {
    if (glideTimer !== null) {
      clearTimeout(glideTimer);
      glideTimer = null;
    }
    heldPointers.clear();
    btnHoldA4?.classList.remove('is-active');
    pointerCtrl?.clearAll();
    keyboardCtrl?.releaseAll();
    spiral?.clearVoices();
    engine.stopAll();
    updateSpiralHud(null);
    renderTelemetry();
  }

  const pointerCtrl = spiralCanvasEl
    ? new PointerController(spiralCanvasEl, {
      getLayout: () => spiral.getLayout(),
      getDivision: () => getActiveDivision(state),
      getInputConfig: () => state.input,
      onVoiceStart: handleVoiceStart,
      onVoiceMove: handleVoiceMove,
      onVoiceEnd: handleVoiceEnd,
    })
    : null;

  const keyboardCtrl = new KeyboardController({
    baseOctave: 4,
    minOctave: 2,
    maxOctave: 5,
    radialNorm,
    getDivision: () => getActiveDivision(state),
    onVoiceStart: handleVoiceStart,
    onVoiceMove: handleVoiceMove,
    onVoiceEnd: handleVoiceEnd,
    onOctaveChange: (oct) => {
      if (octaveLabel) {
        octaveLabel.textContent = `Okt. ${oct}`;
      }
    },
    onRadialChange: (nextRadial) => {
      radialNorm = nextRadial;
      const pct = Math.round(nextRadial * 100);
      if (ctrlRadial) {
        ctrlRadial.value = String(pct);
      }
      if (radialValue) {
        radialValue.textContent = `${pct} %`;
      }
    },
    onPanic: stopEverything,
  });

  // Spiral-Steuerleiste
  ctrlDivision?.addEventListener('change', () => {
    state.tuning.divisionId = ctrlDivision.value;
    syncAll();
  });

  ctrlRadialTarget?.addEventListener('change', () => {
    state.input.radialTarget = ctrlRadialTarget.value;
    syncAll();
  });

  ctrlSnapEnabled?.addEventListener('change', () => {
    state.input.snapEnabled = ctrlSnapEnabled.checked;
    syncAll();
  });

  ctrlSnapRadius?.addEventListener('input', () => {
    const val = Number(ctrlSnapRadius.value);
    state.input.snapRadiusCents = val;
    if (snapRadiusValue) {
      snapRadiusValue.textContent = `${val}¢`;
    }
    syncAll();
  });

  ctrlTrailEnabled?.addEventListener('change', () => {
    state.input.showSpiralTrail = ctrlTrailEnabled.checked;
    syncAll();
  });

  btnOctaveDown?.addEventListener('click', () => {
    keyboardCtrl.setOctave(keyboardCtrl.baseOctave - 1);
  });

  btnOctaveUp?.addEventListener('click', () => {
    keyboardCtrl.setOctave(keyboardCtrl.baseOctave + 1);
  });

  // Audio-Testpanel (Schritt 2)
  btnEnable?.addEventListener('click', async () => {
    try {
      await engine.ensureReady();
      markAudioActiveButton();
      renderTelemetry();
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
      markAudioActiveButton();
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
    markAudioActiveButton();
    engine.playTimedChord([4800, 5200, 5500], {
      durationSec: 0.9,
      role: 'prompt',
      radialNorm,
    });
    scheduleTelemetryLoop();
  });

  btnGlide?.addEventListener('click', async () => {
    await engine.ensureReady();
    markAudioActiveButton();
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

  btnStopAll?.addEventListener('click', stopEverything);

  ctrlWaveform?.addEventListener('change', () => {
    state.synth.answerProfile.waveform = ctrlWaveform.value;
    syncAll();
  });

  ctrlRadial?.addEventListener('input', () => {
    const pct = Number(ctrlRadial.value);
    radialNorm = pct / 100;
    keyboardCtrl.radialNorm = radialNorm;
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
    syncAll();
  });

  ctrlLimiter?.addEventListener('change', () => {
    state.synth.audio.limiterEnabled = ctrlLimiter.checked;
    syncAll();
  });

  ctrlOsc2?.addEventListener('change', () => {
    state.synth.answerProfile.osc2Enabled = ctrlOsc2.checked;
    syncAll();
  });

  ctrlSeparateProfiles?.addEventListener('change', () => {
    state.synth.separateTrainingProfiles = ctrlSeparateProfiles.checked;
    syncAll();
  });

  renderSummary(state);
  renderTelemetry();
}

initApp();
