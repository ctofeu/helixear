import { A4_ABS_CENTS, PRESET_DIVISIONS, centsToFrequency } from './core/tuning.js';
import { SCHEMA_VERSION, createDefaultState } from './core/state.js';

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

function initShell() {
  const state = createDefaultState();
  const activeDivision = PRESET_DIVISIONS[state.tuning.divisionId] ?? PRESET_DIVISIONS['12-tet'];
  const refFreq = centsToFrequency(A4_ABS_CENTS, {
    a4Hz: state.tuning.a4Hz,
    microOffsetCents: state.tuning.microOffsetCents,
  });

  const statusContainer = document.getElementById('core-status');
  if (statusContainer) {
    statusContainer.replaceChildren(
      createPill('Kern bereit', true),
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
    appendSummaryRow(summaryList, 'Auto-Gain / Limiter', `${state.synth.audio.autoGainPolyphony ? 'an' : 'aus'} / ${state.synth.audio.limiterEnabled ? 'an' : 'aus'}`);
    appendSummaryRow(summaryList, 'Retries / Verhalten', `${state.training.maxRetriesPerStep} (${state.training.retryExhaustedBehavior})`);
  }
}

initShell();
