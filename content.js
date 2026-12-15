    /**
 * Client-Side Sensor & Fingerprint Privacy Guard — MV3 Content Script
 *
 * Runs in BOTH worlds via manifest.json:
 *   1. ISOLATED world: Reads/listens to chrome.storage.local & popup messages,
 *      then bridges active configuration to the MAIN world.
 *   2. MAIN world: Intercepts pointer/gaze events, DeviceMotion/DeviceOrientation
 *      sensors, Canvas 2D fingerprinting APIs, and hardware telemetry properties.
 */
(() => {
  'use strict';
  const DEFAULT_CONFIG = {
    enabled: true,
    level: 'balanced', // 'off' | 'light' | 'balanced' | 'strict'
    allowlist: []
  };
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
      rateLimitMs: 16, // ~60 Hz cap
      motionDecimals: 2,
      motionJitter: 0.02,
      canvasNoise: 1,
      hardwareMask: false
    },
    balanced: {
      gridPx: 16,
      jitterPx: 6,
      rateLimitMs: 33, // ~30 Hz cap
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
      rateLimitMs: 66, // ~15 Hz cap
      motionDecimals: 0,
      motionJitter: 0.25,
      canvasNoise: 4,
      hardwareMask: true,
      cores: 2,
      memory: 2,
      dpr: 1
    }
  };
  const CONFIG_EVENT = '__pg_config_update__';
  const SEED_EVENT = '__pg_seed_rotated__';
  const IS_ISOLATED =
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime && chrome.runtime.id && chrome.storage && chrome.storage.local);
    function normalizeConfig(raw) {
    const cfg = Object.assign({}, DEFAULT_CONFIG, raw || {});
    if (!PROFILES[cfg.level]) cfg.level = 'balanced';
    cfg.enabled = Boolean(cfg.enabled);
    cfg.allowlist = Array.isArray(cfg.allowlist)
      ? cfg.allowlist.map((d) => String(d).trim().toLowerCase()).filter(Boolean)
      : [];
    return cfg;
  }
  function getCurrentHost() {
    try {
      return (window.location.hostname || window.location.protocol || 'local').toLowerCase();
    } catch {
      return 'local';
    }
  }
  function isHostAllowlisted(cfg) {
    const host = getCurrentHost();
    return cfg.allowlist.some((entry) => host === entry || host.endsWith('.' + entry));
  }
  // =========================================================================
  // 1. ISOLATED WORLD BRIDGE (chrome.storage <-> MAIN world)
  // =========================================================================
  if (IS_ISOLATED) {
    let currentConfig = normalizeConfig(DEFAULT_CONFIG);
    function pushConfigToMain(cfg) {
      currentConfig = normalizeConfig(cfg);
      const serialized = JSON.stringify(currentConfig);
      try {
        if (document.documentElement) {
          document.documentElement.dataset.pgConfig = serialized;
        }
      } catch {
        // Ignore if documentElement is unavailable
      }
      try {
        window.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail: currentConfig }));
      } catch {
        // Ignore dispatch errors in restricted frames
      }
    }
    chrome.storage.local.get(DEFAULT_CONFIG, (stored) => {
      pushConfigToMain(stored);
    });
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      const next = Object.assign({}, currentConfig);
      if (changes.enabled) next.enabled = changes.enabled.newValue;
      if (changes.level) next.level = changes.level.newValue;
      if (changes.allowlist) next.allowlist = changes.allowlist.newValue;
      pushConfigToMain(next);
    });
     chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'PG_SET_CONFIG') {
        pushConfigToMain(msg.config);
        sendResponse({ ok: true, host: getCurrentHost() });
      } else if (msg.type === 'PG_GET_STATUS') {
        sendResponse({
          ok: true,
          host: getCurrentHost(),
          allowlisted: isHostAllowlisted(currentConfig),
          config: currentConfig
        });
      } else if (msg.type === 'PG_ROTATE_SEED') {
        window.dispatchEvent(new CustomEvent('__pg_rotate_seed_req__'));
        sendResponse({ ok: true });
      }
    });
    return;
  }
  // =========================================================================
  // 2. MAIN WORLD INTERCEPTION & PRIVACY DEFENSE ENGINE
  // =========================================================================
  if (window.__PRIVACY_GUARD_EXT_INSTALLED__) return;
  window.__PRIVACY_GUARD_EXT_INSTALLED__ = true;
  let activeConfig = normalizeConfig(DEFAULT_CONFIG);
  try {
    const preloaded = document.documentElement && document.documentElement.dataset.pgConfig;
    if (preloaded) {
      activeConfig = normalizeConfig(JSON.parse(preloaded));
    }
  } catch {
    // Use default until ISOLATED bridge pushes stored config
  }
  window.addEventListener(CONFIG_EVENT, (evt) => {
    if (evt && evt.detail) {
      activeConfig = normalizeConfig(evt.detail);
    }
  });
  // -------------------------------------------------------------------------
  // Defense #5: Per-Session Deterministic Perturbation (Seed & PRNG)
  // -------------------------------------------------------------------------
  // Derives a 32-bit seed stored in sessionStorage so perturbations stay
  // consistent within the same browser session (preventing averaging attacks
  // and preserving site functionality) while rotating across new sessions.
  const SESSION_SEED_KEY = '__pg_session_seed__';
  function generateRandomSeed() {
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] >>> 0;
    }
    return (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
  }
  function loadOrCreateSessionSeed() {
    try {
      const existing = window.sessionStorage.getItem(SESSION_SEED_KEY);
      if (existing) {
        const parsed = parseInt(existing, 10);
        if (!Number.isNaN(parsed) && parsed > 0) return parsed >>> 0;
      }
      const created = generateRandomSeed();
      window.sessionStorage.setItem(SESSION_SEED_KEY, String(created));
      return created;
    } catch {
      return generateRandomSeed();
    }
  }
  let sessionSeed = loadOrCreateSessionSeed();
  function rotateSessionSeed() {
    sessionSeed = generateRandomSeed();
    try {
      window.sessionStorage.setItem(SESSION_SEED_KEY, String(sessionSeed));
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent(SEED_EVENT, { detail: { sessionSeed } }));
    return sessionSeed;
  }
  window.addEventListener('__pg_rotate_seed_req__', () => {
    rotateSessionSeed();
  });
  // Fast 32-bit deterministic hash mixing seed + integer coordinates/indices
  function hash32(seed, a, b, c) {
    let h = (seed ^ Math.imul(a | 0, 0x9e3779b1)) >>> 0;
    h = Math.imul(h ^ (b | 0), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (c | 0), 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296; // [0, 1)
  }
  function getEffectiveProfile() {
    if (!activeConfig.enabled || isHostAllowlisted(activeConfig)) {
      return PROFILES.off;
    }
    return PROFILES[activeConfig.level] || PROFILES.balanced;
  }
  function isProtectionActive() {
    return activeConfig.enabled && activeConfig.level !== 'off' && !isHostAllowlisted(activeConfig);
  }
  // -------------------------------------------------------------------------
  // Defense #1 & #2: Spatial Grid Quantization + Bounded Zero-Mean Jitter
  // -------------------------------------------------------------------------
  // Quantizes coordinates onto a session-offset spatial grid of size G px,
  // then adds deterministic zero-mean bounded jitter in [-J, +J] keyed by
  // (sessionSeed, quantizedCell). Stationary cursors stay steady (no flicker)
  // and repeated polling cannot average out the perturbation.
  function protectCoordinatePair(rawX, rawY, profile) {
    if (profile.gridPx <= 1 && profile.jitterPx <= 0) {
      return { x: rawX, y: rawY };
    }
    const g = profile.gridPx;
    const offX = hash32(sessionSeed, 11, 23, 0) * g;
    const offY = hash32(sessionSeed, 37, 53, 0) * g;
    const qx = Math.floor((rawX + offX) / g) * g + g * 0.5 - offX;
    const qy = Math.floor((rawY + offY) / g) * g + g * 0.5 - offY;
    const jx = (hash32(sessionSeed, Math.round(qx), Math.round(qy), 1) - 0.5) * 2 * profile.jitterPx;
    const jy = (hash32(sessionSeed, Math.round(qx), Math.round(qy), 2) - 0.5) * 2 * profile.jitterPx;
    return {
      x: Math.round((qx + jx) * 10) / 10,
      y: Math.round((qy + jy) * 10) / 10
    };
  }
  // -------------------------------------------------------------------------
  // Defense #4: Motion & Orientation Precision Rounding (+ Deterministic Noise)
  // -------------------------------------------------------------------------
  function protectMotionScalar(val, profile, channelId, timeBucket) {
    if (typeof val !== 'number' || Number.isNaN(val)) return val;
    if (profile.motionDecimals >= 4 && profile.motionJitter === 0) return val;
    const factor = Math.pow(10, profile.motionDecimals);
    const rounded = Math.round(val * factor) / factor;
    const jitter = (hash32(sessionSeed, channelId, timeBucket, 9) - 0.5) * 2 * profile.motionJitter;
    return Math.round((rounded + jitter) * factor) / factor;
  }
  // -------------------------------------------------------------------------
  // Defense #3: Temporal Rate-Limiting & Prototype Getter Interception
  // -------------------------------------------------------------------------
  const STREAM_TYPES = {
    mousemove: 'pointer',
    pointermove: 'pointer',
    devicemotion: 'motion',
    deviceorientation: 'orientation'
  };
  const lastEmitByStream = { pointer: 0, motion: 0, orientation: 0 };
  const eventDecisionMap = new WeakMap(); // Event -> { drop: boolean }
  const protectedPointerMap = new WeakMap(); // MouseEvent -> { dx, dy, px, py }
  const protectedMotionMap = new WeakMap(); // DeviceMotionEvent -> { accel, accelG, rot }
  const protectedOrientMap = new WeakMap(); // DeviceOrientationEvent -> { alpha, beta, gamma }
  const telemetryStats = {
    totalPointerEvents: 0,
    droppedPointerEvents: 0,
    totalMotionEvents: 0,
    droppedMotionEvents: 0,
    lastRawPointer: null,
    lastProtectedPointer: null,
    lastRawMotion: null,
    lastProtectedMotion: null,
    lastRawOrientation: null,
    lastProtectedOrientation: null
  };
  // Capture original MouseEvent coordinate getters before patching
  const mouseProto = typeof MouseEvent !== 'undefined' ? MouseEvent.prototype : null;
  const origMouseGetters = {};
  if (mouseProto) {
    ['clientX', 'clientY', 'pageX', 'pageY', 'screenX', 'screenY', 'offsetX', 'offsetY'].forEach((prop) => {
      const desc = Object.getOwnPropertyDescriptor(mouseProto, prop);
      if (desc && typeof desc.get === 'function') {
        origMouseGetters[prop] = desc.get;
        Object.defineProperty(mouseProto, prop, {
          configurable: true,
          enumerable: desc.enumerable,
          get: function () {
            const raw = origMouseGetters[prop].call(this);
            const delta = protectedPointerMap.get(this);
            if (!delta) return raw;
            return prop.endsWith('X') ? Math.round((raw + delta.dx) * 10) / 10 : Math.round((raw + delta.dy) * 10) / 10;
          }
        });
      }
    });
  }
  // Capture original DeviceMotionEvent & DeviceOrientationEvent getters
  const motionProto = typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent.prototype : null;
  const origMotionGetters = {};
  if (motionProto) {
    ['acceleration', 'accelerationIncludingGravity', 'rotationRate'].forEach((prop) => {
      const desc = Object.getOwnPropertyDescriptor(motionProto, prop);
      if (desc && typeof desc.get === 'function') {
        origMotionGetters[prop] = desc.get;
        Object.defineProperty(motionProto, prop, {
          configurable: true,
          enumerable: desc.enumerable,
          get: function () {
            const p = protectedMotionMap.get(this);
            if (p && p[prop] !== undefined) return p[prop];
            return origMotionGetters[prop].call(this);
          }
        });
      }
    });
  }
   const orientProto = typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent.prototype : null;
  const origOrientGetters = {};
  if (orientProto) {
    ['alpha', 'beta', 'gamma'].forEach((prop) => {
      const desc = Object.getOwnPropertyDescriptor(orientProto, prop);
      if (desc && typeof desc.get === 'function') {
        origOrientGetters[prop] = desc.get;
        Object.defineProperty(orientProto, prop, {
          configurable: true,
          enumerable: desc.enumerable,
          get: function () {
            const p = protectedOrientMap.get(this);
            if (p && p[prop] !== undefined) return p[prop];
            return origOrientGetters[prop].call(this);
          }
        });
      }
    });
  }
  function processEventOnce(evt) {
    const cached = eventDecisionMap.get(evt);
    if (cached) return cached;
    const stream = STREAM_TYPES[evt.type];
    if (!stream) {
      const res = { drop: false };
      eventDecisionMap.set(evt, res);
      return res;
    }
    const profile = getEffectiveProfile();
    const active = isProtectionActive();
    const now = performance.now();
    if (stream === 'pointer') {
      telemetryStats.totalPointerEvents++;
      const rawX = origMouseGetters.clientX ? origMouseGetters.clientX.call(evt) : evt.clientX;
      const rawY = origMouseGetters.clientY ? origMouseGetters.clientY.call(evt) : evt.clientY;
      telemetryStats.lastRawPointer = { x: rawX, y: rawY, t: Date.now() };
      if (active && profile.rateLimitMs > 0 && now - lastEmitByStream.pointer < profile.rateLimitMs) {
        telemetryStats.droppedPointerEvents++;
        const res = { drop: true };
        eventDecisionMap.set(evt, res);
        return res;
      }
      lastEmitByStream.pointer = now;
      if (active) {
        const prot = protectCoordinatePair(rawX, rawY, profile);
        protectedPointerMap.set(evt, {
          dx: prot.x - rawX,
          dy: prot.y - rawY
        });
        telemetryStats.lastProtectedPointer = { x: prot.x, y: prot.y, t: Date.now() };
      } else {
        telemetryStats.lastProtectedPointer = { x: rawX, y: rawY, t: Date.now() };
      }
      const res = { drop: false };
      eventDecisionMap.set(evt, res);
      return res;
    }
    if (stream === 'motion') {
      telemetryStats.totalMotionEvents++;
      const rawAccel = origMotionGetters.acceleration ? origMotionGetters.acceleration.call(evt) : evt.acceleration;
      const rawAccelG = origMotionGetters.accelerationIncludingGravity
        ? origMotionGetters.accelerationIncludingGravity.call(evt)
        : evt.accelerationIncludingGravity;
      const rawRot = origMotionGetters.rotationRate ? origMotionGetters.rotationRate.call(evt) : evt.rotationRate;
      const timeBucket = Math.floor(Date.now() / 250);
      telemetryStats.lastRawMotion = rawAccel
        ? { x: rawAccel.x, y: rawAccel.y, z: rawAccel.z }
        : rawAccelG
          ? { x: rawAccelG.x, y: rawAccelG.y, z: rawAccelG.z }
          : null;
      if (active && profile.rateLimitMs > 0 && now - lastEmitByStream.motion < profile.rateLimitMs) {
        telemetryStats.droppedMotionEvents++;
        const res = { drop: true };
        eventDecisionMap.set(evt, res);
        return res;
      }
       lastEmitByStream.motion = now;
      if (active) {
        const wrapVec = (v, baseId) =>
          v
            ? {
                x: protectMotionScalar(v.x, profile, baseId, timeBucket),
                y: protectMotionScalar(v.y, profile, baseId + 1, timeBucket),
                z: protectMotionScalar(v.z, profile, baseId + 2, timeBucket)
              }
            : null;
        const wrapRot = (r, baseId) =>
          r
            ? {
                alpha: protectMotionScalar(r.alpha, profile, baseId, timeBucket),
                beta: protectMotionScalar(r.beta, profile, baseId + 1, timeBucket),
                gamma: protectMotionScalar(r.gamma, profile, baseId + 2, timeBucket)
              }
            : null;
             const protectedAccel = wrapVec(rawAccel, 100);
        const protectedAccelG = wrapVec(rawAccelG, 200);
        const protectedRot = wrapRot(rawRot, 300);
        protectedMotionMap.set(evt, {
          acceleration: protectedAccel,
          accelerationIncludingGravity: protectedAccelG,
          rotationRate: protectedRot
        });
        telemetryStats.lastProtectedMotion = protectedAccel || protectedAccelG;
      } else {
        telemetryStats.lastProtectedMotion = telemetryStats.lastRawMotion;
      }
      const res = { drop: false };
      eventDecisionMap.set(evt, res);
      return res;
    }
    if (stream === 'orientation') {
      const rawA = origOrientGetters.alpha ? origOrientGetters.alpha.call(evt) : evt.alpha;
      const rawB = origOrientGetters.beta ? origOrientGetters.beta.call(evt) : evt.beta;
      const rawG = origOrientGetters.gamma ? origOrientGetters.gamma.call(evt) : evt.gamma;
      telemetryStats.lastRawOrientation = { alpha: rawA, beta: rawB, gamma: rawG };
      if (active && profile.rateLimitMs > 0 && now - lastEmitByStream.orientation < profile.rateLimitMs) {
        const res = { drop: true };
        eventDecisionMap.set(evt, res);
        return res;
      }
      lastEmitByStream.orientation = now;
      if (active) {
        const timeBucket = Math.floor(Date.now() / 250);
        const prot = {
          alpha: protectMotionScalar(rawA, profile, 400, timeBucket),
          beta: protectMotionScalar(rawB, profile, 401, timeBucket),
          gamma: protectMotionScalar(rawG, profile, 402, timeBucket)
        };
        protectedOrientMap.set(evt, prot);
        telemetryStats.lastProtectedOrientation = prot;
        } else {
        telemetryStats.lastProtectedOrientation = telemetryStats.lastRawOrientation;
      }
      const res = { drop: false };
      eventDecisionMap.set(evt, res);
      return res;
    }
    const res = { drop: false };
    eventDecisionMap.set(evt, res);
    return res;
  }
  // Wrap EventTarget.prototype.addEventListener & removeEventListener
  const origAddEventListener = EventTarget.prototype.addEventListener;
  const origRemoveEventListener = EventTarget.prototype.removeEventListener;
  const listenerWrapperMap = new WeakMap();
   function getWrappedListener(listener) {
    let wrapped = listenerWrapperMap.get(listener);
    if (wrapped) return wrapped;
    wrapped = function (evt) {
      if (evt && STREAM_TYPES[evt.type]) {
        const decision = processEventOnce(evt);
        if (decision.drop) return;
      }
      if (typeof listener === 'function') {
        return listener.apply(this, arguments);
      }
      if (listener && typeof listener.handleEvent === 'function') {
        return listener.handleEvent(evt);
      }
    };
    listenerWrapperMap.set(listener, wrapped);
    return wrapped;
  }
   EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (listener && STREAM_TYPES[type]) {
      return origAddEventListener.call(this, type, getWrappedListener(listener), options);
    }
    return origAddEventListener.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    if (listener && STREAM_TYPES[type]) {
      const wrapped = listenerWrapperMap.get(listener);
      if (wrapped) {
        return origRemoveEventListener.call(this, type, wrapped, options);
      }
    }
    return origRemoveEventListener.call(this, type, listener, options);
  };
  // -------------------------------------------------------------------------
  // Canvas 2D Fingerprint Perturbation (Session-Seeded)
  // -------------------------------------------------------------------------
  const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
  const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
  const origCreateElement = document.createElement.bind(document);
  function perturbImageDataPixels(imageData, noiseAmp) {
    const data = imageData.data;
    const w = imageData.width;
    // Stride across pixels deterministically for speed while breaking exact hashes
    const stride = Math.max(1, Math.floor((data.length / 4) / 256));
    for (let p = 0; p < data.length / 4; p += stride) {
      const idx = p * 4;
      if (data[idx + 3] === 0) continue; // Skip fully transparent pixels
      const x = p % w;
      const y = (p - x) / w;
      for (let c = 0; c < 3; c++) {
        const delta = Math.round((hash32(sessionSeed, x, y, c + 10) - 0.5) * 2 * noiseAmp);
        data[idx + c] = Math.max(0, Math.min(255, data[idx + c] + delta));
      }
    }
    return imageData;
  }
  CanvasRenderingContext2D.prototype.getImageData = function (sx, sy, sw, sh) {
    const imgData = origGetImageData.apply(this, arguments);
    const profile = getEffectiveProfile();
    if (isProtectionActive() && profile.canvasNoise > 0) {
      perturbImageDataPixels(imgData, profile.canvasNoise);
    }
    return imgData;
  };
  HTMLCanvasElement.prototype.toDataURL = function () {
    const profile = getEffectiveProfile();
    if (!isProtectionActive() || profile.canvasNoise <= 0 || this.width === 0 || this.height === 0) {
      return origToDataURL.apply(this, arguments);
    }
    try {
      const copy = origCreateElement('canvas');
      copy.width = this.width;
      copy.height = this.height;
      const ctx = copy.getContext('2d');
      if (!ctx) return origToDataURL.apply(this, arguments);
      ctx.drawImage(this, 0, 0);
      const imgData = origGetImageData.call(ctx, 0, 0, copy.width, copy.height);
      perturbImageDataPixels(imgData, profile.canvasNoise);
      ctx.putImageData(imgData, 0, 0);
      return origToDataURL.apply(copy, arguments);
    } catch {
      // Tainted canvas or non-2D canvas fallback
      return origToDataURL.apply(this, arguments);
    }
  };
  // -------------------------------------------------------------------------
  // Hardware Telemetry Masking (Cores, Device Memory, DevicePixelRatio)
  // -------------------------------------------------------------------------
  const navProto = typeof Navigator !== 'undefined' ? Navigator.prototype : null;
  if (navProto) {
    const origCoresDesc = Object.getOwnPropertyDescriptor(navProto, 'hardwareConcurrency');
    if (origCoresDesc && origCoresDesc.get) {
      Object.defineProperty(navProto, 'hardwareConcurrency', {
        configurable: true,
        enumerable: origCoresDesc.enumerable,
        get: function () {
          const profile = getEffectiveProfile();
          if (isProtectionActive() && profile.hardwareMask && profile.cores) {
            return profile.cores;
          }
          return origCoresDesc.get.call(this);
        }
      });
    }
    const origMemDesc = Object.getOwnPropertyDescriptor(navProto, 'deviceMemory');
    if (origMemDesc && origMemDesc.get) {
      Object.defineProperty(navProto, 'deviceMemory', {
        configurable: true,
        enumerable: origMemDesc.enumerable,
        get: function () {
          const profile = getEffectiveProfile();
          if (isProtectionActive() && profile.hardwareMask && profile.memory) {
            return profile.memory;
          }
          return origMemDesc.get.call(this);
        }
      });
    }
  }
   const origDprDesc = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
  if (origDprDesc && origDprDesc.configurable && origDprDesc.get) {
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      enumerable: origDprDesc.enumerable,
      get: function () {
        const profile = getEffectiveProfile();
        if (isProtectionActive() && profile.hardwareMask && profile.dpr) {
          return profile.dpr;
        }
        return origDprDesc.get.call(this);
      }
    });
  }
    // Expose read-only diagnostic bridge for the demo sandbox (never queried by tracker.js)
  Object.defineProperty(window, '__PRIVACY_GUARD_EXT__', {
    configurable: false,
    enumerable: false,
    value: {
      isExtensionActive: true,
      getConfig: () => Object.assign({}, activeConfig),
      isAllowlisted: () => isHostAllowlisted(activeConfig),
      getSessionSeed: () => sessionSeed,
      rotateSessionSeed,
      getSnapshot: () => ({
        enabled: activeConfig.enabled,
        level: activeConfig.level,
        allowlisted: isHostAllowlisted(activeConfig),
        sessionSeed,
        profile: getEffectiveProfile(),
        stats: Object.assign({}, telemetryStats)
      })
    }
  });
})();