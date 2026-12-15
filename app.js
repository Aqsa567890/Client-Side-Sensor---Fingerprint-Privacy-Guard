/** 
 * Sandbox Application Controller (app.js)
 *
 * Orchestrates:
 *  - Live pointer/gaze & simulated desktop motion/orientation streams
 *  - Standalone local defense pipeline (when the MV3 extension is not loaded)
 *    OR seamless synchronization with the MV3 extension diagnostic snapshot
 *  - Before vs. After coordinate/sensor visualization on <canvas>
 *  - Privacy Leakage Risk vs. UX Smoothness / Latency measurement
 *  - JSON trace import, sample trace loading, and trace export
 */
(() => {
  'use strict';
  const PROFILES = {
    off: {
      gridPx: 1,
      jitterPx: 0,
      rateLimitMs: 0,
      motionDecimals: 4,
      motionJitter: 0,
      canvasNoise: 0,
      hardwareMask: false
    },
    light: {
      gridPx: 6,
      jitterPx: 3,
      rateLimitMs: 16,
      motionDecimals: 2,
      motionJitter: 0.02,
      canvasNoise: 1,
      hardwareMask: false
    },
    balanced: {
      gridPx: 16,
      jitterPx: 6,
      rateLimitMs: 33,
      motionDecimals: 1,
      motionJitter: 0.08,
      canvasNoise: 2,
      hardwareMask: true,
      cores: 4,
      memory: 4,
      dpr: null
    },
    strict: {
      gridPx: 36,
      jitterPx: 14,
      rateLimitMs: 66,
      motionDecimals: 0,
      motionJitter: 0.25,
      canvasNoise: 4,
      hardwareMask: true,
      cores: 2,
      memory: 2,
      dpr: 1
    }
  };

  // Embedded fallback matching ../sample_trace.json so 1-click demo works even on file://
  const EMBEDDED_SAMPLE_TRACE = {
    version: '1.0',
    name: 'Sample Gaze + Motion Interaction Trace',
    viewport: { width: 720, height: 360 },
    samples: [
      { t: 0, x: 110, y: 85, trueTarget: 'auth', motion: { ax: 0.03, ay: -0.02, az: 9.81 }, orientation: { alpha: 140.12, beta: 14.42, gamma: -3.11 } },
      { t: 30, x: 118, y: 92, trueTarget: 'auth', motion: { ax: 0.05, ay: -0.01, az: 9.82 }, orientation: { alpha: 140.28, beta: 14.55, gamma: -3.05 } },
      { t: 60, x: 126, y: 96, trueTarget: 'auth', motion: { ax: 0.04, ay: 0.02, az: 9.8 }, orientation: { alpha: 140.44, beta: 14.61, gamma: -2.98 } },
      { t: 90, x: 195, y: 98, trueTarget: 'auth', motion: { ax: 0.14, ay: 0.07, az: 9.84 }, orientation: { alpha: 141.05, beta: 15.12, gamma: -2.41 } },
      { t: 120, x: 280, y: 96, trueTarget: 'health', motion: { ax: 0.22, ay: 0.11, az: 9.87 }, orientation: { alpha: 142.3, beta: 16.08, gamma: -1.85 } },
      { t: 150, x: 350, y: 94, trueTarget: 'health', motion: { ax: 0.18, ay: 0.06, az: 9.83 }, orientation: { alpha: 142.9, beta: 16.45, gamma: -1.62 } },
      { t: 180, x: 362, y: 99, trueTarget: 'health', motion: { ax: 0.06, ay: -0.03, az: 9.81 }, orientation: { alpha: 143.1, beta: 16.51, gamma: -1.58 } },
      { t: 210, x: 368, y: 103, trueTarget: 'health', motion: { ax: 0.04, ay: -0.02, az: 9.8 }, orientation: { alpha: 143.18, beta: 16.49, gamma: -1.6 } },
      { t: 240, x: 460, y: 102, trueTarget: 'finance', motion: { ax: 0.26, ay: 0.09, az: 9.89 }, orientation: { alpha: 144.8, beta: 17.32, gamma: -0.92 } },
      { t: 270, x: 565, y: 95, trueTarget: 'finance', motion: { ax: 0.19, ay: 0.04, az: 9.85 }, orientation: { alpha: 145.6, beta: 17.9, gamma: -0.45 } },
      { t: 300, x: 582, y: 104, trueTarget: 'finance', motion: { ax: 0.05, ay: 0.01, az: 9.81 }, orientation: { alpha: 145.75, beta: 17.95, gamma: -0.41 } },
      { t: 330, x: 588, y: 165, trueTarget: 'finance', motion: { ax: -0.11, ay: 0.34, az: 9.91 }, orientation: { alpha: 146.12, beta: 21.4, gamma: 0.85 } },
      { t: 360, x: 585, y: 245, trueTarget: 'settings', motion: { ax: -0.18, ay: 0.48, az: 9.95 }, orientation: { alpha: 146.45, beta: 24.8, gamma: 1.92 } },
      { t: 390, x: 575, y: 268, trueTarget: 'settings', motion: { ax: -0.04, ay: 0.12, az: 9.82 }, orientation: { alpha: 146.52, beta: 25.05, gamma: 2.04 } },
      { t: 420, x: 470, y: 268, trueTarget: 'ad', motion: { ax: -0.32, ay: -0.05, az: 9.86 }, orientation: { alpha: 144.2, beta: 24.3, gamma: 1.12 } },
      { t: 450, x: 365, y: 264, trueTarget: 'ad', motion: { ax: -0.28, ay: -0.03, az: 9.84 }, orientation: { alpha: 142.85, beta: 23.6, gamma: 0.48 } },
      { t: 480, x: 356, y: 266, trueTarget: 'ad', motion: { ax: -0.03, ay: 0.01, az: 9.81 }, orientation: { alpha: 142.7, beta: 23.52, gamma: 0.44 } },
      { t: 510, x: 245, y: 266, trueTarget: 'search', motion: { ax: -0.35, ay: -0.02, az: 9.87 }, orientation: { alpha: 140.9, beta: 22.1, gamma: -0.78 } },
      { t: 540, x: 135, y: 265, trueTarget: 'search', motion: { ax: -0.21, ay: 0.01, az: 9.83 }, orientation: { alpha: 139.6, beta: 21.4, gamma: -1.42 } },
      { t: 570, x: 122, y: 260, trueTarget: 'search', motion: { ax: -0.02, ay: 0.02, az: 9.81 }, orientation: { alpha: 139.45, beta: 21.35, gamma: -1.48 } }
    ]
  };

  // DOM References
  const arena = document.getElementById('arena');
  const overlayCanvas = document.getElementById('overlayCanvas');
  const ctx = overlayCanvas.getContext('2d');
  const fpProbeCanvas = document.getElementById('fpProbeCanvas');
  const guardSourceBadge = document.getElementById('guardSourceBadge');
  const seedBadge = document.getElementById('seedBadge');
  const levelButtons = Array.from(document.querySelectorAll('#levelSelector .seg-btn'));
  const simMotionToggle = document.getElementById('simMotionToggle');
  const rotateSeedBtn = document.getElementById('rotateSeedBtn');
  const loadSampleBtn = document.getElementById('loadSampleBtn');
  const importTraceInput = document.getElementById('importTraceInput');
  const exportTraceBtn = document.getElementById('exportTraceBtn');
  const playPauseBtn = document.getElementById('playPauseBtn');
  const probeFpBtn = document.getElementById('probeFpBtn');
  const clearLogBtn = document.getElementById('clearLogBtn');
  const rawPointerVal = document.getElementById('rawPointerVal');
  const protPointerVal = document.getElementById('protPointerVal');
  const spatialDeltaVal = document.getElementById('spatialDeltaVal');
  const gridMetaVal = document.getElementById('gridMetaVal');
  const rawMotionVal = document.getElementById('rawMotionVal');
  const protMotionVal = document.getElementById('protMotionVal');
  const motionMetaVal = document.getElementById('motionMetaVal');
  const motionSourceVal = document.getElementById('motionSourceVal');
  const rawOrientVal = document.getElementById('rawOrientVal');
  const protOrientVal = document.getElementById('protOrientVal');
  const rateMetaVal = document.getElementById('rateMetaVal');
  const hzVal = document.getElementById('hzVal');
  const uxLatencyVal = document.getElementById('uxLatencyVal');
  const leakageScoreVal = document.getElementById('leakageScoreVal');
  const leakageBar = document.getElementById('leakageBar');
  const utilityScoreVal = document.getElementById('utilityScoreVal');
  const utilityBar = document.getElementById('utilityBar');
  const matchRateVal = document.getElementById('matchRateVal');
  const effectiveHzVal = document.getElementById('effectiveHzVal');
  const frameTimeVal = document.getElementById('frameTimeVal');
  const trueTargetVal = document.getElementById('trueTargetVal');
  const inferredTargetVal = document.getElementById('inferredTargetVal');
  const inferenceConfVal = document.getElementById('inferenceConfVal');
  const motionInferenceVal = document.getElementById('motionInferenceVal');
  const fpCanvasHash = document.getElementById('fpCanvasHash');
  const fpHardware = document.getElementById('fpHardware');
  const jsonTelemetryEl = document.getElementById('jsonTelemetry');
  const eventLogEl = document.getElementById('eventLog');
  const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));

  // State
  const tracker = new window.SideChannelTracker(arena);
  let localLevel = 'balanced';
  let localSeed = loadOrCreateLocalSeed();
  let lastLocalEmit = { pointer: 0, motion: 0 };
  let streamCounters = { total: 0, dropped: 0 };
  let realDeviceSensorActive = false;
  let rawTrail = [];
  let protTrail = [];
  let currentRaw = { x: 180, y: 140, motion: { ax: 0.02, ay: -0.01, az: 9.81 }, orientation: { alpha: 140, beta: 15, gamma: -2 } };
  let currentProt = { x: 180, y: 140, motion: { ax: 0.02, ay: -0.01, az: 9.81 }, orientation: { alpha: 140, beta: 15, gamma: -2 } };
  let currentTrueTarget = null;
  let uxLatencyMs = 0.4;
  let recordedTrace = [];
  // Trace Playback state
  let loadedTrace = null;
  let tracePlaying = false;
  let traceIndex = 0;
  let lastTraceTick = 0;
    
  // -------------------------------------------------------------------------
  // Per-Session Seed & Local Defense Helpers (mirrors content.js)
  // -------------------------------------------------------------------------
  function loadOrCreateLocalSeed() {
    try {
      const key = '__pg_sandbox_seed__';
      const existing = window.sessionStorage.getItem(key);
      if (existing) {
        const n = parseInt(existing, 10);
        if (!Number.isNaN(n) && n > 0) return n >>> 0;
      }
      const created = (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
      window.sessionStorage.setItem(key, String(created));
      return created;
    } catch {
      return 0x4a7c91e3;
    }
  }
  function hash32(seed, a, b, c) {
    let h = (seed ^ Math.imul(a | 0, 0x9e3779b1)) >>> 0;
    h = Math.imul(h ^ (b | 0), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (c | 0), 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function getExtBridge() {
    return window.__PRIVACY_GUARD_EXT__ || null;
  }
  function isExtEnforcing() {
    const ext = getExtBridge();
    if (!ext) return false;
    const cfg = ext.getConfig();
    return Boolean(cfg.enabled && cfg.level !== 'off' && !ext.isAllowlisted());
  }
  function getActiveLevel() {
    const ext = getExtBridge();
    if (ext) {
      const cfg = ext.getConfig();
      if (!cfg.enabled || ext.isAllowlisted()) return 'off';
      return cfg.level;
    }
    return localLevel;
  }
  function getActiveSeed() {
    const ext = getExtBridge();
    return ext ? ext.getSessionSeed() : localSeed;
  }
  function protectCoordsLocal(rawX, rawY, profile, seed) {
    if (profile.gridPx <= 1 && profile.jitterPx <= 0) return { x: rawX, y: rawY };
    const g = profile.gridPx;
    const offX = hash32(seed, 11, 23, 0) * g;
    const offY = hash32(seed, 37, 53, 0) * g;
    const qx = Math.floor((rawX + offX) / g) * g + g * 0.5 - offX;
    const qy = Math.floor((rawY + offY) / g) * g + g * 0.5 - offY;
    const jx = (hash32(seed, Math.round(qx), Math.round(qy), 1) - 0.5) * 2 * profile.jitterPx;
    const jy = (hash32(seed, Math.round(qx), Math.round(qy), 2) - 0.5) * 2 * profile.jitterPx;
    return {
      x: Math.round((qx + jx) * 10) / 10,
      y: Math.round((qy + jy) * 10) / 10
    };
  }
  function protectMotionScalarLocal(val, profile, seed, channelId, timeBucket) {
    if (profile.motionDecimals >= 4 && profile.motionJitter === 0) return val;
    const factor = Math.pow(10, profile.motionDecimals);
    const rounded = Math.round(val * factor) / factor;
    const jitter = (hash32(seed, channelId, timeBucket, 9) - 0.5) * 2 * profile.motionJitter;
    return Math.round((rounded + jitter) * factor) / factor;
  }
  function protectMotionLocal(rawM, rawO, profile, seed) {
    const bucket = Math.floor(Date.now() / 250);
    return {
      motion: {
        ax: protectMotionScalarLocal(rawM.ax, profile, seed, 100, bucket),
        ay: protectMotionScalarLocal(rawM.ay, profile, seed, 101, bucket),
        az: protectMotionScalarLocal(rawM.az, profile, seed, 102, bucket)
      },
      orientation: {
        alpha: protectMotionScalarLocal(rawO.alpha, profile, seed, 400, bucket),
        beta: protectMotionScalarLocal(rawO.beta, profile, seed, 401, bucket),
        gamma: protectMotionScalarLocal(rawO.gamma, profile, seed, 402, bucket)
      }
    };
  }
  // -------------------------------------------------------------------------
  // Logging & Target Hit-Testing
  // -------------------------------------------------------------------------
  function addLog(message) {
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    const ts = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    entry.innerHTML = `<span class="log-time">${ts}</span>${escapeHtml(message)}`;
    eventLogEl.prepend(entry);
    while (eventLogEl.children.length > 60) {
      eventLogEl.removeChild(eventLogEl.lastChild);
    }
  }
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  function detectTrueTargetAt(arenaX, arenaY) {
    const arenaRect = arena.getBoundingClientRect();
    const zones = arena.querySelectorAll('.target-zone');
    for (const z of zones) {
      const zr = z.getBoundingClientRect();
      const x0 = zr.left - arenaRect.left;
      const y0 = zr.top - arenaRect.top;
      if (arenaX >= x0 && arenaX <= x0 + zr.width && arenaY >= y0 && arenaY <= y0 + zr.height) {
        return z.dataset.target;
      }
    }
    return null;
  }
  function recordSample(rawX, rawY, trueTarget, motion, orientation) {
    recordedTrace.push({
      t: recordedTrace.length * 30,
      x: Math.round(rawX * 10) / 10,
      y: Math.round(rawY * 10) / 10,
      trueTarget: trueTarget || null,
      motion,
      orientation
    });
    if (recordedTrace.length > 300) recordedTrace.shift();
  }
  // -------------------------------------------------------------------------
  // Pointer Pipeline (Live Mouse/Pointer + Trace Playback)
  // -------------------------------------------------------------------------
  function handleRawAndProtectedSample(rawX, rawY, motion, orientation, trueTargetOverride, isFromExt) {
    const t0 = performance.now();
    const level = getActiveLevel();
    const profile = PROFILES[level] || PROFILES.balanced;
    const seed = getActiveSeed();
    currentRaw = { x: rawX, y: rawY, motion, orientation };
    const trueTarget = trueTargetOverride !== undefined ? trueTargetOverride : detectTrueTargetAt(rawX, rawY);
    currentTrueTarget = trueTarget;
    rawTrail.push({ x: rawX, y: rawY });
    if (rawTrail.length > 26) rawTrail.shift();
    if (!isFromExt) {
      streamCounters.total++;
      const now = performance.now();
      const rateBlocked = profile.rateLimitMs > 0 && now - lastLocalEmit.pointer < profile.rateLimitMs;
      if (rateBlocked) {
        streamCounters.dropped++;
      } else {
        lastLocalEmit.pointer = now;
        const protPt = protectCoordsLocal(rawX, rawY, profile, seed);
        const protMO = protectMotionLocal(motion, orientation, profile, seed);
        currentProt = {
          x: protPt.x,
          y: protPt.y,
          motion: protMO.motion,
          orientation: protMO.orientation
        };
        protTrail.push({ x: protPt.x, y: protPt.y });
        if (protTrail.length > 26) protTrail.shift();
        tracker.observePointer(protPt.x, protPt.y, trueTarget);
        tracker.observeMotion(protMO.motion, protMO.orientation);
      }
    }
    recordSample(rawX, rawY, trueTarget, motion, orientation);
    uxLatencyMs = Math.max(0.1, Number((performance.now() - t0).toFixed(2)));
  }
  // Live Pointer listener on #arena
  // Note: When MV3 extension is active, content.js intercepts this listener's
  // event.clientX/Y AND drops rate-limited events before this callback executes!
  arena.addEventListener('pointermove', (evt) => {
    if (tracePlaying) return;
    const rect = arena.getBoundingClientRect();
    const ext = getExtBridge();
    if (ext) {
      // Event reached tracker/page => NOT dropped by content.js
      const protX = Math.max(0, Math.min(rect.width, evt.clientX - rect.left));
      const protY = Math.max(0, Math.min(rect.height, evt.clientY - rect.top));
      const snap = ext.getSnapshot();
      const rawPt = snap.stats.lastRawPointer;
      const rawX = rawPt ? Math.max(0, Math.min(rect.width, rawPt.x - rect.left)) : protX;
      const rawY = rawPt ? Math.max(0, Math.min(rect.height, rawPt.y - rect.top)) : protY;
      const t0 = performance.now();
      currentTrueTarget = detectTrueTargetAt(rawX, rawY);
      currentProt.x = protX;
      currentProt.y = protY;
      protTrail.push({ x: protX, y: protY });
      if (protTrail.length > 26) protTrail.shift();
      tracker.observePointer(protX, protY, currentTrueTarget);
      uxLatencyMs = Math.max(0.1, Number((performance.now() - t0).toFixed(2)));
      recordSample(rawX, rawY, currentTrueTarget, currentRaw.motion, currentRaw.orientation);
    } else {
      const rawX = Math.max(0, Math.min(rect.width, evt.clientX - rect.left));
      const rawY = Math.max(0, Math.min(rect.height, evt.clientY - rect.top));
      handleRawAndProtectedSample(rawX, rawY, currentRaw.motion, currentRaw.orientation, undefined, false);
    }
  });
   // Real DeviceMotion / DeviceOrientation listeners (when hardware sensors exist)
  window.addEventListener('devicemotion', (evt) => {
    const a = evt.accelerationIncludingGravity || evt.acceleration;
    if (!a || (a.x === null && a.y === null && a.z === null)) return;
    realDeviceSensorActive = true;
    const m = { ax: Number(a.x || 0), ay: Number(a.y || 0), az: Number(a.z || 9.81) };
    if (getExtBridge()) {
      currentProt.motion = m;
      tracker.observeMotion(m, currentProt.orientation);
    } else {
      const profile = PROFILES[getActiveLevel()];
      const prot = protectMotionLocal(m, currentRaw.orientation, profile, getActiveSeed());
      currentRaw.motion = m;
      currentProt.motion = prot.motion;
      tracker.observeMotion(prot.motion, currentProt.orientation);
    }
  });
   window.addEventListener('deviceorientation', (evt) => {
    if (evt.alpha === null && evt.beta === null && evt.gamma === null) return;
    realDeviceSensorActive = true;
    const o = { alpha: Number(evt.alpha || 0), beta: Number(evt.beta || 0), gamma: Number(evt.gamma || 0) };
    if (getExtBridge()) {
      currentProt.orientation = o;
      tracker.observeMotion(currentProt.motion, o);
    } else {
      const profile = PROFILES[getActiveLevel()];
      const prot = protectMotionLocal(currentRaw.motion, o, profile, getActiveSeed());
      currentRaw.orientation = o;
      currentProt.orientation = prot.orientation;
      tracker.observeMotion(currentProt.motion, prot.orientation);
    }
  });

// -------------------------------------------------------------------------
  // Simulated Desktop Motion Fallback
  // -------------------------------------------------------------------------
  function generateSimulatedMotion(tSec) {
    const ax = Number((Math.sin(tSec * 3.1) * 0.14 + Math.cos(tSec * 7.4) * 0.04).toFixed(4));
    const ay = Number((Math.cos(tSec * 2.4) * 0.11 + Math.sin(tSec * 6.2) * 0.03).toFixed(4));
    const az = Number((9.81 + Math.sin(tSec * 1.9) * 0.05).toFixed(4));
    const alpha = Number((142 + Math.sin(tSec * 0.7) * 6.5).toFixed(3));
    const beta = Number((18 + Math.cos(tSec * 0.9) * 5.2).toFixed(3));
    const gamma = Number((-2.5 + Math.sin(tSec * 1.2) * 3.4).toFixed(3));
    return {
      motion: { ax, ay, az },
      orientation: { alpha, beta, gamma }
    };
  }
  // -------------------------------------------------------------------------
  // Fingerprint Probe Execution (Extension or Local Stand-In)
  // -------------------------------------------------------------------------
  function runFingerprintProbe() {
    const ext = getExtBridge();
    const level = getActiveLevel();
    const profile = PROFILES[level] || PROFILES.balanced;
    const seed = getActiveSeed();
    const localStandin = ext
      ? null
      : ({ dataUrl, cores, memory, dpr }) => {
          if (level === 'off') return { dataUrl, cores, memory, dpr, masked: false };
          // Simulate deterministic per-session canvas hash shift & hardware bucketing
          const perturbed = dataUrl + `#pg:${seed}:${profile.canvasNoise}`;
          return {
            dataUrl: perturbed,
            cores: profile.hardwareMask && profile.cores ? profile.cores : cores,
            memory: profile.hardwareMask && profile.memory ? profile.memory : memory,
            dpr: profile.hardwareMask && profile.dpr ? profile.dpr : dpr,
            masked: true
          };
        };
        const fp = tracker.probeFingerprint(fpProbeCanvas, localStandin);
    fpCanvasHash.textContent = fp.canvasHash;
    fpHardware.textContent = `${fp.cores} cores · ${fp.memory} GB · DPR ${fp.dpr}`;
  }
  // -------------------------------------------------------------------------
  // Canvas Overlay Rendering + Metrics Update Loop
  // -------------------------------------------------------------------------
  function resizeCanvas() {
    const rect = arena.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    overlayCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
    overlayCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  function drawArenaOverlay(profile, width, height) {
    ctx.clearRect(0, 0, width, height);
    // Draw subtle quantization grid when gridPx >= 6
    if (profile.gridPx >= 6) {
      const seed = getActiveSeed();
      const g = profile.gridPx;
      const offX = hash32(seed, 11, 23, 0) * g;
      const offY = hash32(seed, 37, 53, 0) * g;
      ctx.strokeStyle = 'rgba(142, 163, 196, 0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -offX; x < width; x += g) {
        if (x < 0) continue;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = -offY; y < height; y += g) {
        if (y < 0) continue;
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
    }
    // Draw raw trail (cyan)
    if (rawTrail.length > 1) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      rawTrail.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }
    // Draw protected trail (amber)
    if (protTrail.length > 1) {
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      protTrail.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }
    // Connecting error vector line between Raw and Protected
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(currentRaw.x, currentRaw.y);
    ctx.lineTo(currentProt.x, currentProt.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Raw dot
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(currentRaw.x, currentRaw.y, 5, 0, Math.PI * 2);
    ctx.fill();
    // Protected ring
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(currentProt.x, currentProt.y, 8, 0, Math.PI * 2);
    ctx.stroke();
  }
  function updateUIAndMetrics(nowMs) {
    const ext = getExtBridge();
    const level = getActiveLevel();
    const profile = PROFILES[level] || PROFILES.balanced;
    const seed = getActiveSeed();
    const rect = arena.getBoundingClientRect();
    // Sync badge & level UI with extension if present
    if (ext) {
      const cfg = ext.getConfig();
      const allowlisted = ext.isAllowlisted();
      guardSourceBadge.className = 'badge badge-ext';
      guardSourceBadge.textContent = allowlisted
        ? 'Guard: MV3 Extension (Allowlisted)'
        : cfg.enabled
          ? `Guard: MV3 Extension (${cfg.level})`
          : 'Guard: MV3 Extension (Paused)';
      // Pull latest raw pointer from extension diagnostic bridge so raw cursor stays accurate even when rate-limited
      const snap = ext.getSnapshot();
      if (snap.stats.lastRawPointer && !tracePlaying) {
        const rx = Math.max(0, Math.min(rect.width, snap.stats.lastRawPointer.x - rect.left));
        const ry = Math.max(0, Math.min(rect.height, snap.stats.lastRawPointer.y - rect.top));
        currentRaw.x = rx;
        currentRaw.y = ry;
        if (
          rawTrail.length === 0 ||
          Math.hypot(rx - rawTrail[rawTrail.length - 1].x, ry - rawTrail[rawTrail.length - 1].y) > 1
        ) {
          rawTrail.push({ x: rx, y: ry });
          if (rawTrail.length > 26) rawTrail.shift();
        }
      }
      if (snap.stats.lastProtectedPointer && !tracePlaying) {
        currentProt.x = Math.max(0, Math.min(rect.width, snap.stats.lastProtectedPointer.x - rect.left));
        currentProt.y = Math.max(0, Math.min(rect.height, snap.stats.lastProtectedPointer.y - rect.top));
      }
    } else {
      guardSourceBadge.className = 'badge badge-local';
      guardSourceBadge.textContent = `Guard: Sandbox Engine (${level})`;
    }
     seedBadge.textContent = `Seed: 0x${seed.toString(16).padStart(8, '0')}`;
    levelButtons.forEach((btn) => btn.classList.toggle('active', btn.dataset.level === level));
    // Simulated Desktop Motion tick (if real IMU absent & enabled)
    if (!tracePlaying && simMotionToggle.checked && !realDeviceSensorActive) {
      const sim = generateSimulatedMotion(nowMs / 1000);
      currentRaw.motion = sim.motion;
      currentRaw.orientation = sim.orientation;
      const protMO = protectMotionLocal(sim.motion, sim.orientation, profile, seed);
      currentProt.motion = protMO.motion;
      currentProt.orientation = protMO.orientation;
      tracker.observeMotion(protMO.motion, protMO.orientation);
    }
    // Trace Playback tick
    if (tracePlaying && loadedTrace && loadedTrace.samples.length > 0) {
      if (nowMs - lastTraceTick >= 45) {
        lastTraceTick = nowMs;
        const sample = loadedTrace.samples[traceIndex];
        const vw = (loadedTrace.viewport && loadedTrace.viewport.width) || rect.width;
        const vh = (loadedTrace.viewport && loadedTrace.viewport.height) || rect.height;
        const sx = (sample.x / vw) * rect.width;
        const sy = (sample.y / vh) * rect.height;
        const m = sample.motion || currentRaw.motion;
        const o = sample.orientation || currentRaw.orientation;
        handleRawAndProtectedSample(sx, sy, m, o, sample.trueTarget, false);
        traceIndex = (traceIndex + 1) % loadedTrace.samples.length;
      }
    }
     // Highlight zones
    arena.querySelectorAll('.target-zone').forEach((z) => {
      z.classList.toggle('true-active', z.dataset.target === currentTrueTarget);
      z.classList.toggle('inferred-active', z.dataset.target === tracker.inferredTarget);
    });
    drawArenaOverlay(profile, rect.width, rect.height);
    // Update Before vs After readout
    const spatialDelta = Math.hypot(currentRaw.x - currentProt.x, currentRaw.y - currentProt.y);
    rawPointerVal.textContent = `(${currentRaw.x.toFixed(1)}, ${currentRaw.y.toFixed(1)})`;
    protPointerVal.textContent = `(${currentProt.x.toFixed(1)}, ${currentProt.y.toFixed(1)})`;
    spatialDeltaVal.textContent = `${spatialDelta.toFixed(1)} px`;
    gridMetaVal.textContent = profile.gridPx <= 1 ? 'Off' : `${profile.gridPx} px (±${profile.jitterPx}px)`;
     const rm = currentRaw.motion;
    const pm = currentProt.motion;
    rawMotionVal.textContent = `(${rm.ax.toFixed(2)}, ${rm.ay.toFixed(2)}, ${rm.az.toFixed(2)})`;
    protMotionVal.textContent = `(${pm.ax}, ${pm.ay}, ${pm.az})`;
    motionMetaVal.textContent = `${profile.motionDecimals} dec`;
    motionSourceVal.textContent = realDeviceSensorActive ? 'Device IMU' : simMotionToggle.checked ? 'Simulated' : 'Paused';
    const ro = currentRaw.orientation;
    const po = currentProt.orientation;
    rawOrientVal.textContent = `(${ro.alpha.toFixed(1)}, ${ro.beta.toFixed(1)}, ${ro.gamma.toFixed(1)})`;
    protOrientVal.textContent = `(${po.alpha}, ${po.beta}, ${po.gamma})`;
    let totalEv = streamCounters.total;
    let droppedEv = streamCounters.dropped;
    if (ext && !tracePlaying) {
      const stats = ext.getSnapshot().stats;
      totalEv = stats.totalPointerEvents;
      droppedEv = stats.droppedPointerEvents;
    }
    const dropPct = totalEv > 0 ? Math.round((droppedEv / totalEv) * 100) : 0;
    const obsHz = tracker.getObservedHz();
    rateMetaVal.textContent = `${dropPct}% dropped`;
    hzVal.textContent = `${obsHz} Hz`;
    // Privacy Leakage vs Utility Trade-off Metrics
    const leakageRisk = tracker.computeLeakageRisk(profile);
    const spatialFidelity = Math.max(45, 100 - Math.min(40, (spatialDelta / 40) * 32));
    const ratePenalty = profile.rateLimitMs >= 60 ? 16 : profile.rateLimitMs >= 30 ? 7 : 0;
    const latencyPenalty = Math.min(15, Math.max(0, (uxLatencyMs - 4) * 1.5));
    const utilityScore = Math.round(Math.max(35, Math.min(100, spatialFidelity - ratePenalty - latencyPenalty)));
      leakageScoreVal.textContent = `${leakageRisk}%`;
    leakageBar.style.width = `${leakageRisk}%`;
    utilityScoreVal.textContent = `${utilityScore}%`;
    utilityBar.style.width = `${utilityScore}%`;
    uxLatencyVal.textContent = `Latency: ${uxLatencyMs.toFixed(2)} ms`;
    frameTimeVal.textContent = `${uxLatencyMs.toFixed(2)} ms`;
    effectiveHzVal.textContent = `${obsHz} Hz`;
    matchRateVal.textContent = `${tracker.getTargetMatchRate()}%`;
    trueTargetVal.textContent = currentTrueTarget ? currentTrueTarget.toUpperCase() : 'None';
    inferredTargetVal.textContent = tracker.inferredTarget ? tracker.inferredTarget.toUpperCase() : 'None';
    inferenceConfVal.textContent = `${tracker.confidence}%`;
    motionInferenceVal.textContent = tracker.motionState;
    // Live JSON Telemetry Readout
    const telemetryObj = {
      guardSource: ext ? 'mv3-extension' : 'sandbox-local',
      protectionLevel: level,
      sessionSeed: `0x${seed.toString(16).padStart(8, '0')}`,
      before_raw: {
        pointer: { x: Number(currentRaw.x.toFixed(1)), y: Number(currentRaw.y.toFixed(1)) },
        motion: currentRaw.motion,
        orientation: currentRaw.orientation
      },
      after_protected: {
        pointer: { x: Number(currentProt.x.toFixed(1)), y: Number(currentProt.y.toFixed(1)) },
        motion: currentProt.motion,
        orientation: currentProt.orientation
      },
      tradeoff: {
        privacyLeakageRisk: leakageRisk,
        utilitySmoothness: utilityScore,
        uxLatencyMs,
        droppedEventsPct: dropPct,
        observedHz: obsHz
      },
      attackerInference: {
        trueTarget: currentTrueTarget,
        inferredTarget: tracker.inferredTarget,
        confidencePct: tracker.confidence,
        targetMatchRatePct: tracker.getTargetMatchRate(),
        motionState: tracker.motionState
      },
      fingerprint: tracker.fingerprint
    };
    jsonTelemetryEl.textContent = JSON.stringify(telemetryObj, null, 2);
  }
   let lastFrameUpdate = 0;
  function animationLoop(nowMs) {
    if (nowMs - lastFrameUpdate >= 40) {
      lastFrameUpdate = nowMs;
      updateUIAndMetrics(nowMs);
    }
    requestAnimationFrame(animationLoop);
  }
  // -------------------------------------------------------------------------
  // Controls & Trace Import / Export
  // -------------------------------------------------------------------------
  levelButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.level;
      if (getExtBridge()) {
        addLog(`MV3 Extension active: change protection level in the browser extension popup (currently "${getActiveLevel()}").`);
        return;
      }
      localLevel = next;
      streamCounters = { total: 0, dropped: 0 };
      runFingerprintProbe();
      addLog(`Sandbox protection level set to "${next}".`);
    });
  });
  rotateSeedBtn.addEventListener('click', () => {
    const ext = getExtBridge();
    if (ext) {
      ext.rotateSessionSeed();
      addLog(`Rotated MV3 Extension session seed -> 0x${ext.getSessionSeed().toString(16).padStart(8, '0')}`);
    } else {
      localSeed = (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
      try {
        window.sessionStorage.setItem('__pg_sandbox_seed__', String(localSeed));
      } catch {
        // Ignore storage errors
      }
      addLog(`Rotated Sandbox session seed -> 0x${localSeed.toString(16).padStart(8, '0')}`);
    }
    runFingerprintProbe();
  });
  probeFpBtn.addEventListener('click', () => {
    const fp = (runFingerprintProbe(), tracker.fingerprint);
    addLog(`Fingerprint probe: Canvas=${fp.canvasHash}, Cores=${fp.cores}, Mem=${fp.memory}GB`);
  });
   function loadTraceData(traceObj, sourceName) {
    if (!traceObj || !Array.isArray(traceObj.samples) || traceObj.samples.length === 0) {
      addLog(`Invalid trace JSON from ${sourceName}: missing non-empty "samples" array.`);
      return;
    }
    loadedTrace = traceObj;
    traceIndex = 0;
    tracePlaying = true;
    playPauseBtn.disabled = false;
    playPauseBtn.textContent = 'Pause';
    rawTrail = [];
    protTrail = [];
    addLog(`Loaded trace "${traceObj.name || sourceName}" (${traceObj.samples.length} samples). Playing...`);
  }
  loadSampleBtn.addEventListener('click', async () => {
    try {
      const resp = await fetch('../sample_trace.json');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      loadTraceData(data, 'sample_trace.json');
    } catch {
      loadTraceData(EMBEDDED_SAMPLE_TRACE, 'embedded sample_trace.json');
    }
  });
  importTraceInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        loadTraceData(parsed, file.name);
      } catch (err) {
        addLog(`Failed to parse ${file.name}: ${err.message}`);
      }
    };
    reader.readAsText(file);
    importTraceInput.value = '';
  });
  exportTraceBtn.addEventListener('click', () => {
    const rect = arena.getBoundingClientRect();
    const payload = {
      version: '1.0',
      name: `Privacy Guard Session Trace (${getActiveLevel()})`,
      exportedAt: new Date().toISOString(),
      protectionLevel: getActiveLevel(),
      viewport: { width: Math.round(rect.width), height: Math.round(rect.height) },
      samples: recordedTrace.length > 0 ? recordedTrace : EMBEDDED_SAMPLE_TRACE.samples
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `privacy-guard-trace-${getActiveLevel()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addLog(`Exported ${payload.samples.length} trace samples to JSON.`);
  });
  playPauseBtn.addEventListener('click', () => {
    if (!loadedTrace) return;
    tracePlaying = !tracePlaying;
    playPauseBtn.textContent = tracePlaying ? 'Pause' : 'Play';
    addLog(tracePlaying ? 'Resumed trace playback.' : 'Paused trace playback (live pointer active).');
  });
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const isJson = btn.dataset.tab === 'json';
      jsonTelemetryEl.classList.toggle('hidden', !isJson);
      eventLogEl.classList.toggle('hidden', isJson);
    });
  });
  clearLogBtn.addEventListener('click', () => {
    eventLogEl.innerHTML = '';
  });
  window.addEventListener('__pg_config_update__', () => {
    runFingerprintProbe();
    addLog(`Extension config updated -> level="${getActiveLevel()}"`);
  });
  window.addEventListener('__pg_seed_rotated__', () => {
    runFingerprintProbe();
  });
  // Boot
  runFingerprintProbe();
  addLog(getExtBridge() ? 'Detected MV3 Privacy Guard Extension.' : 'Running with built-in Sandbox Guard Engine.');
  requestAnimationFrame(animationLoop);
})();