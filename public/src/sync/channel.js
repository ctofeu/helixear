export const SYNC_CHANNEL_NAME = 'helixear-sync-v1';
export const SYNC_STORAGE_KEY = 'helixear:sync:msg';

const ALLOWED_TYPES = new Set(['HELLO', 'STATE_SYNC', 'TELEMETRY', 'COMMAND', 'POPOUT_CLOSED']);

function generateSenderId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `win-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createSyncMessage({
  channelName = SYNC_CHANNEL_NAME,
  type,
  senderId,
  payload = null,
  seq = 0,
}) {
  return {
    channel: channelName,
    type,
    senderId,
    seq,
    ts: Date.now(),
    payload,
  };
}

export function isValidSyncMessage(msg, ownSenderId, channelName = SYNC_CHANNEL_NAME) {
  if (!msg || typeof msg !== 'object') {
    return false;
  }
  if (msg.channel !== channelName) {
    return false;
  }
  if (!ALLOWED_TYPES.has(msg.type)) {
    return false;
  }
  if (typeof msg.senderId !== 'string' || !msg.senderId) {
    return false;
  }
  if (ownSenderId && msg.senderId === ownSenderId) {
    return false;
  }
  return true;
}

export class SyncChannel {
  constructor({
    channelName = SYNC_CHANNEL_NAME,
    storageKey = SYNC_STORAGE_KEY,
    senderId = generateSenderId(),
    BroadcastChannelCtor = globalThis.BroadcastChannel,
    storage = undefined,
    eventTarget = globalThis.window,
  } = {}) {
    this.channelName = channelName;
    this.storageKey = storageKey;
    this.senderId = senderId;
    this._seq = 0;
    this._handlers = new Set();
    this._bc = null;
    this._storage = null;
    this._eventTarget = eventTarget ?? null;
    this._onStorage = null;
    this.transport = 'noop';

    if (typeof BroadcastChannelCtor === 'function') {
      try {
        this._bc = new BroadcastChannelCtor(this.channelName);
        this._bc.onmessage = (event) => this._dispatch(event.data);
        this.transport = 'broadcast-channel';
        return;
      } catch {
        this._bc = null;
      }
    }

    const resolvedStorage = storage === undefined ? this._getDefaultStorage() : storage;
    if (resolvedStorage && this._eventTarget && typeof this._eventTarget.addEventListener === 'function') {
      this._storage = resolvedStorage;
      this._onStorage = (event) => {
        if (!event || event.key !== this.storageKey || !event.newValue) {
          return;
        }
        try {
          const parsed = JSON.parse(event.newValue);
          this._dispatch(parsed);
        } catch {
          // Beschädigte Payload ignorieren
        }
      };
      this._eventTarget.addEventListener('storage', this._onStorage);
      this.transport = 'local-storage';
    }
  }

  _getDefaultStorage() {
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  }

  _dispatch(rawMsg) {
    if (!isValidSyncMessage(rawMsg, this.senderId, this.channelName)) {
      return;
    }
    for (const handler of this._handlers) {
      handler(rawMsg);
    }
  }

  send(type, payload = null) {
    if (!ALLOWED_TYPES.has(type)) {
      throw new TypeError(`Unbekannter Sync-Message-Typ: ${type}`);
    }
    this._seq += 1;
    const msg = createSyncMessage({
      channelName: this.channelName,
      type,
      senderId: this.senderId,
      payload,
      seq: this._seq,
    });

    if (this.transport === 'broadcast-channel' && this._bc) {
      this._bc.postMessage(msg);
      return msg;
    }

    if (this.transport === 'local-storage' && this._storage) {
      try {
        this._storage.setItem(this.storageKey, JSON.stringify(msg));
      } catch {
        // QuotaExceeded oder gesperrter Storage still abfangen
      }
      return msg;
    }

    return msg;
  }

  subscribe(handler) {
    if (typeof handler !== 'function') {
      return () => {};
    }
    this._handlers.add(handler);
    return () => {
      this._handlers.delete(handler);
    };
  }

  destroy() {
    this._handlers.clear();
    if (this._bc) {
      this._bc.onmessage = null;
      if (typeof this._bc.close === 'function') {
        this._bc.close();
      }
      this._bc = null;
    }
    if (this._eventTarget && this._onStorage) {
      this._eventTarget.removeEventListener('storage', this._onStorage);
      this._onStorage = null;
    }
  }
}
