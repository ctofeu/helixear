import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../public/src/core/state.js';
import {
  computeAutoGain,
  computeGlidePitch,
  computeRadialModulation,
  computeRealPitchSnapshot,
  resolveEffectiveProfile,
} from '../public/src/audio/dsp-math.js';

const EPS = 1e-6;

test('computeAutoGain skaliert polyphon mit 1/sqrt(n) und respektiert Deaktivierung', () => {
  assert.equal(computeAutoGain(0, true), 1);
  assert.equal(computeAutoGain(1, true), 1);
  assert.ok(Math.abs(computeAutoGain(2, true) - 1 / Math.sqrt(2)) < EPS);
  assert.ok(Math.abs(computeAutoGain(4, true) - 0.5) < EPS);
  assert.equal(computeAutoGain(4, false), 1);
  assert.equal(computeAutoGain(8, false), 1);
});

test('computeRadialModulation klemmt [0,1] und moduliert alle drei Zielparameter', () => {
  const profile = createDefaultState().synth.answerProfile;

  const fcLow = computeRadialModulation(-0.5, 'filterCutoff', profile);
  const fcMid = computeRadialModulation(0.5, 'filterCutoff', profile);
  const fcHigh = computeRadialModulation(1.5, 'filterCutoff', profile);
  assert.equal(fcLow.radialNorm, 0);
  assert.equal(fcHigh.radialNorm, 1);
  assert.ok(fcLow.cutoffHz < fcMid.cutoffHz && fcMid.cutoffHz < fcHigh.cutoffHz);
  assert.ok(Math.abs(fcMid.cutoffHz - profile.filter.cutoffHz) < EPS);
  assert.equal(fcHigh.pitchOffsetCents, 0);

  const harmLow = computeRadialModulation(0, 'harmonics', profile);
  const harmHigh = computeRadialModulation(1, 'harmonics', profile);
  assert.ok(harmLow.subLevel < harmHigh.subLevel);
  assert.ok(harmLow.osc2Level < harmHigh.osc2Level);
  assert.ok(harmLow.cutoffHz < harmHigh.cutoffHz);

  // radialAmount = 0 -> keinerlei Modulation
  const off = computeRadialModulation(1, 'filterCutoff', profile, 0);
  assert.equal(off.cutoffHz, profile.filter.cutoffHz);
  assert.equal(off.pitchOffsetCents, 0);
  assert.equal(off.vibratoDepthCents, profile.vibratoDepthCents);

  // neues Ziel 'vibrato'
  const vibLow = computeRadialModulation(0, 'vibrato', profile, 1);
  const vibHigh = computeRadialModulation(1, 'vibrato', profile, 1);
  assert.ok(vibLow.vibratoDepthCents < vibHigh.vibratoDepthCents);
  assert.ok(vibHigh.vibratoDepthCents >= 50);

  // neues Ziel 'vibratoRate' (Vibrato-Länge / Tempo)
  const rateSlow = computeRadialModulation(0, 'vibratoRate', { ...profile, vibratoDepthCents: 0 }, 1);
  const rateMid = computeRadialModulation(0.5, 'vibratoRate', { ...profile, vibratoDepthCents: 0 }, 1);
  const rateFast = computeRadialModulation(1, 'vibratoRate', { ...profile, vibratoDepthCents: 0 }, 1);
  assert.ok(rateSlow.vibratoRateHz < rateMid.vibratoRateHz && rateMid.vibratoRateHz < rateFast.vibratoRateHz);
  assert.ok(rateSlow.vibratoDepthCents > 0);
  const rateKeepDepth = computeRadialModulation(0.2, 'vibratoRate', { ...profile, vibratoDepthCents: 30 }, 1);
  assert.equal(rateKeepDepth.vibratoDepthCents, 30);

  // neues Ziel 'volume' (Lautstärke)
  const volOff = computeRadialModulation(0.1, 'volume', profile, 0);
  assert.equal(volOff.volumeGain, 1);
  const volLow = computeRadialModulation(0, 'volume', profile, 1);
  const volHigh = computeRadialModulation(1, 'volume', profile, 1);
  assert.ok(volLow.volumeGain > 0 && volLow.volumeGain < volHigh.volumeGain);
});

test('resolveEffectiveProfile trennt Vorgabe und Antwort nur wenn aktiviert', () => {
  const synth = createDefaultState().synth;
  synth.separateTrainingProfiles = false;
  assert.equal(resolveEffectiveProfile(synth, 'prompt'), synth.answerProfile);
  assert.equal(resolveEffectiveProfile(synth, 'answer'), synth.answerProfile);

  synth.separateTrainingProfiles = true;
  assert.equal(resolveEffectiveProfile(synth, 'prompt'), synth.promptProfile);
  assert.equal(resolveEffectiveProfile(synth, 'answer'), synth.answerProfile);
});

test('computeGlidePitch und computeRealPitchSnapshot berechnen Glide, Vibrato und Radial-Offset exakt', () => {
  assert.equal(computeGlidePitch(4800, 5500, 0, 0.5), 4800);
  assert.equal(computeGlidePitch(4800, 5500, 0.25, 0.5), 5150);
  assert.equal(computeGlidePitch(4800, 5500, 0.5, 0.5), 5500);
  assert.equal(computeGlidePitch(4800, 5500, 1.0, 0.5), 5500);
  assert.equal(computeGlidePitch(4800, 5500, 0.1, 0), 5500);

  // Bei t = 0.05s und vibratoRateHz = 5Hz -> sin(2*pi*5*0.05) = sin(pi/2) = 1.0
  const snap = computeRealPitchSnapshot({
    voiceState: {
      glideStartCents: 5700,
      targetCents: 5700,
      glideStartTime: 0,
      glideSec: 0,
      radialPitchOffsetCents: 10,
      vibratoRateHz: 5,
      vibratoDepthCents: 15,
      voiceStartTime: 0,
    },
    nowSec: 0.05,
    tuning: { a4Hz: 440, microOffsetCents: 0 },
  });
  assert.ok(Math.abs(snap.vibratoOffsetCents - 15) < EPS);
  assert.ok(Math.abs(snap.realCents - 5725) < EPS);
  assert.ok(Math.abs(snap.realHz - 440 * Math.pow(2, 25 / 1200)) < EPS);
});
