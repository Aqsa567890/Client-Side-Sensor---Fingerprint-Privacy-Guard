/**
 * Popup controller for Client-Side Sensor & Fingerprint Privacy Guard.
 * Syncs protection state, level, and domain allowlist with chrome.storage.local
 * and notifies the active tab's content script immediately.
 */
(() => {
  'use strict';
  const DEFAULT_CONFIG = {
    enabled: true,
    level: 'balanced',
    allowlist: []
  };
  const PROFILE_SUMMARIES = {
    off: 'Off — raw pointer, motion, canvas & hardware exposed',
    light: 'Grid 6px · Jitter ±3px · 60Hz cap · Motion 2 dec',
    balanced: 'Grid 16px · Jitter ±6px · 30Hz cap · Motion 1 dec · HW mask',
    strict: 'Grid 36px · Jitter ±14px · 15Hz cap · Motion 0 dec · Strict HW'
  };

const enableToggle = document.getElementById('enableToggle');
  const statusPill = document.getElementById('statusPill');
  const levelButtons = Array.from(document.querySelectorAll('.level-btn'));
  const profileSummary = document.getElementById('profileSummary');
  const currentHostEl = document.getElementById('currentHost');
  const toggleCurrentSiteBtn = document.getElementById('toggleCurrentSiteBtn');
  const allowlistForm = document.getElementById('allowlistForm');
  const allowlistInput = document.getElementById('allowlistInput');
  const allowlistChips = document.getElementById('allowlistChips');
  const rotateSeedBtn = document.getElementById('rotateSeedBtn');
  const feedbackNote = document.getElementById('feedbackNote');
  let state = Object.assign({}, DEFAULT_CONFIG);
  let activeTabId = null;
  let activeHost = '';
  function extractHost(urlString) {
    if (!urlString) return '';
    try {
      const u = new URL(urlString);
      if (u.protocol === 'file:') return 'file:';
      return (u.hostname || '').toLowerCase();
    } catch {
      return '';
    }
  }
  function isHostAllowlisted(host, allowlist) {
    if (!host) return false;
    return allowlist.some((entry) => host === entry || host.endsWith('.' + entry));
  }
  function render() {
    enableToggle.checked = state.enabled;
    levelButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.level === state.level);
    });
    profileSummary.textContent = PROFILE_SUMMARIES[state.level] || PROFILE_SUMMARIES.balanced;
    const allowlisted = isHostAllowlisted(activeHost, state.allowlist);
    currentHostEl.textContent = activeHost || 'Unavailable on this page';
    toggleCurrentSiteBtn.disabled = !activeHost;
    toggleCurrentSiteBtn.textContent = allowlisted ? 'Remove Allowlist' : 'Allowlist Site';
    toggleCurrentSiteBtn.classList.toggle('active', allowlisted);
    if (!state.enabled || state.level === 'off') {
      statusPill.textContent = state.enabled ? 'Level: Off' : 'Paused';
      statusPill.className = 'status-pill paused';
    } else if (allowlisted) {
      statusPill.textContent = 'Allowlisted';
      statusPill.className = 'status-pill allowlisted';
    } else {
      statusPill.textContent = `Protected (${state.level})`;
      statusPill.className = 'status-pill';
    }
    allowlistChips.innerHTML = '';
    if (state.allowlist.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'empty-note';
      empty.textContent = 'No allowlisted domains.';
      allowlistChips.appendChild(empty);
    } else {
      state.allowlist.forEach((domain) => {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.textContent = domain + ' ';
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.title = `Remove ${domain}`;
        rm.textContent = '×';
        rm.addEventListener('click', () => {
          state.allowlist = state.allowlist.filter((d) => d !== domain);
          persistAndSync();
        });
        chip.appendChild(rm);
        allowlistChips.appendChild(chip);
      });
    }
  }
  function sendToActiveTab(message) {
    if (activeTabId === null) return;
    chrome.tabs.sendMessage(activeTabId, message, () => {
      // Ignore errors on restricted pages (chrome://, edge://, extensions gallery)
      void chrome.runtime.lastError;
    });
  }
  function persistAndSync() {
    chrome.storage.local.set(state, () => {
      render();
      sendToActiveTab({ type: 'PG_SET_CONFIG', config: state });
    });
  }
  enableToggle.addEventListener('change', () => {
    state.enabled = enableToggle.checked;
    persistAndSync();
  });
  levelButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.level = btn.dataset.level;
      if (state.level !== 'off' && !state.enabled) {
        state.enabled = true;
      }
      persistAndSync();
    });
  });
  toggleCurrentSiteBtn.addEventListener('click', () => {
    if (!activeHost) return;
    if (isHostAllowlisted(activeHost, state.allowlist)) {
      state.allowlist = state.allowlist.filter(
        (entry) => activeHost !== entry && !activeHost.endsWith('.' + entry)
      );
    } else {
      state.allowlist = Array.from(new Set([...state.allowlist, activeHost]));
    }
    persistAndSync();
  });
  allowlistForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = allowlistInput.value.trim().toLowerCase();
    if (!raw) return;
    const cleaned = raw.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
    if (cleaned && !state.allowlist.includes(cleaned)) {
      state.allowlist = [...state.allowlist, cleaned];
      persistAndSync();
    }
    allowlistInput.value = '';
  });
   rotateSeedBtn.addEventListener('click', () => {
    sendToActiveTab({ type: 'PG_ROTATE_SEED' });
    feedbackNote.textContent = 'Session seed rotated on active tab';
    setTimeout(() => {
      feedbackNote.textContent = 'Session-seeded defenses active';
    }, 2000);
  });
  // Initialize from storage + query active tab
  chrome.storage.local.get(DEFAULT_CONFIG, (stored) => {
    state = Object.assign({}, DEFAULT_CONFIG, stored);
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (tab) {
        activeTabId = tab.id;
        activeHost = extractHost(tab.url);
      }
      render();
    });
  });
})();