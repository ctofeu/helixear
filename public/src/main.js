import { A4_ABS_CENTS, PRESET_DIVISIONS, centsToFrequency, findNearestNode } from './core/tuning.js';
import { SCHEMA_VERSION, createDefaultState, migrateState } from './core/state.js';
import { SynthEngine } from './audio/engine.js';
import { SpiralCanvas } from './ui/spiral-canvas.js';
import { PitchScope } from './ui/pitch-scope.js';
import { DspPanel } from './ui/dsp-panel.js';
import { LayoutManager } from './ui/layout-manager.js';
import { SyncChannel } from './sync/channel.js';
import { parseWindowRole } from './sync/layout-mode.js';
import { PointerController } from './input/pointer-controller.js';
import { KeyboardController } from './input/keyboard-controller.js';

const TELEMETRY_SYNC_INTERVAL_MS = 33; // ~30 Hz

function createPill(text, accent = false) {
  const pill = document.createElement('span');
  pill.className = accent ? 'pill pill-accent' : 'pill';
  pill.textContent = text;
  return pill;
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

function renderHeaderPills(state, syncTransport, windowRole) {
  const activeDivision = getActiveDivision(state);
  const refFreq = getRefFreq(state);
  const statusContainer = document.getElementById('core-status');
  if (statusContainer) {
    const modeLabel = windowRole.isPopout ? `Pop-out (${windowRole.screen.toUpperCase()})` : state.layout.mode;
    statusContainer.replaceChildren(
      createPill(`Sync: ${syncTransport}`, syncTransport === 'broadcast-channel'),
      createPill(modeLabel),
      createPill(`A4 = ${refFreq.toFixed(1)} Hz`),
      createPill(activeDivision.name),
      createPill(`schema v${SCHEMA_VERSION}`),
    );
  }
}

function initApp() {
  let state = createDefaultState();
  const windowRole = parseWindowRole(window.location.search);
  const syncChannel = new SyncChannel();
  const engine = new SynthEngine(state);

  const workspaceEl = document.getElementById('workspace');
  const spiralScreenEl = document.getElementById('spiral-screen');
  const dspScreenEl = document.getElementById('dsp-screen');
  const layoutControlsEl = document.getElementById('layout-controls');
  const popoutControlsEl = document.getElementById('popout-controls');
  const popoutBadgeEl = document.getElementById('popout-badge');
  const tabBarEl = document.getElementById('tab-bar');
  const btnOpenPopout = document.getElementById('btn-open-popout');
  const popoutHintEl = document.getElementById('popout-hint');
  const btnClosePopout = document.getElementById('btn-close-popout');

  const scopeCanvasEl = document.getElementById('pitch-scope-canvas');
  const scopeReadout = document.getElementById('scope-readout');
  const ctrlScopeRef = document.getElementById('ctrl-scope-ref');
  const btnScopeClear = document.getElementById('btn-scope-clear');

  const telemetryPills = document.getElementById('audio-telemetry');
  const btnEnable = document.getElementById('btn-audio-enable');
  const btnHoldA4 = document.getElementById('btn-hold-a4');
  const btnChord = document.getElementById('btn-play-chord');
  const btnGlide = document.getElementById('btn-glide-test');
  const btnPromptTest = document.getElementById('btn-prompt-test');
  const btnStopAll = document.getElementById('btn-stop-all');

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

  if (popoutBadgeEl && windowRole.isPopout) {
    popoutBadgeEl.textContent = windowRole.screen === 'spiral' ? 'Pop-out: Spirale' : 'Pop-out: Sound/DSP';
  }

  let radialNorm = 0.5;
  let rafId = null;
  let scopeTailUntilMs = 0;
  let lastTelemetrySyncMs = 0;
  let isApplyingRemoteState = false;
  let glideTimer = null;
  const heldPointers = new Set();

  const spiral = spiralCanvasEl ? new SpiralCanvas(spiralCanvasEl, { minOctave: 2, maxOctave: 6 }) : null;
  const scope = scopeCanvasEl ? new PitchScope(scopeCanvasEl, { windowMs: 4000 }) : null;
  let dspPanel = null;

  function syncScopeOptions() {
    scope?.setOptions({
      showReferenceLine: ctrlScopeRef ? ctrlScopeRef.checked : true,
      division: getActiveDivision(state),
      tuning: state.tuning,
      neutralityCents: state.training.neutralityCents,
    });
  }

  function syncSpiralControlsFromState() {
    if (ctrlDivision) {
      ctrlDivision.value = state.tuning.divisionId;
    }
    if (ctrlRadialTarget) {
      ctrlRadialTarget.value = state.input.radialTarget;
    }
    if (ctrlSnapEnabled) {
      ctrlSnapEnabled.checked = Boolean(state.input.snapEnabled);
    }
    if (ctrlSnapRadius) {
      ctrlSnapRadius.value = String(state.input.snapRadiusCents);
    }
    if (snapRadiusValue) {
      snapRadiusValue.textContent = `${state.input.snapRadiusCents}¢`;
    }
    if (ctrlTrailEnabled) {
      ctrlTrailEnabled.checked = Boolean(state.input.showSpiralTrail);
    }
  }

  function renderTelemetry(telemetryOverride = null) {
    const t = telemetryOverride ?? engine.getTelemetry();

    if (telemetryPills) {
      telemetryPills.replaceChildren(
        createPill(`Audio: ${t.contextState}`, t.contextState === 'running'),
        createPill(t.sampleRate ? `${t.sampleRate} Hz` : '— Hz'),
        createPill(`Stimmen: ${t.activeVoiceCount}`),
        createPill(`Auto-Gain: ${t.autoGainFactor.toFixed(2)}×`),
        createPill(`Limiter: ${t.limiterEnabled ? 'an' : 'bypass'}`),
      );
    }

    if (scopeReadout) {
      const readout = scope?.getLiveReadout(t) ?? null;
      const realText = readout ? `${readout.realHz.toFixed(2)} Hz` : '—';
      const refText = readout ? readout.refLabel : '—';
      const devText = readout ? `${readout.deviationCents >= 0 ? '+' : ''}${readout.deviationCents.toFixed(1)}¢` : '—';

      scopeReadout.replaceChildren();
      for (const [label, value] of [['Real', realText], ['Ziel', refText], ['Δ', devText]]) {
        const span = document.createElement('span');
        const strong = document.createElement('strong');
        strong.textContent = value;
        span.append(`${label}: `, strong);
        scopeReadout.appendChild(span);
      }
    }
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
      const nowMs = performance.now();
      const t = engine.getTelemetry();
      scope?.pushTelemetry(t, nowMs);
      renderTelemetry(t);

      if (nowMs - lastTelemetrySyncMs >= TELEMETRY_SYNC_INTERVAL_MS) {
        lastTelemetrySyncMs = nowMs;
        syncChannel.send('TELEMETRY', { telemetry: t });
      }

      const hasVoices = t.activeVoiceCount > 0 || engine.releasingVoices.size > 0;
      if (hasVoices) {
        scopeTailUntilMs = nowMs + 220;
      }

      if (hasVoices || nowMs < scopeTailUntilMs) {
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

  function resizeVisibleCanvases() {
    requestAnimationFrame(() => {
      if (spiralScreenEl && !spiralScreenEl.hidden) {
        spiral?.forceResize();
      }
      if (dspScreenEl && !dspScreenEl.hidden) {
        scope?.forceResize();
      }
    });
  }

  const layoutManager = new LayoutManager({
    workspaceEl,
    spiralScreenEl,
    dspScreenEl,
    layoutControlsEl,
    popoutControlsEl,
    tabBarEl,
    btnOpenPopout,
    popoutHintEl,
    btnClosePopout,
    windowRole,
    state,
    onLayoutChange: () => syncAll({ broadcast: true }),
    onVisibilityChange: () => resizeVisibleCanvases(),
  });

  function syncAll({ broadcast = true } = {}) {
    engine.syncState(state);
    spiral?.setState(state, getActiveDivision(state));
    syncSpiralControlsFromState();
    syncScopeOptions();
    renderHeaderPills(state, syncChannel.transport, windowRole);
    renderTelemetry();

    if (broadcast && !isApplyingRemoteState) {
      syncChannel.send('STATE_SYNC', state);
    }
  }

  if (dspScreenEl) {
    dspPanel = new DspPanel(dspScreenEl, state, {
      onChange: () => syncAll({ broadcast: true }),
    });
  }

  spiral?.setState(state, getActiveDivision(state));
  syncSpiralControlsFromState();
  syncScopeOptions();

  // Eingehende Synchronisations-Nachrichten verarbeiten
  syncChannel.subscribe((msg) => {
    if (msg.type === 'HELLO') {
      layoutManager.setPeerConnected(true);
      if (!windowRole.isPopout) {
        syncChannel.send('STATE_SYNC', state);
      }
      return;
    }

    if (msg.type === 'POPOUT_CLOSED') {
      layoutManager.setPeerConnected(false);
      return;
    }

    if (msg.type === 'STATE_SYNC' && msg.payload) {
      isApplyingRemoteState = true;
      try {
        const next = migrateState(msg.payload);
        // Layout-Modus des lokalen Fensters bei Pop-out-Kindfenster unangetastet lassen
        state = windowRole.isPopout ? { ...next, layout: state.layout } : next;
        dspPanel?.syncFromState(state);
        if (!windowRole.isPopout) {
          layoutManager.syncFromState(state);
        }
        syncAll({ broadcast: false });
      } finally {
        isApplyingRemoteState = false;
      }
      return;
    }

    if (msg.type === 'TELEMETRY' && msg.payload?.telemetry) {
      // Immer lokale Zeitbasis verwenden, da performance.now() pro Fenster bei 0 startet
      const localNowMs = performance.now();
      scope?.pushTelemetry(msg.payload.telemetry, localNowMs);
      renderTelemetry(msg.payload.telemetry);
      return;
    }

    if (msg.type === 'COMMAND' && msg.payload?.action === 'stopAll') {
      stopEverything({ broadcast: false });
    }
  });

  if (windowRole.isPopout) {
    syncChannel.send('HELLO', { screen: windowRole.screen });
    window.addEventListener('beforeunload', () => {
      syncChannel.send('POPOUT_CLOSED', { screen: windowRole.screen });
      syncChannel.destroy();
    });
  }

  function handleVoiceStart(ev) {
    const label = ev.nearest ? `${ev.nearest.label}${ev.nearest.octave}` : '';
    spiral?.setActiveVoice(ev.voiceId, { ...ev, label });
    updateSpiralHud(ev);

    void engine.ensureReady().then(() => {
      markAudioActiveButton();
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

  function stopEverything({ broadcast = true } = {}) {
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
    const t = engine.getTelemetry();
    renderTelemetry(t);
    if (broadcast) {
      syncChannel.send('TELEMETRY', { telemetry: t });
      syncChannel.send('COMMAND', { action: 'stopAll' });
    }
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
    },
    onPanic: () => stopEverything({ broadcast: true }),
  });

  // Scope-Steuerung
  ctrlScopeRef?.addEventListener('change', () => {
    syncScopeOptions();
  });
  btnScopeClear?.addEventListener('click', () => {
    scope?.clear();
    renderTelemetry();
  });

  // Spiral-Steuerleiste
  ctrlDivision?.addEventListener('change', () => {
    state.tuning.divisionId = ctrlDivision.value;
    syncAll({ broadcast: true });
  });
  ctrlRadialTarget?.addEventListener('change', () => {
    state.input.radialTarget = ctrlRadialTarget.value;
    syncAll({ broadcast: true });
  });
  ctrlSnapEnabled?.addEventListener('change', () => {
    state.input.snapEnabled = ctrlSnapEnabled.checked;
    syncAll({ broadcast: true });
  });
  ctrlSnapRadius?.addEventListener('input', () => {
    const val = Number(ctrlSnapRadius.value);
    state.input.snapRadiusCents = val;
    if (snapRadiusValue) {
      snapRadiusValue.textContent = `${val}¢`;
    }
    syncAll({ broadcast: true });
  });
  ctrlTrailEnabled?.addEventListener('change', () => {
    state.input.showSpiralTrail = ctrlTrailEnabled.checked;
    syncAll({ broadcast: true });
  });
  btnOctaveDown?.addEventListener('click', () => {
    keyboardCtrl.setOctave(keyboardCtrl.baseOctave - 1);
  });
  btnOctaveUp?.addEventListener('click', () => {
    keyboardCtrl.setOctave(keyboardCtrl.baseOctave + 1);
  });

  // Audition-Buttons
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
      const glideSec = Math.max(0.2, state.synth.answerProfile.glideSec);
      engine.noteMove(voiceId, 5500, { glideSec, radialNorm });
      scheduleTelemetryLoop();
      glideTimer = setTimeout(() => {
        engine.noteOff(voiceId);
        glideTimer = null;
        scheduleTelemetryLoop();
      }, Math.round(glideSec * 1000) + 550);
    }, 180);
  });

  btnPromptTest?.addEventListener('click', async () => {
    await engine.ensureReady();
    markAudioActiveButton();
    engine.playTimedNote(A4_ABS_CENTS, {
      durationSec: 0.7,
      role: 'prompt',
      radialNorm,
    });
    scheduleTelemetryLoop();
  });

  btnStopAll?.addEventListener('click', () => stopEverything({ broadcast: true }));

  renderHeaderPills(state, syncChannel.transport, windowRole);
  renderTelemetry();
}

initApp();
