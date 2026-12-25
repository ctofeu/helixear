import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYNC_CHANNEL_NAME,
  SYNC_STORAGE_KEY,
  SyncChannel,
  createSyncMessage,
  isValidSyncMessage,
} from '../public/src/sync/channel.js';

function createBroadcastChannelBus() {
  const channels = new Set();
  return class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      this.closed = false;
      channels.add(this);
    }

    postMessage(data) {
      for (const ch of channels) {
        if (ch !== this && !ch.closed && ch.name === this.name && typeof ch.onmessage === 'function') {
          ch.onmessage({ data });
        }
      }
    }

    close() {
      this.closed = true;
      channels.delete(this);
    }
  };
}

function createMockEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event) {
      for (const fn of listeners.get(type) ?? []) {
        fn(event);
      }
    },
  };
}

test('createSyncMessage und isValidSyncMessage validieren Channel, Typ und Echo-Filter', () => {
  const msg = createSyncMessage({ type: 'STATE_SYNC', senderId: 'win-a', payload: { ok: true }, seq: 1 });
  assert.equal(msg.channel, SYNC_CHANNEL_NAME);
  assert.equal(isValidSyncMessage(msg, 'win-b'), true);
  assert.equal(isValidSyncMessage(msg, 'win-a'), false);
  assert.equal(isValidSyncMessage({ ...msg, channel: 'other' }, 'win-b'), false);
  assert.equal(isValidSyncMessage({ ...msg, type: 'UNKNOWN' }, 'win-b'), false);
  assert.equal(isValidSyncMessage(null, 'win-b'), false);
});

test('SyncChannel überträgt via BroadcastChannel ohne Selbst-Echo', () => {
  const MockBC = createBroadcastChannelBus();
  const a = new SyncChannel({ senderId: 'a', BroadcastChannelCtor: MockBC, storage: null });
  const b = new SyncChannel({ senderId: 'b', BroadcastChannelCtor: MockBC, storage: null });

  assert.equal(a.transport, 'broadcast-channel');
  const receivedA = [];
  const receivedB = [];
  a.subscribe((m) => receivedA.push(m));
  b.subscribe((m) => receivedB.push(m));

  a.send('STATE_SYNC', { a4Hz: 442 });
  assert.equal(receivedA.length, 0);
  assert.equal(receivedB.length, 1);
  assert.deepEqual(receivedB[0].payload, { a4Hz: 442 });

  assert.throws(() => a.send('BAD_TYPE', {}), TypeError);

  a.destroy();
  b.destroy();
});

test('SyncChannel fällt auf localStorage + storage-Event zurück', () => {
  const targetA = createMockEventTarget();
  const targetB = createMockEventTarget();
  const data = new Map();

  function makeStorage(sourceTarget) {
    return {
      setItem(key, value) {
        data.set(key, value);
        // Browser feuert storage-Event auf allen ANDEREN Fenstern
        for (const t of [targetA, targetB]) {
          if (t !== sourceTarget) {
            t.dispatch('storage', { key, newValue: value });
          }
        }
      },
    };
  }

  const chA = new SyncChannel({
    senderId: 'a',
    BroadcastChannelCtor: null,
    storage: makeStorage(targetA),
    eventTarget: targetA,
  });
  const chB = new SyncChannel({
    senderId: 'b',
    BroadcastChannelCtor: null,
    storage: makeStorage(targetB),
    eventTarget: targetB,
  });

  assert.equal(chA.transport, 'local-storage');
  const receivedB = [];
  chB.subscribe((m) => receivedB.push(m));

  chA.send('HELLO', { screen: 'dsp' });
  assert.equal(receivedB.length, 1);
  assert.equal(receivedB[0].type, 'HELLO');

  // Fremder Key und eigenes Echo werden ignoriert
  targetB.dispatch('storage', { key: 'unrelated', newValue: JSON.stringify({ nope: true }) });
  const selfEcho = createSyncMessage({ type: 'COMMAND', senderId: 'b', payload: { action: 'stopAll' } });
  targetB.dispatch('storage', { key: SYNC_STORAGE_KEY, newValue: JSON.stringify(selfEcho) });
  assert.equal(receivedB.length, 1);

  chA.destroy();
  chB.destroy();
});
