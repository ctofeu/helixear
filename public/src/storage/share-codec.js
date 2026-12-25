import { createDefaultState, migrateState } from '../core/state.js';

export const SHARE_HASH_PREFIX = '#cfg=';
export const SHARE_FORMAT_VERSION = 1;

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function'
    ? btoa(binary)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(token) {
  const padded = token.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const b64 = padded + '='.repeat(padLen);

  if (typeof atob === 'function') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function valuesEqual(a, b) {
  if (Object.is(a, b)) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    return a.every((item, idx) => valuesEqual(item, b[idx]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) {
      return false;
    }
    return keysA.every((key) => valuesEqual(a[key], b[key]));
  }
  return false;
}

function computeDiff(current, baseline) {
  if (!isPlainObject(current) || !isPlainObject(baseline)) {
    return current;
  }
  const diff = {};
  for (const key of Object.keys(current)) {
    const curVal = current[key];
    const baseVal = baseline[key];
    if (valuesEqual(curVal, baseVal)) {
      continue;
    }
    if (isPlainObject(curVal) && isPlainObject(baseVal)) {
      const nested = computeDiff(curVal, baseVal);
      if (Object.keys(nested).length > 0) {
        diff[key] = nested;
      }
    } else {
      diff[key] = curVal;
    }
  }
  return diff;
}

function deepMerge(target, patch) {
  const out = structuredClone(target);
  if (!isPlainObject(patch)) {
    return out;
  }
  for (const key of Object.keys(patch)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    const patchVal = patch[key];
    if (isPlainObject(patchVal) && isPlainObject(out[key])) {
      out[key] = deepMerge(out[key], patchVal);
    } else {
      out[key] = structuredClone(patchVal);
    }
  }
  return out;
}

export function encodeSharePayload(state, { includeCustomDivisions = true } = {}) {
  const normalized = migrateState(state);
  const defaults = createDefaultState();

  const shareable = {
    tuning: includeCustomDivisions
      ? normalized.tuning
      : { ...normalized.tuning, customDivisions: [] },
    input: normalized.input,
    synth: normalized.synth,
    training: normalized.training,
  };
  const baseShareable = {
    tuning: defaults.tuning,
    input: defaults.input,
    synth: defaults.synth,
    training: defaults.training,
  };

  const diff = computeDiff(shareable, baseShareable);
  const payload = { v: SHARE_FORMAT_VERSION, ...diff };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  return bytesToBase64Url(bytes);
}

export function buildShareUrl(state, baseHref, options = {}) {
  const token = encodeSharePayload(state, options);
  const cleanBase = String(baseHref ?? './').split('#')[0].split('?')[0];
  return `${cleanBase}${SHARE_HASH_PREFIX}${token}`;
}

export function extractShareToken(input) {
  const raw = String(input ?? '').trim();
  if (!raw) {
    throw new Error('Bitte einen Share-Link oder Code einfügen.');
  }

  const hashIdx = raw.indexOf(SHARE_HASH_PREFIX);
  if (hashIdx >= 0) {
    return raw.slice(hashIdx + SHARE_HASH_PREFIX.length).split(/[&#?\s]/)[0];
  }

  if (raw.startsWith('cfg=')) {
    return raw.slice(4).split(/[&#?\s]/)[0];
  }

  if (raw.includes('://')) {
    throw new Error('Dieser Link enthält keinen HelixEar-Konfigurations-Hash (#cfg=…).');
  }

  return raw.split(/\s+/)[0];
}

export function decodeSharePayload(input, { currentResults = [] } = {}) {
  const token = extractShareToken(input);
  if (!/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('Ungültiges Format im Share-Code.');
  }

  let jsonText;
  try {
    const bytes = base64UrlToBytes(token);
    jsonText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Share-Code konnte nicht dekodiert werden.');
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Share-Code enthält kein gültiges JSON.');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Share-Code hat eine ungültige Struktur.');
  }
  if (parsed.v !== SHARE_FORMAT_VERSION) {
    throw new Error(`Nicht unterstützte Share-Version: ${parsed.v}`);
  }

  const patch = {};
  for (const section of ['tuning', 'input', 'synth', 'training']) {
    if (isPlainObject(parsed[section])) {
      patch[section] = parsed[section];
    }
  }

  const merged = deepMerge(createDefaultState(), patch);
  merged.results = Array.isArray(currentResults) ? currentResults.slice() : [];
  const state = migrateState(merged);

  const changedSections = Object.keys(patch);
  const summary = changedSections.length > 0
    ? `Bereiche übernommen: ${changedSections.join(', ')}`
    : 'Standard-Konfiguration übernommen';

  return { state, summary };
}
