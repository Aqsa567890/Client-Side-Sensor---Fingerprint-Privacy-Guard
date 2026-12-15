/**
 * Simulated Side-Channel Attacker (tracker.js)
 *
 * Intentionally operates ONLY on standard DOM/sensor/canvas/hardware outputs
 * (i.e., whatever survives the Privacy Guard defense pipeline). It never reads
 * raw ground-truth coordinates or extension diagnostic bridges.
 */
(() => {
  'use strict';
  function fnv1aHex(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return '0x' + (h >>> 0).toString(16).padStart(8, '0');
  }
   function decimalPrecisionScore(num) {
    if (typeof num !== 'number' || Number.isNaN(num)) return 0;
    const s = String(num);
    const dot = s.indexOf('.');
    return dot === -1 ? 0 : Math.min(4, s.length - dot - 1);
  }
  class SideChannelTracker {
    constructor(arenaEl) {
      this.arenaEl = arenaEl;
      this.recentPoints = [];
      this.matchHistory = [];
      this.inferredTarget = null;
      this.confidence = 0;
      this.motionState = 'Idle';
      this.lastMotionPrecision = 0;
      this.lastEventTimes = [];
      this.fingerprint = {
        canvasHash: '—',
        cores: navigator.hardwareConcurrency || '?',
        memory: navigator.deviceMemory || '?',
        dpr: Number((window.devicePixelRatio || 1).toFixed(2)),
        uniquenessRisk: 85
      };
    }
        /**
     * Infers which UI zone the user is hovering/gazing at from protected (x, y)
     * relative to the arena bounding box.
     */
    observePointer(protX, protY, trueTarget) {
      const now = performance.now();
      this.lastEventTimes.push(now);
      if (this.lastEventTimes.length > 40) this.lastEventTimes.shift();
      this.recentPoints.push({ x: protX, y: protY, t: now });
      if (this.recentPoints.length > 14) this.recentPoints.shift();
      const zones = Array.from(this.arenaEl.querySelectorAll('.target-zone'));
      const arenaRect = this.arenaEl.getBoundingClientRect();
      let bestTarget = null;
      let bestScore = 0;
      for (const zone of zones) {
        const zr = zone.getBoundingClientRect();
        const zx = zr.left - arenaRect.left;
        const zy = zr.top - arenaRect.top;
        const zw = zr.width;
        const zh = zr.height;
        let hits = 0;
        let centralitySum = 0;
        for (const pt of this.recentPoints) {
          if (pt.x >= zx && pt.x <= zx + zw && pt.y >= zy && pt.y <= zy + zh) {
            hits++;
            const cx = zx + zw / 2;
            const cy = zy + zh / 2;
            const normDist = Math.hypot((pt.x - cx) / (zw / 2), (pt.y - cy) / (zh / 2));
            centralitySum += Math.max(0.2, 1 - normDist * 0.65);
          }
        }
        const score = hits > 0 ? (hits / this.recentPoints.length) * (centralitySum / hits) : 0;
         if (score > bestScore) {
          bestScore = score;
          bestTarget = zone.dataset.target;
        }
      }
      // Compute spatial dispersion across recent points (high jitter/quantization blurs confidence)
      let dispersion = 0;
      if (this.recentPoints.length >= 2) {
        let sumDist = 0;
        for (let i = 1; i < this.recentPoints.length; i++) {
          sumDist += Math.hypot(
            this.recentPoints[i].x - this.recentPoints[i - 1].x,
            this.recentPoints[i].y - this.recentPoints[i - 1].y
          );
        }
        dispersion = sumDist / (this.recentPoints.length - 1);
      }
      const dispersionPenalty = Math.min(0.45, dispersion / 85);
      this.inferredTarget = bestScore > 0.12 ? bestTarget : null;
      this.confidence = Math.round(Math.max(0, Math.min(99, (bestScore - dispersionPenalty * 0.5) * 100)));
      if (trueTarget) {
        this.matchHistory.push(this.inferredTarget === trueTarget ? 1 : 0);
        if (this.matchHistory.length > 60) this.matchHistory.shift();
      }
    }
    /**
     * Infers physical activity / micro-tremor state and decimal precision leakage
     * from protected motion & orientation telemetry.
     */
    observeMotion(motion, orientation) {
      if (!motion && !orientation) return;
      const ax = motion ? Number(motion.ax || 0) : 0;
      const ay = motion ? Number(motion.ay || 0) : 0;
      const az = motion ? Number(motion.az || 9.81) : 9.81;
      const beta = orientation ? Number(orientation.beta || 0) : 0;
      const dynamicMag = Math.hypot(ax, ay, az - 9.81);
      const prec = Math.max(
        decimalPrecisionScore(ax),
        decimalPrecisionScore(ay),
        decimalPrecisionScore(beta)
      );
      this.lastMotionPrecision = prec;
      if (prec === 0 && dynamicMag < 0.4) {
        this.motionState = 'Masked / Ambiguous';
      } else if (dynamicMag > 0.85 || Math.abs(beta) > 22) {
        this.motionState = 'Tilt / Active Motion';
      } else if (dynamicMag > 0.08) {
        this.motionState = 'Micro-tremor / Typing';
      } else {
        this.motionState = 'Stationary';
      }
    }
     /**
     * Executes a standard Canvas 2D + Navigator hardware fingerprint probe.
     * In Extension mode, content.js intercepts canvas.toDataURL() and navigator getters.
     * In Standalone mode, an optional local perturbation hook simulates the same defense.
     */
    probeFingerprint(canvasEl, localStandin) {
      const ctx = canvasEl.getContext('2d');
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      const grad = ctx.createLinearGradient(0, 0, canvasEl.width, 0);
      grad.addColorStop(0, '#0ea5e9');
      grad.addColorStop(0.5, '#6366f1');
      grad.addColorStop(1, '#f59e0b');
      ctx.fillStyle = grad;
      ctx.fillRect(2, 2, canvasEl.width - 4, canvasEl.height - 4);
      ctx.font = 'bold 14px sans-serif';
      ctx.fillStyle = '#0f172a';
      ctx.fillText('PrivacyGuard-FP 2026', 12, 23);
      let dataUrl = canvasEl.toDataURL();
      let cores = navigator.hardwareConcurrency || 4;
      let memory = navigator.deviceMemory || 8;
      let dpr = Number((window.devicePixelRatio || 1).toFixed(2));
      let maskedByLocal = false;
      if (localStandin) {
        const res = localStandin({ dataUrl, cores, memory, dpr });
        dataUrl = res.dataUrl;
        cores = res.cores;
        memory = res.memory;
        dpr = res.dpr;
        maskedByLocal = res.masked;
      }
       const canvasHash = fnv1aHex(dataUrl);
      const isExtActive = Boolean(
        window.__PRIVACY_GUARD_EXT__ &&
          window.__PRIVACY_GUARD_EXT__.getConfig().enabled &&
          window.__PRIVACY_GUARD_EXT__.getConfig().level !== 'off' &&
          !window.__PRIVACY_GUARD_EXT__.isAllowlisted()
      );
      let uniquenessRisk = 90;
      if (isExtActive || maskedByLocal) {
        uniquenessRisk = cores <= 2 ? 22 : cores <= 4 ? 40 : 58;
      }
      this.fingerprint = {
        canvasHash,
        cores,
        memory,
        dpr,
        uniquenessRisk
      };
      return this.fingerprint;
    }
    getTargetMatchRate() {
      if (this.matchHistory.length === 0) return 0;
      const sum = this.matchHistory.reduce((a, b) => a + b, 0);
      return Math.round((sum / this.matchHistory.length) * 100);
    }
     getObservedHz() {
      if (this.lastEventTimes.length < 2) return 0;
      const span = this.lastEventTimes[this.lastEventTimes.length - 1] - this.lastEventTimes[0];
      if (span <= 0) return 0;
      return Math.round(((this.lastEventTimes.length - 1) / span) * 1000);
    }
    /**
     * Computes overall Privacy Leakage Risk (0-100%, lower is safer).
     */
    computeLeakageRisk(activeProfile) {
      const matchRate = this.getTargetMatchRate();
      const targetLeak = (matchRate * 0.65 + this.confidence * 0.35) * 0.42;
      const spatialExposure =
        activeProfile.gridPx <= 1
          ? 20
          : Math.max(2, 20 - (activeProfile.gridPx * 0.35 + activeProfile.jitterPx * 0.45));
      const hz = Math.min(60, this.getObservedHz() || 30);
      const motionLeak =
        (this.lastMotionPrecision / 4) * 12 + (hz / 60) * 6;
      const fpLeak = (this.fingerprint.uniquenessRisk / 100) * 20;
      return Math.round(Math.max(4, Math.min(99, targetLeak + spatialExposure + motionLeak + fpLeak)));
    }
  }
  window.SideChannelTracker = SideChannelTracker;
})();