import {
  A4_ABS_CENTS,
  OVERTONE_DIVISION_ID,
  PRESET_DIVISIONS,
  buildOvertoneNodes,
  centsToFrequency,
  findNearestNode,
  findNearestOvertoneNode,
  formatCentsAsNote,
  frequencyToCents,
} from './core/tuning.js';
import { SCHEMA_VERSION, migrateState } from './core/state.js';
import {
  clearPersistedState,
  loadPersistedState,
  resolveDivisionById,
  savePersistedState,
} from './storage/persistence.js';
import { SHARE_HASH_PREFIX, decodeSharePayload } from './storage/share-codec.js';
import { SynthEngine } from './audio/engine.js';
import { SpiralCanvas } from './ui/spiral-canvas.js';
import { PitchScope } from './ui/pitch-scope.js';
import { Oscilloscope, findRisingZeroCrossing } from './ui/oscilloscope.js';
import { DspPanel } from './ui/dsp-panel.js';
import { LayoutManager } from './ui/layout-manager.js';
import { TrainingPanel } from './ui/training-panel.js';
import { TuningPanel } from './ui/tuning-panel.js';
import { DataModal } from './ui/data-modal.js';
import { ShareModal } from './ui/share-modal.js';
import { HelixFullscreenController } from './ui/fullscreen-controller.js';
import { ExpressionPadsDock } from './ui/expression-pads.js';
import { TrainingSession } from './training/session.js';
import { applyTrainingPreset } from './training/presets.js';
import { buildWeaknessTrainingPatch } from './training/analytics.js';
import { SyncChannel } from './sync/channel.js';
import { parseWindowRole } from './sync/layout-mode.js';
import { PointerController } from './input/pointer-controller.js';
import { KeyboardController } from './input/keyboard-controller.js';
import { MidiController } from './input/midi-controller.js';

const TELEMETRY_SYNC_INTERVAL_MS = 33; // ~30 Hz
const CHORD_SETTLE_MS = 160;
const AUTOSAVE_DEBOUNCE_MS = 180;

function createPill(text, accent = false) {
  const pill = document.createElement('span');
  pill.className = accent ? 'pill pill-accent' : 'pill';
  pill.textContent = text;
  return pill;
}

function getActiveDivision(state) {
  if (state.tuning.divisionId === OVERTONE_DIVISION_ID) {
    return PRESET_DIVISIONS['12-tet'];
  }
  return resolveDivisionById(state.tuning.divisionId, state.tuning.customDivisions);
}

function getActiveOvertoneNodes(state) {
  if (state.tuning.divisionId !== OVERTONE_DIVISION_ID) {
    return null;
  }
  return buildOvertoneNodes({
    rootCents: state.tuning.overtoneRootCents,
    minPartial: state.tuning.overtoneMinPartial,
    maxPartial: state.tuning.overtoneMaxPartial,
    minCents: state.tuning.minCents,
    maxCents: state.tuning.maxCents,
  });
}

function syncOvertoneRangeToState(state) {
  const minP = Math.max(1, Math.round(state.tuning.overtoneMinPartial || 1));
  const maxP = Math.max(minP + 1, Math.round(state.tuning.overtoneMaxPartial || 16));
  const root = state.tuning.overtoneRootCents;
  const lo = root + 1200 * Math.log2(minP);
  const hi = Math.max(lo + 600, root + 1200 * Math.log2(maxP));
  state.tuning.overtoneMinPartial = minP;
  state.tuning.overtoneMaxPartial = maxP;
  state.tuning.minCents = Math.min(8400, Math.max(1200, lo));
  state.tuning.maxCents = Math.min(9600, Math.max(state.tuning.minCents + 600, hi));
}

function populateSemitoneSelect(selectEl, minOctave = 1, maxOctave = 7) {
  if (!selectEl) {
    return;
  }
  selectEl.replaceChildren();
  for (let oct = minOctave; oct <= maxOctave; oct += 1) {
    for (let s = 0; s < 12; s += 1) {
      const cents = oct * 1200 + s * 100;
      const opt = document.createElement('option');
      opt.value = String(cents);
      opt.textContent = formatCentsAsNote(cents);
      selectEl.appendChild(opt);
    }
  }
}

function selectClosestOption(selectEl, targetCents) {
  if (!selectEl || selectEl.options.length === 0) {
    return;
  }
  let bestVal = selectEl.options[0].value;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const opt of selectEl.options) {
    const diff = Math.abs(Number(opt.value) - targetCents);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestVal = opt.value;
    }
  }
  selectEl.value = bestVal;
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
    const divLabel = state.tuning.divisionId === OVERTONE_DIVISION_ID ? 'Naturtöne' : activeDivision.name;
    statusContainer.replaceChildren(
      createPill(`Sync: ${syncTransport}`, syncTransport === 'broadcast-channel'),
      createPill(modeLabel),
      createPill(`A4 = ${refFreq.toFixed(1)} Hz`),
      createPill(divLabel),
      createPill(`schema v${SCHEMA_VERSION}`),
    );
  }
}

function initApp() {
  const loaded = loadPersistedState();
  let state = loaded.state;
  const windowRole = parseWindowRole(window.location.search);
  const syncChannel = new SyncChannel();
  const engine = new SynthEngine(state);
  const session = new TrainingSession(state.training);
  session.hydrateHistory(state.results);

  const workspaceEl = document.getElementById('workspace');
  const spiralScreenEl = document.getElementById('spiral-screen');
  const dspScreenEl = document.getElementById('dsp-screen');
  const layoutControlsEl = document.getElementById('layout-controls');
  const popoutControlsEl = document.getElementById('popout-controls');
  const popoutBadgeEl = document.getElementById('popout-badge');
  const tabBarEl = document.getElementById('tab-bar');
  const sideTabBarEl = document.getElementById('side-tab-bar');
  const tuningPaneEl = document.getElementById('side-pane-tuning');
  const btnOpenPopout = document.getElementById('btn-open-popout');
  const popoutHintEl = document.getElementById('popout-hint');
  const btnClosePopout = document.getElementById('btn-close-popout');
  const btnOpenShareModal = document.getElementById('btn-open-share-modal');
  const shareModalEl = document.getElementById('share-modal');
  const btnOpenDataModal = document.getElementById('btn-open-data-modal');
  const dataModalEl = document.getElementById('data-modal');
  const spiralStageEl = document.getElementById('spiral-stage');
  const btnExitFullscreen = document.getElementById('btn-exit-fullscreen');

  const scopeCanvasEl = document.getElementById('pitch-scope-canvas');
  const scopeReadout = document.getElementById('scope-readout');
  const ctrlScopeRef = document.getElementById('ctrl-scope-ref');
  const btnScopeClear = document.getElementById('btn-scope-clear');
  const pitchScopeCardEl = document.getElementById('pitch-scope-card');
  const oscilloscopeCardEl = document.getElementById('oscilloscope-card');
  const oscilloscopeCanvasEl = document.getElementById('oscilloscope-canvas');
  const ctrlShowPitchScope = document.getElementById('ctrl-show-pitch-scope');
  const ctrlShowOscilloscope = document.getElementById('ctrl-show-oscilloscope');

  const telemetryPills = document.getElementById('audio-telemetry');
  const btnEnable = document.getElementById('btn-audio-enable');
  const btnHoldA4 = document.getElementById('btn-hold-a4');
  const btnChord = document.getElementById('btn-play-chord');
  const btnGlide = document.getElementById('btn-glide-test');
  const btnPromptTest = document.getElementById('btn-prompt-test');
  const btnStopAll = document.getElementById('btn-stop-all');

  const btnMidiEnable = document.getElementById('btn-midi-enable');
  const midiStatusEl = document.getElementById('midi-status');
  const ctrlMidiIn = document.getElementById('ctrl-midi-in');
  const ctrlMidiOut = document.getElementById('ctrl-midi-out');
  const ctrlMidiBendRange = document.getElementById('ctrl-midi-bend-range');

  const spiralCanvasEl = document.getElementById('spiral-canvas');
  const spiralHud = document.getElementById('spiral-hud');
  const ctrlDivision = document.getElementById('ctrl-division');
  const ctrlRadialTarget = document.getElementById('ctrl-radial-target');
  const ctrlRadialAmount = document.getElementById('ctrl-radial-amount');
  const radialAmountValue = document.getElementById('radial-amount-value');
  const ctrlSnapEnabled = document.getElementById('ctrl-snap-enabled');
  const looseSnapWrap = document.getElementById('loose-snap-wrap');
  const ctrlLooseSnap = document.getElementById('ctrl-loose-snap');
  const snapRadiusWrap = document.getElementById('snap-radius-wrap');
  const ctrlSnapRadius = document.getElementById('ctrl-snap-radius');
  const snapRadiusValue = document.getElementById('snap-radius-value');
  const ctrlTrailEnabled = document.getElementById('ctrl-trail-enabled');

  const ctrlRangeUnit = document.getElementById('ctrl-range-unit');
  const rangeMinNoteWrap = document.getElementById('range-min-note-wrap');
  const rangeMaxNoteWrap = document.getElementById('range-max-note-wrap');
  const rangeMinHzWrap = document.getElementById('range-min-hz-wrap');
  const rangeMaxHzWrap = document.getElementById('range-max-hz-wrap');
  const ctrlMinNote = document.getElementById('ctrl-min-note');
  const ctrlMaxNote = document.getElementById('ctrl-max-note');
  const ctrlMinHz = document.getElementById('ctrl-min-hz');
  const ctrlMaxHz = document.getElementById('ctrl-max-hz');
  const btnTurnsDown = document.getElementById('btn-turns-down');
  const btnTurnsUp = document.getElementById('btn-turns-up');
  const turnsLabel = document.getElementById('turns-label');
  const ctrlStartAngleQuick = document.getElementById('ctrl-start-angle-quick');
  const btnOpenHelices = document.getElementById('btn-open-helices');
  const btnTogglePadsBar = document.getElementById('btn-toggle-pads-bar');
  const expressionPadsBarEl = document.getElementById('expression-pads-bar');
  const expressionPadsDockEl = document.getElementById('expression-pads-dock');

  const overtoneBar = document.getElementById('overtone-bar');
  const ctrlOvertoneRoot = document.getElementById('ctrl-overtone-root');
  const ctrlOvertoneMin = document.getElementById('ctrl-overtone-min');
  const ctrlOvertoneMax = document.getElementById('ctrl-overtone-max');
  const ctrlBendUp = document.getElementById('ctrl-bend-up');
  const bendUpValue = document.getElementById('bend-up-value');
  const ctrlBendDown = document.getElementById('ctrl-bend-down');
  const bendDownValue = document.getElementById('bend-down-value');
  const overtoneInfo = document.getElementById('overtone-info');

  populateSemitoneSelect(ctrlMinNote, 1, 7);
  populateSemitoneSelect(ctrlMaxNote, 1, 8);
  populateSemitoneSelect(ctrlOvertoneRoot, 1, 5);

  if (popoutBadgeEl && windowRole.isPopout) {
    popoutBadgeEl.textContent = windowRole.screen === 'spiral' ? 'Pop-out: Spirale' : 'Pop-out: Sound/DSP';
  }

  let radialNorm = 0.5;
  let rafId = null;
  let scopeTailUntilMs = 0;
  let lastTelemetrySyncMs = 0;
  let isApplyingRemoteState = false;
  let glideTimer = null;
  let chordCommitTimer = null;
  let sequenceNextTimer = null;
  let autoAdvanceTimer = null;
  let saveTimer = null;
  let lastFeedback = { text: '', tone: 'neutral' };
  const heldPointers = new Set();
  const heldTrainingVoices = new Map();

  const spiral = spiralCanvasEl
    ? new SpiralCanvas(spiralCanvasEl, { minCents: state.tuning.minCents, maxCents: state.tuning.maxCents })
    : null;
  const scope = scopeCanvasEl ? new PitchScope(scopeCanvasEl, { windowMs: 4000 }) : null;
  const oscilloscope = oscilloscopeCanvasEl ? new Oscilloscope(oscilloscopeCanvasEl) : null;
  let dspPanel = null;
  let trainingPanel = null;
  let tuningPanel = null;
  let dataModal = null;
  let shareModal = null;
  let expressionPadsDock = null;

  function schedulePersist(immediate = false) {
    if (windowRole.isPopout) {
      return;
    }
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (immediate) {
      savePersistedState(state);
      return;
    }
    saveTimer = setTimeout(() => {
      saveTimer = null;
      savePersistedState(state);
    }, AUTOSAVE_DEBOUNCE_MS);
  }

  function populateDivisionSelect() {
    if (!ctrlDivision) {
      return;
    }
    ctrlDivision.replaceChildren();
    for (const preset of Object.values(PRESET_DIVISIONS)) {
      const opt = document.createElement('option');
      opt.value = preset.id;
      opt.textContent = preset.name;
      ctrlDivision.appendChild(opt);
    }

    const custom = Array.isArray(state.tuning.customDivisions) ? state.tuning.customDivisions : [];
    if (custom.length > 0) {
      const group = document.createElement('optgroup');
      group.label = 'Eigene Teilungen';
      for (const div of custom) {
        const opt = document.createElement('option');
        opt.value = div.id;
        opt.textContent = div.name;
        group.appendChild(opt);
      }
      ctrlDivision.appendChild(group);
    }

    const otOpt = document.createElement('option');
    otOpt.value = OVERTONE_DIVISION_ID;
    otOpt.textContent = 'Naturtöne (Obertöne)';
    ctrlDivision.appendChild(otOpt);

    if (state.tuning.divisionId === OVERTONE_DIVISION_ID) {
      ctrlDivision.value = OVERTONE_DIVISION_ID;
    } else {
      const activeDiv = getActiveDivision(state);
      state.tuning.divisionId = activeDiv.id;
      ctrlDivision.value = activeDiv.id;
    }
  }

  function clearChordCommitTimer() {
    if (chordCommitTimer !== null) {
      clearTimeout(chordCommitTimer);
      chordCommitTimer = null;
    }
  }

  function clearSequenceNextTimer() {
    if (sequenceNextTimer !== null) {
      clearTimeout(sequenceNextTimer);
      sequenceNextTimer = null;
    }
  }

  function clearAutoAdvanceTimer() {
    if (autoAdvanceTimer !== null) {
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = null;
    }
  }

  function syncSessionHelixContext() {
    session.setHelixContext({
      minCents: state.tuning.minCents,
      maxCents: state.tuning.maxCents,
      overtoneNodes: getActiveOvertoneNodes(state),
    });
  }

  function syncScopeOptions() {
    const prompt = session.getCurrentPrompt();
    const showSolvedTarget = prompt.active && (prompt.status === 'solved' || prompt.status === 'revealed') && prompt.revealedNodes.length > 0;
    const explicitReferenceCents = showSolvedTarget
      ? prompt.revealedNodes[prompt.revealedNodes.length - 1]
      : (prompt.active && prompt.mode === 'relative' ? prompt.highlightedNodes[0] ?? null : null);

    scope?.setOptions({
      showReferenceLine: ctrlScopeRef ? ctrlScopeRef.checked : true,
      explicitReferenceCents,
      division: getActiveDivision(state),
      tuning: state.tuning,
      neutralityCents: prompt.active ? prompt.effectiveNeutralityCents : state.training.neutralityCents,
    });
  }

  function applyTrainingVisuals() {
    const prompt = session.getCurrentPrompt();
    if (!prompt.active) {
      spiral?.setTargetNodes([]);
      spiral?.setRevealedNodes([]);
      spiral?.setAnchorNode(null);
      syncScopeOptions();
      return;
    }

    spiral?.setTargetNodes(prompt.highlightedNodes);
    spiral?.setRevealedNodes(prompt.revealedNodes);
    spiral?.setAnchorNode(prompt.anchorCents);
    trainingPanel?.renderFeedback({
      prompt,
      feedbackText: lastFeedback.text,
      tone: lastFeedback.tone,
      stats: session.getStats(),
    });
    syncScopeOptions();
  }

  function playSequenceNotes(notes) {
    const stepSec = 60 / Math.max(40, Math.min(240, Number(state.training.sequenceTempoBpm) || 110));
    const durationSec = Math.min(0.65, stepSec * 0.82);
    void engine.ensureReady().then(() => {
      markAudioActiveButton();
      notes.forEach((cents, idx) => {
        engine.playTimedNote(cents, {
          durationSec,
          delaySec: idx * stepSec,
          role: 'prompt',
          radialNorm: 0.5,
        });
      });
      scheduleTelemetryLoop();
    }).catch((err) => {
      console.error('Sequenz konnte nicht abgespielt werden:', err);
    });
  }

  function playCurrentPrompt() {
    const prompt = session.getCurrentPrompt();
    if (!prompt.active || prompt.promptNotes.length === 0) {
      return;
    }

    if (prompt.mode === 'sequence') {
      const notes = prompt.infinite && Number.isFinite(prompt.targetCents)
        ? [prompt.targetCents]
        : prompt.promptNotes;
      playSequenceNotes(notes);
      return;
    }

    const playSimultaneously = (prompt.mode === 'chord' && prompt.chordPlayback === 'simultaneous')
      || (prompt.mode === 'interval' && prompt.intervalPlayback === 'simultaneous');

    void engine.ensureReady().then(() => {
      markAudioActiveButton();
      if (playSimultaneously) {
        engine.playTimedChord(prompt.promptNotes, {
          durationSec: 0.95,
          role: 'prompt',
          radialNorm: 0.5,
        });
      } else {
        prompt.promptNotes.forEach((cents, idx) => {
          engine.playTimedNote(cents, {
            durationSec: 0.5,
            delaySec: idx * 0.45,
            role: 'prompt',
            radialNorm: 0.5,
          });
        });
      }
      scheduleTelemetryLoop();
    }).catch((err) => {
      console.error('Vorgabe konnte nicht abgespielt werden:', err);
    });
  }

  function playBaseToneWithPenalty() {
    const res = session.requestBaseToneReplay();
    if (!res.active) {
      return;
    }
    const penaltyStr = res.penaltyApplied > 0 ? ` (−${res.penaltyApplied.toFixed(2)} Punkt)` : '';
    lastFeedback = {
      text: `Basiston + Zielton abgespielt${penaltyStr} — jetzt den Zielton spielen.`,
      tone: 'info',
    };
    applyTrainingVisuals();
    playSequenceNotes(res.notes);
  }

  function formatTrainingOutcome(result) {
    const scoreStr = Number.isFinite(result.score) ? `${result.score >= 0 ? '+' : ''}${result.score.toFixed(2)}` : '';
    const errStr = Number.isFinite(result.absErrorCents) ? ` (Δ ${result.absErrorCents.toFixed(1)}¢)` : '';
    const penaltyStr = result.penaltyApplied > 0 ? ` [Strafe −${result.penaltyApplied.toFixed(2)}]` : '';
    const detail = result.prompt?.detail ? ` — ${result.prompt.detail}` : '';
    const solvedDetail = result.solvedDetail ? ` — ${result.solvedDetail}` : '';

    switch (result.outcome) {
      case 'anchor':
        return { text: 'Anker gesetzt — jetzt Zielton (Delta) spielen.', tone: 'info' };
      case 'collecting':
        return {
          text: `Akkord-Töne: ${result.collectedCount}/${result.expectedVoiceCount} gesetzt`,
          tone: 'info',
        };
      case 'sequence_step':
        return {
          text: `Treffer! Score ${scoreStr}${errStr}${penaltyStr}${solvedDetail} — weiter mit dem nächsten Ton.`,
          tone: 'hit',
        };
      case 'hit':
        return {
          text: `Gelöst! Score ${scoreStr}${errStr}${penaltyStr}${detail}`,
          tone: 'hit',
        };
      case 'retry':
        return {
          text: `Knapp daneben (${scoreStr}${errStr}${penaltyStr}) — noch ${result.retriesLeft + 1} Versuch(e).`,
          tone: 'retry',
        };
      case 'revealed':
        return {
          text: `Lösung angezeigt (grüne Ringe). Score ${scoreStr}${errStr}${penaltyStr}${detail}`,
          tone: 'miss',
        };
      case 'repeat':
        return {
          text: `Wiederholung (${scoreStr}${errStr}${penaltyStr}) — versuche es noch einmal.`,
          tone: 'retry',
        };
      case 'adaptive':
        return {
          text: `Adaptiv (${scoreStr}${errStr}${penaltyStr}) — Toleranz erhöht auf ${result.newNeutralityCents}¢.`,
          tone: 'retry',
        };
      default:
        return { text: '', tone: 'neutral' };
    }
  }

  function handleTrainingResult(result) {
    if (!result || result.outcome === 'ignored') {
      return;
    }

    lastFeedback = formatTrainingOutcome(result);
    state.results = session.getStats().history;
    applyTrainingVisuals();
    dataModal?.syncFromState(state);

    if (result.outcome === 'sequence_step' && Array.isArray(result.nextPlayNotes) && result.nextPlayNotes.length > 0) {
      clearSequenceNextTimer();
      const delayMs = Math.round(60000 / Math.max(40, Math.min(240, Number(state.training.sequenceTempoBpm) || 110)));
      sequenceNextTimer = setTimeout(() => {
        sequenceNextTimer = null;
        playSequenceNotes(result.nextPlayNotes);
      }, delayMs);
    }

    if (result.outcome === 'hit' && state.training.autoAdvanceOnHit && state.training.mode !== 'free') {
      clearAutoAdvanceTimer();
      const delayMs = Math.max(250, Math.min(3000, Number(state.training.autoAdvanceDelayMs) || 900));
      autoAdvanceTimer = setTimeout(() => {
        autoAdvanceTimer = null;
        if (state.training.mode === 'free') {
          return;
        }
        clearChordCommitTimer();
        clearSequenceNextTimer();
        heldTrainingVoices.clear();
        lastFeedback = { text: '', tone: 'neutral' };
        syncSessionHelixContext();
        session.nextTask(getActiveDivision(state));
        applyTrainingVisuals();
        playCurrentPrompt();
      }, delayMs);
    }

    if (result.outcome === 'hit' || result.outcome === 'revealed' || result.outcome === 'repeat' || result.outcome === 'adaptive') {
      trainingPanel?.renderAnalytics(state.results);
      syncAll({ broadcast: true, persist: true });
    }
  }

  function startTrainingMode(mode, { playPrompt = true } = {}) {
    clearChordCommitTimer();
    clearSequenceNextTimer();
    clearAutoAdvanceTimer();
    heldTrainingVoices.clear();
    lastFeedback = { text: '', tone: 'neutral' };
    if (mode !== 'free' && !windowRole.isPopout && state.layout.mode === 'split') {
      layoutManager.setSideTab('training', { emit: false });
    }
    syncSessionHelixContext();
    session.updateConfig(state.training);
    session.start(mode, getActiveDivision(state));
    trainingPanel?.syncHelixOptions(state, getActiveDivision(state), getActiveOvertoneNodes(state));
    applyTrainingVisuals();
    syncAll({ broadcast: true, persist: true });
    if (playPrompt && mode !== 'free') {
      playCurrentPrompt();
    }
  }

  function syncSpiralControlsFromState() {
    populateDivisionSelect();
    if (ctrlRadialTarget) {
      ctrlRadialTarget.value = state.input.radialTarget;
    }
    if (ctrlRadialAmount) {
      ctrlRadialAmount.value = String(Math.round((state.input.radialAmount ?? 0.5) * 100));
    }
    if (radialAmountValue) {
      radialAmountValue.textContent = `${Math.round((state.input.radialAmount ?? 0.5) * 100)} %`;
    }
    const isOvertone = state.tuning.divisionId === OVERTONE_DIVISION_ID;
    if (ctrlSnapEnabled) {
      ctrlSnapEnabled.checked = Boolean(state.input.snapEnabled);
    }
    if (looseSnapWrap) {
      looseSnapWrap.hidden = isOvertone;
    }
    if (ctrlLooseSnap) {
      ctrlLooseSnap.checked = Boolean(state.input.looseSnap);
      ctrlLooseSnap.disabled = !state.input.snapEnabled;
    }
    if (snapRadiusWrap) {
      snapRadiusWrap.hidden = isOvertone;
    }
    if (ctrlSnapRadius) {
      ctrlSnapRadius.value = String(state.input.snapRadiusCents);
      ctrlSnapRadius.disabled = !state.input.snapEnabled;
    }
    if (snapRadiusValue) {
      snapRadiusValue.textContent = `${state.input.snapRadiusCents}¢`;
    }
    if (ctrlTrailEnabled) {
      ctrlTrailEnabled.checked = Boolean(state.input.showSpiralTrail);
    }

    const isHz = state.tuning.rangeUnit === 'hz';
    if (ctrlRangeUnit) {
      ctrlRangeUnit.value = state.tuning.rangeUnit;
    }
    if (rangeMinNoteWrap) {
      rangeMinNoteWrap.hidden = isHz;
    }
    if (rangeMaxNoteWrap) {
      rangeMaxNoteWrap.hidden = isHz;
    }
    if (rangeMinHzWrap) {
      rangeMinHzWrap.hidden = !isHz;
    }
    if (rangeMaxHzWrap) {
      rangeMaxHzWrap.hidden = !isHz;
    }
    selectClosestOption(ctrlMinNote, state.tuning.minCents);
    selectClosestOption(ctrlMaxNote, state.tuning.maxCents);
    if (ctrlMinHz && document.activeElement !== ctrlMinHz) {
      ctrlMinHz.value = centsToFrequency(state.tuning.minCents, state.tuning).toFixed(1);
    }
    if (ctrlMaxHz && document.activeElement !== ctrlMaxHz) {
      ctrlMaxHz.value = centsToFrequency(state.tuning.maxCents, state.tuning).toFixed(1);
    }
    if (turnsLabel) {
      const turns = ((state.tuning.maxCents - state.tuning.minCents) / 1200) * state.tuning.turnsPerOctave;
      turnsLabel.textContent = `${turns.toFixed(1)} Dreh.`;
    }
    if (ctrlStartAngleQuick && document.activeElement !== ctrlStartAngleQuick) {
      ctrlStartAngleQuick.value = String(Math.round(state.tuning.startAngleDeg ?? 0));
    }
    if (btnOpenHelices) {
      const count = 1 + (Array.isArray(state.tuning.extraHelices) ? state.tuning.extraHelices.length : 0);
      btnOpenHelices.textContent = `Helixen (${count})`;
    }
    if (btnTogglePadsBar) {
      const padCount = Array.isArray(state.input.expressionPads) ? state.input.expressionPads.length : 0;
      btnTogglePadsBar.textContent = `Pads (${padCount})`;
      btnTogglePadsBar.classList.toggle('is-active', padCount > 0 || Boolean(expressionPadsDock?.isConfigBarOpen));
      btnTogglePadsBar.setAttribute('aria-expanded', expressionPadsDock?.isConfigBarOpen ? 'true' : 'false');
    }

    if (overtoneBar) {
      overtoneBar.hidden = !isOvertone;
    }
    selectClosestOption(ctrlOvertoneRoot, state.tuning.overtoneRootCents);
    if (ctrlOvertoneMin && document.activeElement !== ctrlOvertoneMin) {
      ctrlOvertoneMin.value = String(state.tuning.overtoneMinPartial);
    }
    if (ctrlOvertoneMax && document.activeElement !== ctrlOvertoneMax) {
      ctrlOvertoneMax.value = String(state.tuning.overtoneMaxPartial);
    }
    if (ctrlBendUp) {
      ctrlBendUp.value = String(Math.round((state.input.overtoneBendRatioUp ?? 0.45) * 100));
      ctrlBendUp.disabled = !state.input.snapEnabled;
    }
    if (bendUpValue) {
      bendUpValue.textContent = `${Math.round((state.input.overtoneBendRatioUp ?? 0.45) * 100)} %`;
    }
    if (ctrlBendDown) {
      ctrlBendDown.value = String(Math.round((state.input.overtoneBendRatioDown ?? 0.35) * 100));
      ctrlBendDown.disabled = !state.input.snapEnabled;
    }
    if (bendDownValue) {
      bendDownValue.textContent = `${Math.round((state.input.overtoneBendRatioDown ?? 0.35) * 100)} %`;
    }
    if (overtoneInfo) {
      const rootHz = centsToFrequency(state.tuning.overtoneRootCents, state.tuning);
      overtoneInfo.textContent = `f₀ = ${rootHz.toFixed(1)} Hz (${formatCentsAsNote(state.tuning.overtoneRootCents)})`;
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
    const overtoneNodes = getActiveOvertoneNodes(state);
    const nearest = voiceEvent.nearest ?? (
      overtoneNodes
        ? findNearestOvertoneNode(voiceEvent.outputCents, overtoneNodes)
        : findNearestNode(voiceEvent.outputCents, getActiveDivision(state))
    );
    const delta = voiceEvent.rawCents - nearest.nodeCents;
    const deltaStr = `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}¢`;
    const snapStr = voiceEvent.snapped ? 'Snap' : 'Frei';
    const radialPct = Math.round((voiceEvent.radialNorm ?? radialNorm) * 100);
    const toneName = overtoneNodes ? nearest.label : `${nearest.label}${nearest.octave}`;

    spiralHud.replaceChildren();
    const parts = [
      ['Ton', toneName],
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

  function syncScopeVisibility() {
    const showPitch = state.input.showPitchScope !== false;
    const showOsc = state.input.showOscilloscope !== false;
    if (ctrlShowPitchScope) {
      ctrlShowPitchScope.checked = showPitch;
    }
    if (ctrlShowOscilloscope) {
      ctrlShowOscilloscope.checked = showOsc;
    }
    if (pitchScopeCardEl) {
      pitchScopeCardEl.hidden = !showPitch;
    }
    if (oscilloscopeCardEl) {
      oscilloscopeCardEl.hidden = !showOsc;
    }
  }

  function scheduleTelemetryLoop() {
    if (rafId !== null) {
      return;
    }
    const tick = () => {
      const nowMs = performance.now();
      const t = engine.getTelemetry();
      const showPitch = state.input.showPitchScope !== false;
      const showOsc = state.input.showOscilloscope !== false;
      if (showPitch) {
        scope?.pushTelemetry(t, nowMs);
      }
      const waveform = showOsc ? engine.getWaveformSnapshot() : null;
      if (showOsc) {
        oscilloscope?.render(waveform);
      }
      renderTelemetry(t);

      if (nowMs - lastTelemetrySyncMs >= TELEMETRY_SYNC_INTERVAL_MS) {
        lastTelemetrySyncMs = nowMs;
        let waveformSlice = null;
        if (showOsc && waveform && waveform.length >= 256) {
          const start = findRisingZeroCrossing(waveform);
          const count = Math.min(256, waveform.length - start);
          waveformSlice = Array.from(waveform.subarray(start, start + count), (v) => Math.round(v * 1000) / 1000);
        }
        syncChannel.send('TELEMETRY', { telemetry: t, waveform: waveformSlice });
      }

      const hasVoices = t.activeVoiceCount > 0 || engine.releasingVoices.size > 0 || engine.isPreviewing;
      if (hasVoices) {
        scopeTailUntilMs = nowMs + 220;
      }

      if (hasVoices || nowMs < scopeTailUntilMs) {
        rafId = requestAnimationFrame(tick);
      } else {
        if (showOsc) {
          oscilloscope?.render(null);
        }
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

  let lastWorkspaceMode = null;
  let lastSpiralVisible = null;
  function resizeVisibleCanvases(resolved = null) {
    const modeChanged = resolved
      ? (resolved.workspaceMode !== lastWorkspaceMode || resolved.showSpiral !== lastSpiralVisible)
      : true;
    if (resolved) {
      lastWorkspaceMode = resolved.workspaceMode;
      lastSpiralVisible = resolved.showSpiral;
    }
    requestAnimationFrame(() => {
      if (modeChanged && spiralScreenEl && !spiralScreenEl.hidden) {
        spiral?.forceResize();
      }
      if (dspScreenEl && !dspScreenEl.hidden && state.layout.sideTab === 'dsp') {
        if (pitchScopeCardEl && !pitchScopeCardEl.hidden) {
          scope?.forceResize();
        }
        if (oscilloscopeCardEl && !oscilloscopeCardEl.hidden) {
          oscilloscope?.forceResize();
        }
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
    sideTabBarEl,
    btnOpenPopout,
    popoutHintEl,
    btnClosePopout,
    windowRole,
    state,
    onLayoutChange: () => syncAll({ broadcast: true, persist: true }),
    onVisibilityChange: (resolved) => resizeVisibleCanvases(resolved),
  });

  function syncAll({ broadcast = true, persist = true, immediatePersist = false } = {}) {
    engine.syncState(state);
    spiral?.setState(state, getActiveDivision(state));
    syncSpiralControlsFromState();
    syncSessionHelixContext();
    trainingPanel?.syncHelixOptions(state, getActiveDivision(state), getActiveOvertoneNodes(state));
    trainingPanel?.renderAnalytics(state.results);
    tuningPanel?.syncFromState(state);
    expressionPadsDock?.syncFromState(state);
    syncScopeVisibility();
    syncScopeOptions();
    renderHeaderPills(state, syncChannel.transport, windowRole);
    renderTelemetry();
    dataModal?.syncFromState(state);

    if (persist && !isApplyingRemoteState) {
      schedulePersist(immediatePersist);
    }
    if (broadcast && !isApplyingRemoteState) {
      syncChannel.send('STATE_SYNC', state);
    }
  }

  function applyFullState(nextState, { broadcast = true, immediatePersist = true } = {}) {
    clearSequenceNextTimer();
    clearAutoAdvanceTimer();
    state = migrateState(nextState);
    dspPanel?.syncFromState(state);
    trainingPanel?.syncFromState(state);
    tuningPanel?.syncFromState(state);
    expressionPadsDock?.syncFromState(state);
    syncSessionHelixContext();
    session.updateConfig(state.training);
    session.hydrateHistory(state.results);
    if (!windowRole.isPopout) {
      layoutManager.syncFromState(state);
    }
    if (state.training.mode !== 'free') {
      session.start(state.training.mode, getActiveDivision(state));
    } else {
      session.stop();
    }
    lastFeedback = { text: '', tone: 'neutral' };
    applyTrainingVisuals();
    trainingPanel?.renderAnalytics(state.results);
    syncAll({ broadcast, persist: true, immediatePersist });
  }

  if (dspScreenEl) {
    dspPanel = new DspPanel(dspScreenEl, state, {
      onChange: () => syncAll({ broadcast: true, persist: true }),
      onSampleChange: async (sampleId) => {
        dspPanel?.setSampleStatus('Lade Sample…');
        try {
          const entry = await engine.ensureSampleLoaded(sampleId);
          dspPanel?.setSampleStatus(entry ? `Bereit: ${entry.name}` : 'Bitte eigenes Sample laden');
        } catch (err) {
          dspPanel?.setSampleStatus(`Fehler: ${err?.message ?? 'Sample nicht ladbar'}`);
        }
      },
      onPreviewSample: async (sampleId) => {
        dspPanel?.setSampleStatus('Lade Original-Sample…');
        try {
          const entry = await engine.previewRawSample(sampleId);
          markAudioActiveButton();
          dspPanel?.setSampleStatus(entry ? `Original: ${entry.name}` : 'Bitte zuerst ein Sample laden');
          scheduleTelemetryLoop();
        } catch (err) {
          dspPanel?.setSampleStatus(`Fehler: ${err?.message ?? 'Sample nicht abspielbar'}`);
        }
      },
      onUploadSample: async (file) => {
        dspPanel?.setSampleStatus('Dekodiere Sample…');
        try {
          const entry = await engine.loadCustomSample(file);
          dspPanel?.setSampleStatus(`Geladen: ${entry.name}`);
        } catch (err) {
          dspPanel?.setSampleStatus(`Fehler: ${err?.message ?? 'Audiodatei ungültig'}`);
          throw err;
        }
      },
    });
  }

  if (workspaceEl) {
    trainingPanel = new TrainingPanel(workspaceEl, state, {
      onModeChange: (mode) => startTrainingMode(mode, { playPrompt: true }),
      onConfigChange: (_nextState, { regenerate = false } = {}) => {
        syncSessionHelixContext();
        session.updateConfig(state.training);
        if (regenerate && state.training.mode !== 'free') {
          clearChordCommitTimer();
          clearSequenceNextTimer();
          clearAutoAdvanceTimer();
          heldTrainingVoices.clear();
          lastFeedback = { text: '', tone: 'neutral' };
          session.nextTask(getActiveDivision(state));
        }
        applyTrainingVisuals();
        syncAll({ broadcast: true, persist: true });
      },
      onReplay: () => playCurrentPrompt(),
      onReplayBase: () => playBaseToneWithPenalty(),
      onNext: () => {
        clearChordCommitTimer();
        clearSequenceNextTimer();
        clearAutoAdvanceTimer();
        heldTrainingVoices.clear();
        lastFeedback = { text: '', tone: 'neutral' };
        syncSessionHelixContext();
        session.nextTask(getActiveDivision(state));
        applyTrainingVisuals();
        playCurrentPrompt();
      },
      onResetAnchor: () => {
        clearChordCommitTimer();
        heldTrainingVoices.clear();
        session.resetAnchor();
        lastFeedback = { text: 'Anker zurückgesetzt.', tone: 'info' };
        applyTrainingVisuals();
      },
      onResetStats: () => {
        session.resetStats();
        state.results = [];
        lastFeedback = { text: 'Statistik zurückgesetzt.', tone: 'info' };
        applyTrainingVisuals();
        trainingPanel?.renderAnalytics(state.results);
        syncAll({ broadcast: true, persist: true, immediatePersist: true });
      },
      onOpenSettingsTab: () => {
        layoutManager.setSideTab('training', { emit: true, revealSide: true });
      },
      onApplyTrainingPreset: (presetId) => {
        const { applied, preset } = applyTrainingPreset(state, presetId);
        if (!applied) {
          return;
        }
        clearChordCommitTimer();
        clearSequenceNextTimer();
        clearAutoAdvanceTimer();
        heldTrainingVoices.clear();
        state = migrateState(state);
        dspPanel?.syncFromState(state);
        trainingPanel?.syncFromState(state);
        tuningPanel?.syncFromState(state);
        syncSessionHelixContext();
        session.updateConfig(state.training);
        session.start(state.training.mode, getActiveDivision(state));
        lastFeedback = { text: `Preset "${preset.name}" geladen.`, tone: 'info' };
        applyTrainingVisuals();
        syncAll({ broadcast: true, persist: true, immediatePersist: true });
        if (state.training.mode !== 'free') {
          playCurrentPrompt();
        }
      },
      onPracticeWeakness: (items) => {
        const patch = buildWeaknessTrainingPatch(items, state.training.mode !== 'free' ? state.training.mode : 'interval');
        const { label, ...trainingPatch } = patch;
        Object.assign(state.training, trainingPatch);
        clearChordCommitTimer();
        clearSequenceNextTimer();
        clearAutoAdvanceTimer();
        heldTrainingVoices.clear();
        trainingPanel?.syncFromState(state);
        syncSessionHelixContext();
        session.updateConfig(state.training);
        session.start(state.training.mode, getActiveDivision(state));
        lastFeedback = { text: label, tone: 'info' };
        applyTrainingVisuals();
        syncAll({ broadcast: true, persist: true, immediatePersist: true });
        if (state.training.mode !== 'free') {
          playCurrentPrompt();
        }
      },
    });
  }

  if (tuningPaneEl) {
    tuningPanel = new TuningPanel(tuningPaneEl, state, {
      onSaveCustomDivision: (division) => {
        const list = Array.isArray(state.tuning.customDivisions) ? state.tuning.customDivisions : [];
        const existingIdx = list.findIndex((item) => item.id === division.id);
        if (existingIdx >= 0) {
          list[existingIdx] = division;
        } else {
          list.push(division);
        }
        state.tuning.customDivisions = list;
        state.tuning.divisionId = division.id;
        syncSessionHelixContext();
        if (state.training.mode !== 'free') {
          session.nextTask(getActiveDivision(state));
          applyTrainingVisuals();
        }
        syncAll({ broadcast: true, persist: true, immediatePersist: true });
      },
      onActivateDivision: (divisionId) => {
        state.tuning.divisionId = divisionId;
        if (state.tuning.divisionId === OVERTONE_DIVISION_ID) {
          syncOvertoneRangeToState(state);
        }
        syncSessionHelixContext();
        if (state.training.mode !== 'free') {
          session.nextTask(getActiveDivision(state));
          applyTrainingVisuals();
        }
        syncAll({ broadcast: true, persist: true, immediatePersist: true });
      },
      onDeleteCustomDivision: (divisionId) => {
        state.tuning.customDivisions = (state.tuning.customDivisions ?? []).filter((d) => d.id !== divisionId);
        if (state.tuning.divisionId === divisionId) {
          state.tuning.divisionId = '12-tet';
          syncSessionHelixContext();
          if (state.training.mode !== 'free') {
            session.nextTask(getActiveDivision(state));
            applyTrainingVisuals();
          }
        }
        syncAll({ broadcast: true, persist: true, immediatePersist: true });
      },
      onApplyKbm: (kbm) => {
        if (kbm && Number.isFinite(kbm.derivedA4Hz)) {
          state.tuning.a4Hz = Math.min(500, Math.max(380, Math.round(kbm.derivedA4Hz * 100) / 100));
          dspPanel?.syncFromState(state);
          syncAll({ broadcast: true, persist: true, immediatePersist: true });
        }
      },
      onHelicesChange: () => {
        syncAll({ broadcast: true, persist: true });
      },
    });
  }

  if (dataModalEl) {
    dataModal = new DataModal(dataModalEl, state, {
      onImportState: (importedState) => {
        applyFullState(importedState, { broadcast: true, immediatePersist: true });
      },
      onClearHistory: () => {
        session.resetStats();
        state.results = [];
        applyTrainingVisuals();
        trainingPanel?.renderAnalytics(state.results);
        syncAll({ broadcast: true, persist: true, immediatePersist: true });
      },
      onResetAll: () => {
        const fresh = clearPersistedState();
        applyFullState(fresh, { broadcast: true, immediatePersist: true });
      },
    });
  }

  btnOpenDataModal?.addEventListener('click', () => {
    dataModal?.open();
  });

  if (shareModalEl) {
    shareModal = new ShareModal(shareModalEl, {
      getState: () => state,
      onImportState: (sharedState) => {
        applyFullState(sharedState, { broadcast: true, immediatePersist: true });
      },
    });
  }

  btnOpenShareModal?.addEventListener('click', () => {
    shareModal?.open();
  });

  const fullscreenCtrl = new HelixFullscreenController({
    targetEl: spiralStageEl,
    exitBtnEl: btnExitFullscreen,
    onChange: () => {
      requestAnimationFrame(() => spiral?.forceResize());
    },
  });

  function tryImportFromHash() {
    const hash = window.location.hash;
    if (!hash || !hash.startsWith(SHARE_HASH_PREFIX)) {
      return;
    }
    try {
      const decoded = decodeSharePayload(hash, { currentResults: state.results });
      applyFullState(decoded.state, { broadcast: true, immediatePersist: true });
      if (spiralHud) {
        spiralHud.textContent = `Geteilte Konfiguration geladen (${decoded.summary}).`;
      }
    } catch (err) {
      if (spiralHud) {
        spiralHud.textContent = `Share-Link konnte nicht geladen werden: ${err?.message ?? 'Ungültiger Code'}`;
      }
    } finally {
      try {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      } catch {
        // Ignorieren falls replaceState blockiert ist
      }
    }
  }

  window.addEventListener('hashchange', tryImportFromHash);
  tryImportFromHash();

  syncSessionHelixContext();
  trainingPanel?.syncHelixOptions(state, getActiveDivision(state), getActiveOvertoneNodes(state));
  if (state.training.mode !== 'free') {
    session.start(state.training.mode, getActiveDivision(state));
  }

  spiral?.setState(state, getActiveDivision(state));
  syncSpiralControlsFromState();
  applyTrainingVisuals();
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
      layoutManager.handlePopoutClosed();
      return;
    }

    if (msg.type === 'MAIN_CLOSED' && windowRole.isPopout) {
      window.location.replace('./');
      return;
    }

    if (msg.type === 'STATE_SYNC' && msg.payload) {
      isApplyingRemoteState = true;
      try {
        const next = migrateState(msg.payload);
        state = windowRole.isPopout ? { ...next, layout: state.layout } : next;
        dspPanel?.syncFromState(state);
        trainingPanel?.syncFromState(state);
        session.updateConfig(state.training);
        session.hydrateHistory(state.results);
        if (!windowRole.isPopout) {
          layoutManager.syncFromState(state);
        }
        syncAll({ broadcast: false, persist: false });
      } finally {
        isApplyingRemoteState = false;
      }
      return;
    }

    if (msg.type === 'TELEMETRY' && msg.payload?.telemetry) {
      const localNowMs = performance.now();
      if (state.input.showPitchScope !== false) {
        scope?.pushTelemetry(msg.payload.telemetry, localNowMs);
      }
      if (state.input.showOscilloscope !== false && Array.isArray(msg.payload.waveform)) {
        oscilloscope?.render(msg.payload.waveform);
      }
      renderTelemetry(msg.payload.telemetry);
      return;
    }

    if (msg.type === 'COMMAND' && msg.payload?.action === 'stopAll') {
      stopEverything({ broadcast: false });
    }
  });

  let sentCloseSignal = false;
  const handleWindowUnload = () => {
    if (sentCloseSignal) {
      return;
    }
    sentCloseSignal = true;
    if (windowRole.isPopout) {
      syncChannel.send('POPOUT_CLOSED', { screen: windowRole.screen });
      syncChannel.destroy();
      return;
    }
    if (state.layout.mode === 'popout') {
      state.layout.mode = layoutManager.getPreviousModeBeforePopout();
      savePersistedState(state);
      syncChannel.send('MAIN_CLOSED', { restoreMode: state.layout.mode });
    }
  };

  if (windowRole.isPopout) {
    syncChannel.send('HELLO', { screen: windowRole.screen });
  }
  window.addEventListener('beforeunload', handleWindowUnload);
  window.addEventListener('pagehide', handleWindowUnload);

  function evaluateTrainingOnVoiceStart(ev) {
    if (ev.isDual) {
      return;
    }
    const prompt = session.getCurrentPrompt();
    if (!prompt.active || prompt.status !== 'active') {
      return;
    }

    if (
      prompt.mode === 'absolute'
      || prompt.mode === 'relative'
      || prompt.mode === 'sequence'
      || (prompt.mode === 'interval' && !prompt.isRelative)
    ) {
      handleTrainingResult(session.submitNote(ev.outputCents));
      return;
    }

    heldTrainingVoices.set(ev.voiceId, ev.outputCents);

    if (prompt.mode === 'interval') {
      if (heldTrainingVoices.size >= 2) {
        clearChordCommitTimer();
        const notes = [...heldTrainingVoices.values()].slice(0, 2);
        heldTrainingVoices.clear();
        handleTrainingResult(session.submitChord(notes));
      } else {
        clearChordCommitTimer();
        const singleNote = ev.outputCents;
        chordCommitTimer = setTimeout(() => {
          chordCommitTimer = null;
          if (heldTrainingVoices.size === 1) {
            heldTrainingVoices.clear();
            handleTrainingResult(session.submitNote(singleNote));
          }
        }, CHORD_SETTLE_MS);
      }
      return;
    }

    if (prompt.mode === 'chord') {
      clearChordCommitTimer();
      if (heldTrainingVoices.size >= prompt.expectedVoiceCount) {
        const notes = [...heldTrainingVoices.values()];
        heldTrainingVoices.clear();
        handleTrainingResult(session.submitChord(notes));
      } else {
        chordCommitTimer = setTimeout(() => {
          chordCommitTimer = null;
          if (heldTrainingVoices.size >= 2) {
            const notes = [...heldTrainingVoices.values()];
            heldTrainingVoices.clear();
            handleTrainingResult(session.submitChord(notes));
          } else if (heldTrainingVoices.size === 1) {
            const onlyNote = [...heldTrainingVoices.values()][0];
            heldTrainingVoices.clear();
            handleTrainingResult(session.submitNote(onlyNote));
          }
        }, CHORD_SETTLE_MS + 80);
      }
    }
  }

  function handleVoiceStart(ev) {
    const label = ev.nearest
      ? (state.tuning.divisionId === OVERTONE_DIVISION_ID ? ev.nearest.label : `${ev.nearest.label}${ev.nearest.octave}`)
      : '';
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

    if (ev.source !== 'midi') {
      midiCtrl?.sendNoteOn(ev.voiceId, ev.outputCents);
    }

    if (state.training.mode !== 'free') {
      evaluateTrainingOnVoiceStart(ev);
    }
  }

  function handleVoiceMove(ev) {
    const label = ev.nearest
      ? (state.tuning.divisionId === OVERTONE_DIVISION_ID ? ev.nearest.label : `${ev.nearest.label}${ev.nearest.octave}`)
      : '';
    spiral?.setActiveVoice(ev.voiceId, { ...ev, label });
    engine.noteMove(ev.voiceId, ev.outputCents, { radialNorm: ev.radialNorm });
    if (ev.source !== 'midi') {
      midiCtrl?.sendNoteMove(ev.voiceId, ev.outputCents);
    }
    if (heldTrainingVoices.has(ev.voiceId)) {
      heldTrainingVoices.set(ev.voiceId, ev.outputCents);
    }
    updateSpiralHud(ev);
    scheduleTelemetryLoop();
  }

  function handleVoiceEnd(ev) {
    spiral?.removeActiveVoice(ev.voiceId);
    engine.noteOff(ev.voiceId);
    if (ev.source !== 'midi') {
      midiCtrl?.sendNoteOff(ev.voiceId);
    }
    if (engine.activeVoices.size === 0) {
      updateSpiralHud(null);
    }
    scheduleTelemetryLoop();
  }

  function stopEverything({ broadcast = true } = {}) {
    clearChordCommitTimer();
    clearSequenceNextTimer();
    clearAutoAdvanceTimer();
    heldTrainingVoices.clear();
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
    midiCtrl?.sendAllNotesOff();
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
      getLayouts: () => spiral.getLayouts(),
      getDivision: () => getActiveDivision(state),
      getOvertoneNodes: () => getActiveOvertoneNodes(state),
      getInputConfig: () => state.input,
      onVoiceStart: handleVoiceStart,
      onVoiceMove: handleVoiceMove,
      onVoiceEnd: handleVoiceEnd,
      onDoubleTap: () => {
        if (!fullscreenCtrl.isActive) {
          fullscreenCtrl.enter();
        }
      },
    })
    : null;

  expressionPadsDock = (expressionPadsDockEl || expressionPadsBarEl)
    ? new ExpressionPadsDock({
      dockEl: expressionPadsDockEl,
      configBarEl: expressionPadsBarEl,
      state,
      onPadValueChange: (pad, pads) => {
        if (pad.target === 'rotation') {
          spiral?.setLiveRotation(pads);
          pointerCtrl?.refreshActivePointers();
        } else {
          engine.setExpressionPads(pads);
        }
        schedulePersist(false);
        scheduleTelemetryLoop();
      },
      onPadsStructureChange: (pads) => {
        engine.setExpressionPads(pads);
        spiral?.setLiveRotation(pads);
        pointerCtrl?.refreshActivePointers();
        requestAnimationFrame(() => spiral?.forceResize());
        syncAll({ broadcast: true, persist: true });
      },
    })
    : null;

  const keyboardCtrl = new KeyboardController({
    baseOctave: 4,
    minOctave: 1,
    maxOctave: 7,
    radialNorm,
    getDivision: () => getActiveDivision(state),
    getOvertoneNodes: () => getActiveOvertoneNodes(state),
    onVoiceStart: handleVoiceStart,
    onVoiceMove: handleVoiceMove,
    onVoiceEnd: handleVoiceEnd,
    onOctaveChange: () => {},
    onRadialChange: (nextRadial) => {
      radialNorm = nextRadial;
    },
    onPanic: () => stopEverything({ broadcast: true }),
  });

  function renderMidiPorts(ports) {
    if (ctrlMidiIn) {
      ctrlMidiIn.replaceChildren();
      const allOpt = document.createElement('option');
      allOpt.value = 'all';
      allOpt.textContent = 'Alle Eingänge';
      const noneOpt = document.createElement('option');
      noneOpt.value = 'none';
      noneOpt.textContent = 'Aus';
      ctrlMidiIn.append(allOpt, noneOpt);
      for (const port of ports.inputs) {
        const opt = document.createElement('option');
        opt.value = port.id;
        opt.textContent = port.name;
        ctrlMidiIn.appendChild(opt);
      }
      ctrlMidiIn.value = ports.inputId;
      ctrlMidiIn.disabled = false;
    }

    if (ctrlMidiOut) {
      ctrlMidiOut.replaceChildren();
      const noneOpt = document.createElement('option');
      noneOpt.value = 'none';
      noneOpt.textContent = 'Aus';
      ctrlMidiOut.appendChild(noneOpt);
      for (const port of ports.outputs) {
        const opt = document.createElement('option');
        opt.value = port.id;
        opt.textContent = port.name;
        ctrlMidiOut.appendChild(opt);
      }
      ctrlMidiOut.value = ports.outputId;
      ctrlMidiOut.disabled = false;
    }

    if (midiStatusEl) {
      midiStatusEl.textContent = `Verbunden (${ports.inputs.length} In / ${ports.outputs.length} Out)`;
    }
  }

  const midiCtrl = new MidiController({
    getDivision: () => getActiveDivision(state),
    getOvertoneNodes: () => getActiveOvertoneNodes(state),
    onVoiceStart: handleVoiceStart,
    onVoiceMove: handleVoiceMove,
    onVoiceEnd: handleVoiceEnd,
    onPortsChange: renderMidiPorts,
    bendRangeSemitones: Number(ctrlMidiBendRange?.value) || 2,
  });

  if (btnMidiEnable && !midiCtrl.isSupported) {
    btnMidiEnable.disabled = true;
    if (midiStatusEl) {
      midiStatusEl.textContent = 'Nicht unterstützt in diesem Browser';
    }
  }

  btnMidiEnable?.addEventListener('click', async () => {
    try {
      const ports = await midiCtrl.enable();
      renderMidiPorts(ports);
      btnMidiEnable.classList.add('is-active');
      btnMidiEnable.textContent = 'MIDI aktiv';
    } catch (err) {
      if (midiStatusEl) {
        midiStatusEl.textContent = err?.message ?? 'MIDI-Zugriff verweigert';
      }
    }
  });
  ctrlMidiIn?.addEventListener('change', () => midiCtrl.setInputId(ctrlMidiIn.value));
  ctrlMidiOut?.addEventListener('change', () => midiCtrl.setOutputId(ctrlMidiOut.value));
  ctrlMidiBendRange?.addEventListener('change', () => midiCtrl.setBendRange(Number(ctrlMidiBendRange.value)));

  // Scope-Steuerung
  ctrlScopeRef?.addEventListener('change', () => {
    syncScopeOptions();
  });
  ctrlShowPitchScope?.addEventListener('change', () => {
    state.input.showPitchScope = ctrlShowPitchScope.checked;
    syncScopeVisibility();
    resizeVisibleCanvases();
    syncAll({ broadcast: true, persist: true });
  });
  ctrlShowOscilloscope?.addEventListener('change', () => {
    state.input.showOscilloscope = ctrlShowOscilloscope.checked;
    syncScopeVisibility();
    resizeVisibleCanvases();
    if (!state.input.showOscilloscope) {
      oscilloscope?.clear();
    }
    syncAll({ broadcast: true, persist: true });
  });
  btnScopeClear?.addEventListener('click', () => {
    scope?.clear();
    oscilloscope?.clear();
    renderTelemetry();
  });

  // Spiral-Steuerleiste
  ctrlDivision?.addEventListener('change', () => {
    state.tuning.divisionId = ctrlDivision.value;
    if (state.tuning.divisionId === OVERTONE_DIVISION_ID) {
      syncOvertoneRangeToState(state);
    }
    syncSessionHelixContext();
    if (state.training.mode !== 'free') {
      session.nextTask(getActiveDivision(state));
      lastFeedback = { text: '', tone: 'neutral' };
      applyTrainingVisuals();
    }
    syncAll({ broadcast: true, persist: true, immediatePersist: true });
  });
  ctrlRadialTarget?.addEventListener('change', () => {
    state.input.radialTarget = ctrlRadialTarget.value;
    syncAll({ broadcast: true, persist: true });
  });
  ctrlRadialAmount?.addEventListener('input', () => {
    const pct = Number(ctrlRadialAmount.value);
    state.input.radialAmount = pct / 100;
    if (radialAmountValue) {
      radialAmountValue.textContent = `${pct} %`;
    }
    syncAll({ broadcast: true, persist: true });
  });
  ctrlSnapEnabled?.addEventListener('change', () => {
    state.input.snapEnabled = ctrlSnapEnabled.checked;
    syncAll({ broadcast: true, persist: true });
  });
  ctrlLooseSnap?.addEventListener('change', () => {
    state.input.looseSnap = ctrlLooseSnap.checked;
    syncAll({ broadcast: true, persist: true });
  });
  ctrlSnapRadius?.addEventListener('input', () => {
    const val = Number(ctrlSnapRadius.value);
    state.input.snapRadiusCents = val;
    if (snapRadiusValue) {
      snapRadiusValue.textContent = `${val}¢`;
    }
    syncAll({ broadcast: true, persist: true });
  });
  ctrlTrailEnabled?.addEventListener('change', () => {
    state.input.showSpiralTrail = ctrlTrailEnabled.checked;
    syncAll({ broadcast: true, persist: true });
  });

  // Bereich / Einheit / Windungen
  ctrlRangeUnit?.addEventListener('change', () => {
    state.tuning.rangeUnit = ctrlRangeUnit.value;
    syncAll({ broadcast: true, persist: true });
  });
  ctrlMinNote?.addEventListener('change', () => {
    const nextMin = Number(ctrlMinNote.value);
    state.tuning.minCents = nextMin;
    if (state.tuning.maxCents < nextMin + 600) {
      state.tuning.maxCents = Math.min(9600, nextMin + 1200);
    }
    syncAll({ broadcast: true, persist: true });
  });
  ctrlMaxNote?.addEventListener('change', () => {
    const nextMax = Number(ctrlMaxNote.value);
    state.tuning.maxCents = Math.max(state.tuning.minCents + 600, nextMax);
    syncAll({ broadcast: true, persist: true });
  });
  ctrlMinHz?.addEventListener('change', () => {
    const hz = Number(ctrlMinHz.value);
    const cents = frequencyToCents(hz, state.tuning);
    if (Number.isFinite(cents)) {
      state.tuning.minCents = Math.min(8400, Math.max(1200, cents));
      if (state.tuning.maxCents < state.tuning.minCents + 600) {
        state.tuning.maxCents = Math.min(9600, state.tuning.minCents + 1200);
      }
      syncAll({ broadcast: true, persist: true });
    }
  });
  ctrlMaxHz?.addEventListener('change', () => {
    const hz = Number(ctrlMaxHz.value);
    const cents = frequencyToCents(hz, state.tuning);
    if (Number.isFinite(cents)) {
      state.tuning.maxCents = Math.min(9600, Math.max(state.tuning.minCents + 600, cents));
      syncAll({ broadcast: true, persist: true });
    }
  });
  btnTurnsDown?.addEventListener('click', () => {
    state.tuning.maxCents = Math.max(state.tuning.minCents + 1200, state.tuning.maxCents - 1200);
    syncAll({ broadcast: true, persist: true });
  });
  btnTurnsUp?.addEventListener('click', () => {
    state.tuning.maxCents = Math.min(9600, state.tuning.maxCents + 1200);
    syncAll({ broadcast: true, persist: true });
  });
  ctrlStartAngleQuick?.addEventListener('change', () => {
    const val = Number(ctrlStartAngleQuick.value);
    if (Number.isFinite(val)) {
      state.tuning.startAngleDeg = ((val % 360) + 360) % 360;
      syncAll({ broadcast: true, persist: true });
    }
  });
  btnOpenHelices?.addEventListener('click', () => {
    layoutManager.setSideTab('tuning', { emit: true, revealSide: true });
  });
  btnTogglePadsBar?.addEventListener('click', () => {
    const open = expressionPadsDock?.toggleConfigBar() ?? false;
    btnTogglePadsBar.setAttribute('aria-expanded', open ? 'true' : 'false');
    const padCount = Array.isArray(state.input.expressionPads) ? state.input.expressionPads.length : 0;
    btnTogglePadsBar.classList.toggle('is-active', open || padCount > 0);
  });

  // Oberton-Steuerung (unbeschränkt Von–Bis + asymmetrischer Bend-Ratio)
  ctrlOvertoneRoot?.addEventListener('change', () => {
    state.tuning.overtoneRootCents = Number(ctrlOvertoneRoot.value);
    syncOvertoneRangeToState(state);
    syncAll({ broadcast: true, persist: true });
  });
  ctrlOvertoneMin?.addEventListener('change', () => {
    const minP = Math.round(Number(ctrlOvertoneMin.value));
    if (Number.isFinite(minP)) {
      state.tuning.overtoneMinPartial = Math.min(1024, Math.max(1, minP));
      if (state.tuning.overtoneMaxPartial <= state.tuning.overtoneMinPartial) {
        state.tuning.overtoneMaxPartial = state.tuning.overtoneMinPartial + 1;
      }
      syncOvertoneRangeToState(state);
      syncAll({ broadcast: true, persist: true });
    }
  });
  ctrlOvertoneMax?.addEventListener('change', () => {
    const maxP = Math.round(Number(ctrlOvertoneMax.value));
    if (Number.isFinite(maxP)) {
      state.tuning.overtoneMaxPartial = Math.min(2048, Math.max(state.tuning.overtoneMinPartial + 1, maxP));
      syncOvertoneRangeToState(state);
      syncAll({ broadcast: true, persist: true });
    }
  });
  ctrlBendUp?.addEventListener('input', () => {
    const pct = Number(ctrlBendUp.value);
    state.input.overtoneBendRatioUp = pct / 100;
    if (bendUpValue) {
      bendUpValue.textContent = `${pct} %`;
    }
    syncAll({ broadcast: true, persist: true });
  });
  ctrlBendDown?.addEventListener('input', () => {
    const pct = Number(ctrlBendDown.value);
    state.input.overtoneBendRatioDown = pct / 100;
    if (bendDownValue) {
      bendDownValue.textContent = `${pct} %`;
    }
    syncAll({ broadcast: true, persist: true });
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

  if (!windowRole.isPopout && 'serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service Worker optional (z. B. bei strikten Browser-Richtlinien)
    });
  }
}

initApp();
