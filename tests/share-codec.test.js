import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../public/src/core/state.js';
import {
  SHARE_HASH_PREFIX,
  buildShareUrl,
  decodeSharePayload,
  encodeSharePayload,
  extractShareToken,
} from '../public/src/storage/share-codec.js';

test('encodeSharePayload kodiert Standardzustand extrem kompakt', () => {
  const token = encodeSharePayload(createDefaultState());
  assert.ok(token.length < 20, `Token sollte minimal sein (erhalten: ${token.length})`);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
});

test('Share-URL Roundtrip übernimmt DSP, Tuning, Custom-Division und behält lokale Ergebnisse', () => {
  const state = createDefaultState();
  state.tuning.a4Hz = 442;
  state.tuning.divisionId = 'custom-ji';
  state.tuning.customDivisions = [
    { id: 'custom-ji', name: 'Reine Stimmung', cents: [0, 386.3, 702], labels: ['1/1', '5/4', '3/2'] },
  ];
  state.synth.answerProfile.waveform = 'sawtooth';
  state.synth.answerProfile.vibratoDepthCents = 18;
  state.training.mode = 'interval';
  state.training.neutralityCents = 75;
  state.results = [{ mode: 'absolute', score: 1, isHit: true }];

  const url = buildShareUrl(state, 'https://ctofeu.github.io/helixear/?foo=bar#old');
  assert.ok(url.startsWith(`https://ctofeu.github.io/helixear/${SHARE_HASH_PREFIX}`));

  const localResults = [{ mode: 'chord', score: 0.8, isHit: true }];
  const decoded = decodeSharePayload(url, { currentResults: localResults });
  assert.equal(decoded.state.tuning.a4Hz, 442);
  assert.equal(decoded.state.tuning.divisionId, 'custom-ji');
  assert.equal(decoded.state.tuning.customDivisions.length, 1);
  assert.equal(decoded.state.synth.answerProfile.waveform, 'sawtooth');
  assert.equal(decoded.state.synth.answerProfile.vibratoDepthCents, 18);
  assert.equal(decoded.state.training.mode, 'interval');
  assert.equal(decoded.state.training.neutralityCents, 75);
  assert.deepEqual(decoded.state.results, localResults);
});

test('extractShareToken und decodeSharePayload behandeln Varianten und Fehler sauber', () => {
  const token = encodeSharePayload(createDefaultState());
  assert.equal(extractShareToken(`https://example.com/${SHARE_HASH_PREFIX}${token}`), token);
  assert.equal(extractShareToken(`${SHARE_HASH_PREFIX}${token}`), token);
  assert.equal(extractShareToken(`cfg=${token}`), token);
  assert.equal(extractShareToken(token), token);

  assert.throws(() => extractShareToken(''), /einfügen/);
  assert.throws(() => extractShareToken('https://example.com/no-hash'), /#cfg=/);
  assert.throws(() => decodeSharePayload('!!!invalid!!!'), /Ungültiges Format/);

  const wrongVersion = Buffer.from(JSON.stringify({ v: 99 }), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  assert.throws(() => decodeSharePayload(wrongVersion), /Share-Version/);
});
