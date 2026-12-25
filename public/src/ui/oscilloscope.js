export function computeWaveformPeak(samples) {
  if (!samples || typeof samples.length !== 'number' || samples.length === 0) {
    return 0;
  }
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const val = Number(samples[i]);
    if (!Number.isFinite(val)) {
      continue;
    }
    const a = Math.abs(val);
    if (a > maxAbs) {
      maxAbs = a;
    }
  }
  return maxAbs;
}

export function findRisingZeroCrossing(samples, { threshold = 0, maxSearch = null } = {}) {
  if (!samples || typeof samples.length !== 'number' || samples.length < 2) {
    return 0;
  }
  const limit = Math.min(
    samples.length - 1,
    Number.isFinite(maxSearch) && maxSearch > 0 ? Math.floor(maxSearch) : Math.floor(samples.length / 2),
  );
  for (let i = 0; i < limit; i += 1) {
    if (samples[i] <= threshold && samples[i + 1] > threshold) {
      return i + 1;
    }
  }
  return 0;
}

export class Oscilloscope {
  constructor(canvas, { displaySamples = 512 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.displaySamples = Math.max(64, Number(displaySamples) || 512);

    this.width = 420;
    this.height = 140;
    this._lastDpr = 1;
    this._resizeObserver = null;

    this._handleResize();
    if (typeof ResizeObserver === 'function') {
      this._resizeObserver = new ResizeObserver(() => this._handleResize());
      this._resizeObserver.observe(this.canvas.parentElement ?? this.canvas);
    } else {
      window.addEventListener('resize', this._boundResize = () => this._handleResize());
    }
  }

  _handleResize() {
    const parent = this.canvas.parentElement ?? this.canvas;
    const width = Math.max(200, Math.round(parent.clientWidth || 420));
    const height = Math.max(100, Math.round(parent.clientHeight || 140));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (this.canvas.width === targetW && this.canvas.height === targetH && this._lastDpr === dpr) {
      return;
    }

    this._lastDpr = dpr;
    this.width = width;
    this.height = height;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    this.render(null);
  }

  forceResize() {
    this._handleResize();
  }

  clear() {
    this.render(null);
  }

  render(samples = null) {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const { width, height } = this;
    const padX = 8;
    const padY = 10;
    const plotW = Math.max(1, width - padX * 2);
    const plotH = Math.max(1, height - padY * 2);
    const midY = height / 2;
    const ampScale = plotH * 0.46;

    ctx.clearRect(0, 0, width, height);

    // Subtiles Raster (0, ±0.5 sowie vertikale Unterteilungen)
    ctx.strokeStyle = 'rgba(147, 163, 186, 0.12)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75]) {
      const x = padX + frac * plotW;
      ctx.beginPath();
      ctx.moveTo(x, padY);
      ctx.lineTo(x, height - padY);
      ctx.stroke();
    }
    for (const level of [-0.5, 0.5]) {
      const y = midY - level * ampScale;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(width - padX, y);
      ctx.stroke();
    }

    // Null-Linie
    ctx.strokeStyle = 'rgba(78, 205, 196, 0.28)';
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    ctx.lineTo(width - padX, midY);
    ctx.stroke();

    const peak = computeWaveformPeak(samples);
    if (!samples || samples.length < 2 || peak <= 0.002) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(147, 163, 186, 0.52)';
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText('Spiele einen Ton, um die Schwingung live zu sehen', width / 2, midY - 12);
      return;
    }

    const start = findRisingZeroCrossing(samples);
    const count = Math.min(this.displaySamples, samples.length - start);
    if (count < 2) {
      return;
    }

    ctx.beginPath();
    for (let i = 0; i < count; i += 1) {
      const x = padX + (i / (count - 1)) * plotW;
      const v = Math.max(-1, Math.min(1, samples[start + i]));
      const y = midY - v * ampScale;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.strokeStyle = '#4ecdc4';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(147, 163, 186, 0.72)';
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`Peak: ${Math.min(100, Math.round(peak * 100))} %`, width - padX - 2, padY - 2);
  }

  destroy() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._boundResize) {
      window.removeEventListener('resize', this._boundResize);
      this._boundResize = null;
    }
  }
}
