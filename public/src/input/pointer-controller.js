import {
  applySnap,
  findNearestNode,
  findNearestOvertoneNode,
  resolveLooseSnap,
  resolveOvertoneBend,
} from '../core/tuning.js';
import {
  centsToSpiralPoint,
  computeLaneRadialNorm,
  pointToMultiSpiralHit,
  pointToSpiralHit,
  resolvePointerSpiralCents,
} from '../ui/spiral-geometry.js';
import { DoubleTapDetector } from './double-tap.js';

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function shiftOvertoneNodes(nodes, offsetCents) {
  if (!Array.isArray(nodes) || nodes.length === 0 || !offsetCents) {
    return nodes;
  }
  return nodes.map((node) => ({
    ...node,
    absCents: node.absCents + offsetCents,
    nodeCents: node.nodeCents + offsetCents,
  }));
}

function shiftSnapResult(res, offsetCents) {
  if (!offsetCents || !res) {
    return res;
  }
  return {
    ...res,
    outputCents: res.outputCents + offsetCents,
    rawCents: res.rawCents + offsetCents,
    anchorCents: Number.isFinite(res.anchorCents) ? res.anchorCents + offsetCents : res.anchorCents,
    dualCents: Number.isFinite(res.dualCents) ? res.dualCents + offsetCents : res.dualCents,
    nearest: res.nearest ? { ...res.nearest, nodeCents: res.nearest.nodeCents + offsetCents } : res.nearest,
  };
}

export class PointerController {
  constructor(canvas, {
    getLayout,
    getLayouts = null,
    getDivision,
    getOvertoneNodes = null,
    getInputConfig,
    onVoiceStart,
    onVoiceMove,
    onVoiceEnd,
    onDoubleTap,
  }) {
    this.canvas = canvas;
    this.getLayout = getLayout;
    this.getLayouts = getLayouts;
    this.getDivision = getDivision;
    this.getOvertoneNodes = getOvertoneNodes;
    this.getInputConfig = getInputConfig;
    this.onVoiceStart = onVoiceStart;
    this.onVoiceMove = onVoiceMove;
    this.onVoiceEnd = onVoiceEnd;
    this.onDoubleTap = onDoubleTap;

    this.activePointers = new Map();
    this.doubleTap = new DoubleTapDetector();

    this._onPointerDown = (event) => this.handlePointerDown(event);
    this._onPointerMove = (event) => this.handlePointerMove(event);
    this._onPointerUp = (event) => this.handlePointerEnd(event);
    this._onPointerCancel = (event) => this.handlePointerCancel(event);
    this._onContextMenu = (event) => event.preventDefault();
    this._onWindowPointerUp = (event) => {
      if (this.activePointers.has(event.pointerId)) {
        this.handlePointerEnd(event);
      }
    };
    this._onWindowPointerCancel = (event) => {
      if (this.activePointers.has(event.pointerId)) {
        this.handlePointerCancel(event);
      }
    };

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerCancel);
    this.canvas.addEventListener('lostpointercapture', this._onPointerCancel);
    this.canvas.addEventListener('contextmenu', this._onContextMenu);
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerup', this._onWindowPointerUp);
      window.addEventListener('pointercancel', this._onWindowPointerCancel);
    }
  }

  _getLayouts() {
    if (typeof this.getLayouts === 'function') {
      const list = this.getLayouts();
      if (Array.isArray(list) && list.length > 0) {
        return list;
      }
    }
    return [this.getLayout()];
  }

  _localCoords(event, layout = null) {
    const rect = this.canvas.getBoundingClientRect();
    const rawX = event.clientX - rect.left;
    const rawY = event.clientY - rect.top;
    if (layout && rect.width > 0 && rect.height > 0) {
      return {
        x: (rawX / rect.width) * layout.width,
        y: (rawY / rect.height) * layout.height,
      };
    }
    return { x: rawX, y: rawY };
  }

  handlePointerDown(event) {
    event.preventDefault();
    try {
      this.canvas.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture in manchen Browsern/Synthetik-Events nicht verfügbar
    }

    const layouts = this._getLayouts();
    const baseLayout = layouts[0];
    const { x, y } = this._localCoords(event, baseLayout);
    const multiHit = pointToMultiSpiralHit(x, y, layouts);
    const helixIndex = multiHit?.helixIndex ?? 0;
    const layout = multiHit?.layout ?? baseLayout;
    const hit = multiHit ?? pointToSpiralHit(x, y, layout);
    const pitchOffset = layout.pitchOffsetCents ?? 0;

    const input = this.getInputConfig();
    const rawOvertoneNodes = this.getOvertoneNodes ? this.getOvertoneNodes() : null;
    const overtoneNodes = shiftOvertoneNodes(rawOvertoneNodes, pitchOffset);

    let snapResult;
    let overtoneAnchorIndex = null;
    if (Array.isArray(overtoneNodes) && overtoneNodes.length > 0) {
      snapResult = resolveOvertoneBend({
        rawCents: hit.rawCents,
        anchorIndex: null,
        overtoneNodes,
        bendRatioUp: input.overtoneBendRatioUp,
        bendRatioDown: input.overtoneBendRatioDown,
        snapEnabled: input.snapEnabled,
      });
      overtoneAnchorIndex = snapResult.anchorIndex;
    } else {
      const localSnap = applySnap(hit.rawCents - pitchOffset, this.getDivision(), {
        enabled: input.snapEnabled,
        radiusCents: input.snapRadiusCents,
      });
      snapResult = shiftSnapResult(localSnap, pitchOffset);
    }

    const voiceId = `ptr-${event.pointerId}-0`;
    this.activePointers.set(event.pointerId, {
      voiceSeq: 0,
      voiceId,
      dualVoiceId: `ptr-${event.pointerId}-dual`,
      dualCents: null,
      helixIndex,
      prevRawAngle: hit.rawAngle,
      prevRawCents: hit.rawCents,
      initialSnapOffset: snapResult.snapped ? (snapResult.outputCents - hit.rawCents) : 0,
      looseCatchupDir: 0,
      overtoneCatchupDir: 0,
      overtoneCatchupTriggerCents: hit.rawCents,
      anchorCents: snapResult.outputCents,
      initialSnapped: snapResult.snapped,
      initialNearest: snapResult.nearest,
      overtoneAnchorIndex,
      lastX: x,
      lastY: y,
    });

    if (this.onDoubleTap) {
      this.doubleTap.onPointerDown({
        pointerId: event.pointerId,
        x,
        y,
        timeMs: performance.now(),
        activeCount: this.activePointers.size,
      });
    }

    this.onVoiceStart?.({
      voiceId,
      pointerId: event.pointerId,
      helixIndex,
      rawCents: hit.rawCents,
      outputCents: snapResult.outputCents,
      anchorCents: snapResult.snapped ? snapResult.outputCents : null,
      snapped: snapResult.snapped,
      nearest: snapResult.nearest,
      radialNorm: computeLaneRadialNorm(hit.dist, snapResult.outputCents, layout),
      x,
      y,
      source: 'pointer',
    });
  }

  handlePointerMove(event) {
    const entry = this.activePointers.get(event.pointerId);
    if (!entry) {
      return;
    }
    event.preventDefault();

    const layouts = this._getLayouts();
    const baseLayout = layouts[0];
    const { x, y } = this._localCoords(event, baseLayout);
    if (this.onDoubleTap) {
      this.doubleTap.onPointerMove({ pointerId: event.pointerId, x, y });
    }
    entry.lastX = x;
    entry.lastY = y;

    this._evaluatePointerAt(event.pointerId, entry, x, y, { isRotationRefresh: false });
  }

  refreshActivePointers() {
    for (const [pointerId, entry] of Array.from(this.activePointers.entries())) {
      if (!Number.isFinite(entry.lastX) || !Number.isFinite(entry.lastY)) {
        continue;
      }
      this._evaluatePointerAt(pointerId, entry, entry.lastX, entry.lastY, { isRotationRefresh: true });
    }
  }

  _evaluatePointerAt(pointerId, entry, x, y, { isRotationRefresh = false } = {}) {
    const layouts = this._getLayouts();
    const baseLayout = layouts[0];
    let layout = layouts[entry.helixIndex ?? 0] ?? baseLayout;
    const hit = pointToSpiralHit(x, y, layout);
    let draggedRawCents = isRotationRefresh
      ? hit.rawCents
      : resolvePointerSpiralCents({
        x,
        y,
        hit,
        prevRawAngle: entry.prevRawAngle,
        prevRawCents: entry.prevRawCents,
        layout,
      });

    // Optionaler Helix-Wechsel bei Mehrfach-Helixen mit Hysterese (nur beim Ziehen)
    if (!isRotationRefresh && layouts.length > 1) {
      const bestHit = pointToMultiSpiralHit(x, y, layouts);
      const currPt = centsToSpiralPoint(draggedRawCents, layout);
      const distToCurr = Math.hypot(x - currPt.x, y - currPt.y);
      const switchHysteresis = Math.min(14, (layout.laneSpacing ?? layout.turnSpacing) * 0.16);
      if (bestHit && bestHit.helixIndex !== entry.helixIndex && bestHit.distToCurve + switchHysteresis < distToCurr) {
        entry.helixIndex = bestHit.helixIndex;
        layout = bestHit.layout;
        draggedRawCents = bestHit.rawCents;
        entry.initialSnapOffset = 0;
        entry.looseCatchupDir = 0;
        entry.overtoneCatchupDir = 0;
        entry.overtoneAnchorIndex = null;
      }
    }

    const pitchOffset = layout.pitchOffsetCents ?? 0;
    entry.prevRawAngle = hit.rawAngle;
    entry.prevRawCents = draggedRawCents;

    const input = this.getInputConfig();
    const rawOvertoneNodes = this.getOvertoneNodes ? this.getOvertoneNodes() : null;
    const overtoneNodes = shiftOvertoneNodes(rawOvertoneNodes, pitchOffset);
    let snapResult;
    let anchorCents = null;

    if (Array.isArray(overtoneNodes) && overtoneNodes.length > 0) {
      if (entry.overtoneCatchupDir !== 0 && input.snapEnabled && entry.overtoneAnchorIndex !== null) {
        const anchorNode = overtoneNodes[entry.overtoneAnchorIndex];
        if (anchorNode) {
          const reached = entry.overtoneCatchupDir > 0
            ? draggedRawCents >= anchorNode.absCents
            : draggedRawCents <= anchorNode.absCents;
          const reversed = entry.overtoneCatchupDir > 0
            ? draggedRawCents < entry.overtoneCatchupTriggerCents - 15
            : draggedRawCents > entry.overtoneCatchupTriggerCents + 15;
          if (reached || reversed) {
            entry.overtoneCatchupDir = 0;
          } else {
            snapResult = {
              snapped: true,
              snappedToNewAnchor: false,
              dualCents: null,
              outputCents: anchorNode.absCents,
              rawCents: draggedRawCents,
              anchorIndex: entry.overtoneAnchorIndex,
              anchorCents: anchorNode.absCents,
              nearest: {
                nodeCents: anchorNode.absCents,
                octave: anchorNode.octave,
                stepIndex: anchorNode.stepIndex,
                partial: anchorNode.partial,
                index: entry.overtoneAnchorIndex,
                label: `#${anchorNode.partial}`,
                deltaCents: draggedRawCents - anchorNode.absCents,
              },
            };
            anchorCents = anchorNode.absCents;
          }
        } else {
          entry.overtoneCatchupDir = 0;
        }
      }

      if (!snapResult) {
        snapResult = resolveOvertoneBend({
          rawCents: draggedRawCents,
          anchorIndex: entry.overtoneAnchorIndex,
          overtoneNodes,
          bendRatioUp: input.overtoneBendRatioUp,
          bendRatioDown: input.overtoneBendRatioDown,
          snapEnabled: input.snapEnabled,
        });
        entry.overtoneAnchorIndex = snapResult.anchorIndex;
        anchorCents = snapResult.anchorCents ?? null;
        if (snapResult.snappedToNewAnchor) {
          entry.overtoneCatchupDir = snapResult.anchorCents > draggedRawCents
            ? 1
            : (snapResult.anchorCents < draggedRawCents ? -1 : 0);
          entry.overtoneCatchupTriggerCents = draggedRawCents;
        }
      }
    } else if (input.snapEnabled && input.looseSnap && entry.initialSnapped) {
      if (entry.looseCatchupDir !== 0) {
        const reached = entry.looseCatchupDir > 0
          ? draggedRawCents >= entry.anchorCents
          : draggedRawCents <= entry.anchorCents;
        const retreated = Math.abs(draggedRawCents - entry.anchorCents) > Math.max(1, Number(input.snapRadiusCents) || 0);
        if (reached || retreated) {
          entry.looseCatchupDir = 0;
        }
      }

      if (entry.looseCatchupDir !== 0) {
        snapResult = {
          snapped: true,
          snappedToNewAnchor: false,
          dualCents: null,
          outputCents: entry.anchorCents,
          rawCents: draggedRawCents,
          anchorCents: entry.anchorCents,
          nearest: {
            ...entry.initialNearest,
            deltaCents: draggedRawCents - entry.anchorCents,
          },
        };
        anchorCents = entry.anchorCents;
      } else {
        const bentCents = clamp(draggedRawCents + entry.initialSnapOffset, layout.minCents, layout.maxCents);
        const localSnap = resolveLooseSnap({
          bentCents: bentCents - pitchOffset,
          anchorCents: entry.anchorCents - pitchOffset,
          division: this.getDivision(),
          snapRadiusCents: input.snapRadiusCents,
        });
        snapResult = shiftSnapResult(localSnap, pitchOffset);
        anchorCents = snapResult.anchorCents;
        if (snapResult.snappedToNewAnchor) {
          entry.initialSnapOffset = 0;
          entry.looseCatchupDir = snapResult.anchorCents > draggedRawCents
            ? 1
            : (snapResult.anchorCents < draggedRawCents ? -1 : 0);
        }
      }
    } else {
      const localSnap = applySnap(draggedRawCents - pitchOffset, this.getDivision(), {
        enabled: input.snapEnabled,
        radiusCents: input.snapRadiusCents,
      });
      snapResult = shiftSnapResult(localSnap, pitchOffset);
      anchorCents = snapResult.snapped ? snapResult.outputCents : null;
    }

    const radialNorm = computeLaneRadialNorm(hit.dist, draggedRawCents, layout);

    if (snapResult.snappedToNewAnchor) {
      this.onVoiceEnd?.({
        voiceId: entry.voiceId,
        pointerId,
        helixIndex: entry.helixIndex,
        source: 'pointer',
      });
      entry.voiceSeq += 1;
      entry.voiceId = `ptr-${pointerId}-${entry.voiceSeq}`;
      entry.anchorCents = snapResult.anchorCents;
      entry.initialNearest = snapResult.nearest;

      this.onVoiceStart?.({
        voiceId: entry.voiceId,
        pointerId,
        helixIndex: entry.helixIndex,
        rawCents: draggedRawCents,
        outputCents: snapResult.outputCents,
        anchorCents: snapResult.anchorCents,
        snapped: snapResult.snapped,
        nearest: snapResult.nearest,
        radialNorm,
        x,
        y,
        source: 'pointer',
      });
    } else {
      this.onVoiceMove?.({
        voiceId: entry.voiceId,
        pointerId,
        helixIndex: entry.helixIndex,
        rawCents: draggedRawCents,
        outputCents: snapResult.outputCents,
        anchorCents,
        snapped: snapResult.snapped,
        nearest: snapResult.nearest,
        radialNorm,
        x,
        y,
        source: 'pointer',
      });
    }

    const dualCents = Number.isFinite(snapResult.dualCents) ? snapResult.dualCents : null;
    if (dualCents !== null) {
      const dualNearest = Array.isArray(overtoneNodes) && overtoneNodes.length > 0
        ? findNearestOvertoneNode(dualCents, overtoneNodes)
        : (() => {
          const n = findNearestNode(dualCents - pitchOffset, this.getDivision());
          return { ...n, nodeCents: n.nodeCents + pitchOffset };
        })();
      const dualPayload = {
        voiceId: entry.dualVoiceId,
        pointerId,
        helixIndex: entry.helixIndex,
        rawCents: draggedRawCents,
        outputCents: dualCents,
        anchorCents: dualCents,
        snapped: true,
        nearest: dualNearest,
        radialNorm,
        x,
        y,
        isDual: true,
        source: 'pointer',
      };
      if (entry.dualCents === null) {
        this.onVoiceStart?.(dualPayload);
      } else {
        this.onVoiceMove?.(dualPayload);
      }
      entry.dualCents = dualCents;
    } else if (entry.dualCents !== null) {
      this.onVoiceEnd?.({
        voiceId: entry.dualVoiceId,
        pointerId,
        helixIndex: entry.helixIndex,
        isDual: true,
        source: 'pointer',
      });
      entry.dualCents = null;
    }
  }

  handlePointerEnd(event) {
    const entry = this.activePointers.get(event.pointerId);
    if (!entry) {
      return;
    }
    const { x, y } = this._localCoords(event, this.getLayout());
    this.activePointers.delete(event.pointerId);
    this.onVoiceEnd?.({
      voiceId: entry.voiceId,
      pointerId: event.pointerId,
      helixIndex: entry.helixIndex,
      source: 'pointer',
    });
    if (entry.dualCents !== null) {
      this.onVoiceEnd?.({
        voiceId: entry.dualVoiceId,
        pointerId: event.pointerId,
        helixIndex: entry.helixIndex,
        isDual: true,
        source: 'pointer',
      });
    }

    if (this.onDoubleTap && this.doubleTap.onPointerUp({
      pointerId: event.pointerId,
      x,
      y,
      timeMs: performance.now(),
    })) {
      this.onDoubleTap({ x, y });
    }
  }

  handlePointerCancel(event) {
    const entry = this.activePointers.get(event.pointerId);
    if (!entry) {
      return;
    }
    this.activePointers.delete(event.pointerId);
    this.doubleTap.onPointerCancel(event.pointerId);
    this.onVoiceEnd?.({
      voiceId: entry.voiceId,
      pointerId: event.pointerId,
      helixIndex: entry.helixIndex,
      source: 'pointer',
    });
    if (entry.dualCents !== null) {
      this.onVoiceEnd?.({
        voiceId: entry.dualVoiceId,
        pointerId: event.pointerId,
        helixIndex: entry.helixIndex,
        isDual: true,
        source: 'pointer',
      });
    }
  }

  clearAll() {
    this.activePointers.clear();
    this.doubleTap.reset();
  }

  destroy() {
    this.clearAll();
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerCancel);
    this.canvas.removeEventListener('lostpointercapture', this._onPointerCancel);
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', this._onWindowPointerUp);
      window.removeEventListener('pointercancel', this._onWindowPointerCancel);
    }
  }
}
