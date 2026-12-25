export class DoubleTapDetector {
  constructor({
    maxDelayMs = 320,
    maxDistancePx = 32,
    maxTapDurationMs = 240,
    maxMovePx = 18,
  } = {}) {
    this.maxDelayMs = maxDelayMs;
    this.maxDistancePx = maxDistancePx;
    this.maxTapDurationMs = maxTapDurationMs;
    this.maxMovePx = maxMovePx;

    this._pending = null;
    this._lastTap = null;
  }

  onPointerDown({ pointerId, x, y, timeMs, activeCount = 1 }) {
    if (activeCount > 1) {
      this._pending = null;
      this._lastTap = null;
      return;
    }

    this._pending = {
      pointerId,
      startX: x,
      startY: y,
      startTimeMs: timeMs,
      movedTooFar: false,
    };
  }

  onPointerMove({ pointerId, x, y }) {
    if (!this._pending || this._pending.pointerId !== pointerId) {
      return;
    }
    const dist = Math.hypot(x - this._pending.startX, y - this._pending.startY);
    if (dist > this.maxMovePx) {
      this._pending.movedTooFar = true;
    }
  }

  onPointerUp({ pointerId, x, y, timeMs }) {
    if (!this._pending || this._pending.pointerId !== pointerId) {
      return false;
    }

    const pending = this._pending;
    this._pending = null;

    const duration = timeMs - pending.startTimeMs;
    const travel = Math.hypot(x - pending.startX, y - pending.startY);
    if (pending.movedTooFar || duration > this.maxTapDurationMs || travel > this.maxMovePx) {
      this._lastTap = null;
      return false;
    }

    if (this._lastTap) {
      const dt = timeMs - this._lastTap.timeMs;
      const dist = Math.hypot(x - this._lastTap.x, y - this._lastTap.y);
      if (dt >= 0 && dt <= this.maxDelayMs && dist <= this.maxDistancePx) {
        this._lastTap = null;
        return true;
      }
    }

    this._lastTap = { x, y, timeMs };
    return false;
  }

  onPointerCancel(pointerId) {
    if (this._pending && this._pending.pointerId === pointerId) {
      this._pending = null;
    }
    this._lastTap = null;
  }

  reset() {
    this._pending = null;
    this._lastTap = null;
  }
}
