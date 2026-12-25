import { PRESET_DIVISIONS, createCustomDivision, createEdoDivision } from '../core/tuning.js';
import { SCHEMA_VERSION, createDefaultState, migrateState } from '../core/state.js';

export const STATE_STORAGE_KEY = 'helixear:state:v1';

function resolveDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function slugifyId(name) {
  const base = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base || `custom-${Date.now().toString(36)}`;
}

export function loadPersistedState({ storage = resolveDefaultStorage() } = {}) {
  if (!storage || typeof storage.getItem !== 'function') {
    return { state: createDefaultState(), restored: false, error: null };
  }

  let rawJson;
  try {
    rawJson = storage.getItem(STATE_STORAGE_KEY);
  } catch (err) {
    return { state: createDefaultState(), restored: false, error: err?.message ?? 'Storage nicht lesbar.' };
  }

  if (!rawJson) {
    return { state: createDefaultState(), restored: false, error: null };
  }

  try {
    const parsed = JSON.parse(rawJson);
    const state = migrateState(parsed);
    return { state, restored: true, error: null };
  } catch (err) {
    return {
      state: createDefaultState(),
      restored: false,
      error: err?.message ?? 'Gespeicherter Zustand konnte nicht geladen werden.',
    };
  }
}

export function savePersistedState(state, { storage = resolveDefaultStorage() } = {}) {
  if (!storage || typeof storage.setItem !== 'function') {
    return { ok: false, error: 'localStorage ist nicht verfügbar.' };
  }

  try {
    const normalized = migrateState(state);
    storage.setItem(
      STATE_STORAGE_KEY,
      JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...normalized }),
    );
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message ?? 'Speichern fehlgeschlagen.' };
  }
}

export function clearPersistedState({ storage = resolveDefaultStorage() } = {}) {
  if (storage && typeof storage.removeItem === 'function') {
    try {
      storage.removeItem(STATE_STORAGE_KEY);
    } catch {
      // Ignorieren falls Storage gesperrt ist
    }
  }
  return createDefaultState();
}

export function resolveDivisionById(divisionId, customDivisions = []) {
  if (divisionId && PRESET_DIVISIONS[divisionId]) {
    return PRESET_DIVISIONS[divisionId];
  }

  if (Array.isArray(customDivisions)) {
    const match = customDivisions.find((item) => item && item.id === divisionId);
    if (match) {
      try {
        return createCustomDivision(match);
      } catch {
        // Fallback unten
      }
    }
  }

  return PRESET_DIVISIONS['12-tet'];
}

export function parseCustomDivisionInput({
  name,
  kind = 'cents',
  edoSteps = 31,
  centsText = '',
  labelsText = '',
} = {}) {
  const trimmedName = String(name ?? '').trim();
  if (!trimmedName) {
    throw new Error('Bitte einen Namen für die Teilung angeben.');
  }

  const id = `custom-${slugifyId(trimmedName)}`;

  if (kind === 'edo') {
    const steps = Number(edoSteps);
    if (!Number.isInteger(steps) || steps < 1 || steps > 72) {
      throw new RangeError('EDO-Schritte müssen eine Ganzzahl zwischen 1 und 72 sein.');
    }
    const edo = createEdoDivision(steps, id, trimmedName);
    return {
      id: edo.id,
      name: edo.name,
      cents: [...edo.cents],
      labels: [...edo.labels],
    };
  }

  const rawTokens = String(centsText ?? '')
    .split(/[,;\n]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  if (rawTokens.length === 0) {
    throw new Error('Bitte mindestens einen Cent-Wert angeben (z. B. 0, 204, 386, 498, 702).');
  }

  const cents = rawTokens.map((token) => {
    const val = Number(token.replace(',', '.'));
    if (!Number.isFinite(val)) {
      throw new Error(`Ungültiger Cent-Wert: "${token}".`);
    }
    return val;
  });

  const labels = String(labelsText ?? '')
    .split(/[,;\n]+/)
    .map((token) => token.trim());

  const custom = createCustomDivision({
    id,
    name: trimmedName,
    cents,
    labels: labels.some(Boolean) ? labels : undefined,
  });

  return {
    id: custom.id,
    name: custom.name,
    cents: [...custom.cents],
    labels: [...custom.labels],
  };
}
