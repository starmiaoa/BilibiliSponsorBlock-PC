/*
 * Bilibili PC Client — Re:BilibiliSponsorBlock (Native Bilibili UI Integration)
 * - Seamlessly embeds crisp SVG controls into Bilibili's native `.bpx-player-control-bottom-right` bar
 * - Uses Bilibili's native translucent player popover, bottom-left toast, title tag, and dark/light CSS variables
 * - Full settings live natively inside Bilibili's main window `设置 -> 空降助手` level-3 menu with live cross-window sync
 */
import {
  STORAGE_KEY,
  OPEN_SETTINGS_SIGNAL_KEY,
  USER_AGENT,
  CATEGORIES,
  AIGC_SUB_LABELS,
  getCategoryKey,
  getCategoryMeta,
  loadConfig,
  saveConfig,
  sha256Hex,
  normalizeServerUrl,
  formatTime,
  parseTimeInput,
  escapeHtml,
  apiFetch as sharedApiFetch,
} from "./bili-pc-sb-shared.js";

(function () {
  "use strict";
  if (window.__BILI_PC_SB_LOADED__) return;
  window.__BILI_PC_SB_LOADED__ = true;

  const CACHE_TTL_MS = 5 * 60 * 1000;
  let config = loadConfig();

  // Crisp minimalist Bilibili-style SVGs (no emojis; sized via CSS to scale natively in normal & fullscreen)
  const SVG = {
    shieldSkip: `<svg class="bili-sb-ctrl-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3L4.5 6.2v5.3c0 4.6 3.2 8.8 7.5 9.8 4.3-1 7.5-5.2 7.5-9.8V6.2L12 3z"/><path d="M9.5 9.2l4.2 2.8-4.2 2.8V9.2z" fill="currentColor" stroke="none"/><path d="M15.2 9.4v5.2"/></svg>`,
    scissors: `<svg class="bili-sb-ctrl-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="7.5" r="2.5"/><circle cx="6.5" cy="16.5" r="2.5"/><path d="M8.6 9.1L19 16.5"/><path d="M8.6 14.9L19 7.5"/></svg>`,
    gear: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>`,
    thumbUp: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3zm0 0l3.7-6.2a1.5 1.5 0 0 1 2.7.9V9h5.2a2 2 0 0 1 2 2.3l-1.1 7A2 2 0 0 1 17.5 20H7"/></svg>`,
    thumbDown: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V4h3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-3zm0 0l-3.7 6.2a1.5 1.5 0 0 1-2.7-.9V15H5.4a2 2 0 0 1-2-2.3l1.1-7A2 2 0 0 1 6.5 4H17"/></svg>`,
    close: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
    spark: `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M13 2L4.5 13.5h6L9.5 22l9-11.5h-6L13 2z"/></svg>`,
  };

  // ---------------- Network / API Layer ----------------
  const prefixCache = new Map();
  const apiFetch = (path, options) => sharedApiFetch(config, path, options);

  async function fetchSegments(bvid, cid, ignoreCache = false) {
    if (!bvid) return [];
    const hash = await sha256Hex(bvid);
    const prefix = hash.slice(0, 4);
    const cacheKey = `${normalizeServerUrl(config.serverUrl)}::${prefix}`;

    let rawList = null;
    const cached = prefixCache.get(cacheKey);
    if (!ignoreCache && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      rawList = cached.data;
    } else {
      const res = await apiFetch(`/api/skipSegments/${prefix}`, { method: "GET" });
      if (res.status === 200) {
        try {
          rawList = JSON.parse(res.text);
        } catch (_) {
          rawList = [];
        }
        prefixCache.set(cacheKey, { ts: Date.now(), status: 200, data: rawList });
      } else if (res.status === 404) {
        rawList = [];
        prefixCache.set(cacheKey, { ts: Date.now(), status: 404, data: [] });
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    }

    if (!Array.isArray(rawList)) return [];
    const matched = [];
    for (const entry of rawList) {
      if (!entry || entry.videoID !== bvid) continue;
      if (!Array.isArray(entry.segments)) continue;
      for (const seg of entry.segments) {
        if (cid && seg.cid && String(seg.cid) !== String(cid) && String(seg.cid) !== "0") {
          continue;
        }
        matched.push({
          UUID: seg.UUID,
          segment: Array.isArray(seg.segment) ? [Number(seg.segment[0]), Number(seg.segment[1])] : [0, 0],
          category: seg.category || "sponsor",
          actionType: seg.actionType || "skip",
          locked: Boolean(seg.locked),
          votes: Number(seg.votes || 0),
          videoDuration: Number(seg.videoDuration || 0),
          description: seg.description || "",
          cid: seg.cid || cid || "",
          source: "server",
        });
      }
    }
    matched.sort((a, b) => a.segment[0] - b.segment[0]);
    return matched;
  }

  async function voteOnSegment(uuid, type, category) {
    const params = new URLSearchParams({ UUID: uuid, userID: config.userId });
    if (type !== undefined && type !== null) {
      params.set("type", String(type));
    } else if (category) {
      params.set("category", category);
    }
    const res = await apiFetch(`/api/voteOnSponsorTime?${params.toString()}`, { method: "POST" });
    if (res.ok && state.bvid) {
      const prefix = (await sha256Hex(state.bvid)).slice(0, 4);
      prefixCache.delete(`${normalizeServerUrl(config.serverUrl)}::${prefix}`);
    }
    return res;
  }

  async function submitSegmentsToServer(bvid, cid, duration, segments) {
    const payload = {
      videoID: bvid,
      cid: cid ? String(cid) : undefined,
      userID: config.userId,
      videoDuration: Number.isFinite(duration) ? duration : 0,
      userAgent: USER_AGENT,
      segments: segments.map((s) => ({
        segment: [Number(s.segment[0].toFixed(3)), Number(s.segment[1].toFixed(3))],
        category: s.category,
        actionType: s.actionType || "skip",
        description: s.description || "",
      })),
    };
    const res = await apiFetch("/api/skipSegments", { method: "POST", body: payload });
    if (res.ok) {
      const prefix = (await sha256Hex(bvid)).slice(0, 4);
      prefixCache.delete(`${normalizeServerUrl(config.serverUrl)}::${prefix}`);
      config.stats.submissions = (config.stats.submissions || 0) + segments.length;
      saveConfig(config);
    }
    return res;
  }

  async function reportViewedSegment(uuid) {
    if (!config.trackViewCount || !uuid) return;
    try {
      await apiFetch(`/api/viewedVideoSponsorTime?UUID=${encodeURIComponent(uuid)}`, { method: "POST", timeoutMs: 3500 });
    } catch (_) {}
  }

  // ---------------- Runtime State ----------------
  const state = {
    player: null,
    bvid: "",
    cid: "",
    segments: [],
    draftSegments: [],
    activeDraftStart: null,
    previewDraft: null,
    skippedIds: new Set(),
    recentlySkippedAt: new Map(),
    unskippedIds: new Set(),
    mutedBySb: false,
    mutedSegUuid: null,
    manualPromptUuid: null,
    lastKnownTime: 0,
    activeNoticeTimer: null,
    fetchSeq: 0,
    danmakuSeen: new Set(),
    popoverOpen: false,
    popoverTab: "segments",
  };

  function getPlayer() {
    return window.biliPlayer || state.player || null;
  }

  function getMediaElement() {
    const p = getPlayer();
    if (p && typeof p.mediaElement === "function") {
      const m = p.mediaElement();
      if (m) return m;
    }
    return document.querySelector(".bpx-player-video-wrap video, video");
  }

  function getCurrentTime() {
    const p = getPlayer();
    if (p && typeof p.getCurrentTime === "function") {
      const t = p.getCurrentTime();
      if (Number.isFinite(t)) return t;
    }
    const m = getMediaElement();
    return m && Number.isFinite(m.currentTime) ? m.currentTime : 0;
  }

  function getDuration() {
    const p = getPlayer();
    if (p && typeof p.getDuration === "function") {
      const d = p.getDuration();
      if (Number.isFinite(d) && d > 0) return d;
    }
    const m = getMediaElement();
    return m && Number.isFinite(m.duration) && m.duration > 0 ? m.duration : 0;
  }

  function seekTo(sec) {
    const dur = getDuration();
    const target = Math.max(0, dur > 0 ? Math.min(sec, dur - 0.1) : sec);
    const p = getPlayer();
    if (p && typeof p.seek === "function") {
      p.seek(target);
      return;
    }
    const m = getMediaElement();
    if (m) m.currentTime = target;
  }

  function setPlayerMuted(muted) {
    const p = getPlayer();
    if (p && typeof p.setMuted === "function") {
      p.setMuted(muted);
      return;
    }
    const m = getMediaElement();
    if (m) m.muted = muted;
  }

  function isPlayerMuted() {
    const p = getPlayer();
    if (p && typeof p.isMuted === "function") return Boolean(p.isMuted());
    const m = getMediaElement();
    return m ? Boolean(m.muted) : false;
  }

  function getCurrentUploaderName() {
    const el =
      document.querySelector(".app_video--up .up-info_right .name") ||
      document.querySelector(".app_video--up .name") ||
      document.querySelector("span.up-name") ||
      document.querySelector(".up-name, .app_video--up-name");
    return el ? (el.textContent || "").trim() : "";
  }

  function isUploaderWhitelisted() {
    const name = getCurrentUploaderName();
    if (!name || !config.whitelistedUploaders.length) return false;
    return config.whitelistedUploaders.some((u) => u && u.toLowerCase() === name.toLowerCase());
  }

  function getEffectiveMode(seg) {
    if (!config.enabled) return "disabled";
    const key = getCategoryKey(seg.category);
    return config.categoryModes[key] || "disabled";
  }

  function getActiveSegments() {
    return state.segments.filter((seg) => {
      const mode = getEffectiveMode(seg);
      if (mode === "disabled") return false;
      if (seg.actionType === "mute" && !config.muteSegments) return false;
      if (seg.actionType === "full" && !config.fullVideoSegments) return false;
      if (seg.actionType === "skip" || seg.actionType === "mute") {
        const len = seg.segment[1] - seg.segment[0];
        if (config.minDuration > 0 && len < config.minDuration) return false;
      }
      return true;
    });
  }

  function openNativeSettingsInMainWindow() {
    closePopover();
    // If running inside main window (e.g. 精选 inline player), navigate directly!
    if (window.__BILI_PC_SETTINGS__ && typeof window.__BILI_PC_SETTINGS__.open === "function") {
      window.__BILI_PC_SETTINGS__.open();
      return;
    }
    try {
      localStorage.setItem(OPEN_SETTINGS_SIGNAL_KEY, String(Date.now()));
    } catch (_) {}
    const homeBtn = document.querySelector(".app_player--header-home");
    if (homeBtn) {
      homeBtn.click();
    } else if (window.biliBridgePc && typeof window.biliBridgePc.callNative === "function") {
      try {
        window.biliBridgePc.callNative("window/showMainWindow");
      } catch (_) {}
    }
    showInfoToast("已在主界面「设置 → 空降助手」打开完整设置");
  }

  // ---------------- Native Bilibili Styles ----------------
  function injectStyles() {
    if (document.getElementById("bili-pc-sb-style")) return;
    const style = document.createElement("style");
    style.id = "bili-pc-sb-style";
    style.textContent = `
      /* Progress bar colored segment overlay */
      #bili-pc-sb-bar {
        position: absolute;
        inset: 0;
        pointer-events: none;
        z-index: 6;
        overflow: visible;
        border-radius: inherit;
      }
      .bili-pc-sb-seg {
        position: absolute;
        top: 0;
        bottom: 0;
        height: 100%;
        opacity: 0.82;
        pointer-events: none;
        border-radius: 1px;
      }
      .bili-pc-sb-seg.is-draft {
        opacity: 0.92;
        background-image: repeating-linear-gradient(45deg, rgba(255,255,255,0.35) 0 4px, transparent 4px 8px);
      }
      .bili-pc-sb-seg.is-poi {
        width: 4px !important;
        margin-left: -2px;
        border-radius: 2px;
        opacity: 0.95;
      }

      /* Net duration next to native time duration: prevent overlap with danmaku icon and auto-hide on narrow player */
      .bpx-player-ctrl-time {
        width: auto !important;
        min-width: 90px;
      }
      .bpx-player-ctrl-time-label {
        width: auto !important;
        white-space: nowrap;
      }
      #bili-pc-sb-net-duration {
        margin-left: 4px;
        color: hsla(0, 0%, 100%, 0.65);
        font-size: 11px;
        user-select: none;
      }
      .bili-sb-narrow #bili-pc-sb-net-duration {
        display: none !important;
      }
      /* Ensure center danmaku bar can shrink gracefully so rightmost fullscreen button is never clipped */
      .bpx-player-control-bottom-center {
        min-width: 0 !important;
      }
      .bpx-player-control-bottom-right {
        flex-shrink: 0 !important;
      }

      /* Full-video category pills under title (matches native Bilibili tag aesthetics in dark & light themes) */
      #bili-pc-sb-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 6px 0 4px;
        -webkit-app-region: no-drag;
      }
      .bili-pc-sb-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 22px;
        padding: 0 8px;
        border-radius: 4px;
        font-size: 12px;
        font-weight: 500;
        line-height: 22px;
        color: var(--text1);
        background: var(--graph_bg_thin);
        border: 1px solid var(--line_regular);
        cursor: pointer;
        user-select: none;
        transition: border-color 0.15s, background-color 0.15s;
      }
      .bili-pc-sb-pill:hover {
        border-color: var(--brand_pink);
        background: var(--graph_bg_regular);
      }
      .bili-pc-sb-pill-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex-shrink: 0;
      }

      /* Native Control Bar Icon Button inside .bpx-player-control-bottom-right
         Single compact button (30px normal, native 43px fullscreen) so right-edge fullscreen button is never pushed out */
      .bili-sb-ctrl-btn {
        width: 30px;
        color: hsla(0, 0%, 100%, 0.8);
        cursor: pointer;
        user-select: none;
        transition: color 0.18s ease;
        -webkit-app-region: no-drag;
      }
      .bpx-player-container[data-screen="full"] .bili-sb-ctrl-btn,
      .bpx-player-container[data-screen="web"] .bili-sb-ctrl-btn {
        width: 43px;
      }
      .bili-sb-ctrl-btn:hover,
      .bili-sb-ctrl-btn.is-open {
        color: #fff;
      }
      .bili-sb-ctrl-btn.is-disabled {
        opacity: 0.45;
      }
      .bili-sb-ctrl-btn.is-recording {
        color: var(--brand_pink, #ff6699) !important;
      }
      .bili-sb-ctrl-btn .bpx-player-ctrl-btn-icon {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 22px;
      }
      .bili-sb-ctrl-btn .bpx-common-svg-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
      }
      .bili-sb-ctrl-btn .bili-sb-ctrl-svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      /* Fullscreen & web-fullscreen: match native 32px icon box & scaled icon proportions */
      .bpx-player-container[data-screen="full"] .bili-sb-ctrl-btn .bpx-player-ctrl-btn-icon,
      .bpx-player-container[data-screen="web"] .bili-sb-ctrl-btn .bpx-player-ctrl-btn-icon {
        height: 32px;
      }
      .bpx-player-container[data-screen="full"] .bili-sb-ctrl-btn .bpx-common-svg-icon,
      .bpx-player-container[data-screen="web"] .bili-sb-ctrl-btn .bpx-common-svg-icon {
        width: 25px;
        height: 25px;
      }
      .bili-sb-ctrl-btn .bili-sb-ctrl-badge {
        position: absolute;
        top: -4px;
        right: 1px;
        min-width: 14px;
        height: 14px;
        padding: 0 3px;
        border-radius: 7px;
        background: var(--brand_pink, #ff6699);
        color: #fff;
        font-size: 10px;
        font-weight: 600;
        line-height: 14px;
        text-align: center;
        box-sizing: border-box;
        pointer-events: none;
      }
      .bpx-player-container[data-screen="full"] .bili-sb-ctrl-btn .bili-sb-ctrl-badge,
      .bpx-player-container[data-screen="web"] .bili-sb-ctrl-btn .bili-sb-ctrl-badge {
        top: 0;
        right: 2px;
      }
      .bili-sb-ctrl-btn .bili-sb-rec-dot {
        position: absolute;
        top: -1px;
        right: 4px;
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--brand_pink, #ff6699);
        animation: biliSbPulse 1.1s infinite;
      }
      @keyframes biliSbPulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.35; transform: scale(0.8); }
      }

      /* Native-styled Player Bottom-Left Overlay Stack (Toast + Highlight Pill) */
      #bili-pc-sb-bottom-left {
        position: absolute;
        left: 16px;
        bottom: 58px;
        z-index: 60;
        display: flex;
        flex-direction: column;
        gap: 8px;
        align-items: flex-start;
        pointer-events: none;
        -webkit-app-region: no-drag;
      }
      .bpx-player-container[data-screen="full"] #bili-pc-sb-bottom-left,
      .bpx-player-container[data-screen="web"] #bili-pc-sb-bottom-left {
        bottom: 92px;
      }
      .bpx-player-container[data-screen="full"] #bili-sb-popover,
      .bpx-player-container[data-screen="web"] #bili-sb-popover {
        bottom: 88px;
      }
      .bili-sb-poi-pill {
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 12px;
        border-radius: 6px;
        background: rgba(21, 21, 21, 0.84);
        backdrop-filter: blur(8px);
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: #fff;
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
        transition: background-color 0.15s, border-color 0.15s;
      }
      .bili-sb-poi-pill:hover {
        background: rgba(21, 21, 21, 0.94);
        border-color: var(--brand_pink, #ff6699);
      }
      .bili-sb-poi-pill svg { color: var(--brand_pink, #ff6699); }

      /* Skip Notice / Undo Toast (matches Bilibili's native player toast) */
      .bili-pc-sb-notice {
        pointer-events: auto;
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 34px;
        max-width: 440px;
        padding: 6px 12px;
        border-radius: 6px;
        background: rgba(21, 21, 21, 0.88);
        backdrop-filter: blur(10px);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-left: 3px solid var(--brand_pink, #ff6699);
        color: #f1f2f3;
        font-size: 12px;
        font-family: inherit;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.38);
        animation: biliSbSlideUp 0.16s ease-out;
      }
      @keyframes biliSbSlideUp {
        from { opacity: 0; transform: translateY(6px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .bili-pc-sb-notice-text {
        line-height: 1.4;
        white-space: nowrap;
      }
      .bili-pc-sb-notice-ops {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .bili-sb-toast-link {
        border: 0;
        background: transparent;
        color: var(--brand_pink, #ff6699);
        font-size: 12px;
        font-weight: 500;
        padding: 2px 4px;
        cursor: pointer;
        font-family: inherit;
      }
      .bili-sb-toast-link:hover { text-decoration: underline; }
      .bili-sb-toast-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: hsla(0, 0%, 100%, 0.72);
        cursor: pointer;
        padding: 0;
        transition: color 0.15s, background-color 0.15s;
      }
      .bili-sb-toast-icon:hover {
        color: #fff;
        background: rgba(255, 255, 255, 0.12);
      }
      .bili-sb-toast-icon.is-danger:hover {
        color: #f85a54;
      }

      /* Native Bilibili Player Popover (anchored above bottom-right control bar) */
      #bili-sb-popover {
        position: absolute;
        right: 12px;
        bottom: 54px;
        z-index: 70;
        width: 396px;
        max-width: calc(100% - 24px);
        max-height: min(470px, calc(100% - 86px));
        display: flex;
        flex-direction: column;
        border-radius: 6px;
        background: rgba(21, 21, 21, 0.93);
        backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.09);
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.55);
        color: #f1f2f3;
        font-size: 12px;
        font-family: inherit;
        overflow: hidden;
        pointer-events: auto;
        -webkit-app-region: no-drag;
        animation: biliSbSlideUp 0.14s ease-out;
      }
      .bili-sb-pop-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 12px;
        height: 40px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        flex-shrink: 0;
      }
      .bili-sb-pop-tabs {
        display: flex;
        align-items: center;
        gap: 16px;
        height: 100%;
      }
      .bili-sb-pop-tab {
        position: relative;
        height: 100%;
        display: inline-flex;
        align-items: center;
        color: hsla(0, 0%, 100%, 0.65);
        font-size: 13px;
        cursor: pointer;
        user-select: none;
        transition: color 0.15s;
      }
      .bili-sb-pop-tab:hover { color: #fff; }
      .bili-sb-pop-tab.active {
        color: #fff;
        font-weight: 500;
      }
      .bili-sb-pop-tab.active::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 2px;
        border-radius: 1px;
        background: var(--brand_pink, #ff6699);
      }
      .bili-sb-pop-head-ops {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .bili-sb-pop-body {
        padding: 12px;
        overflow-y: auto;
        overscroll-behavior: contain;
        flex: 1;
      }
      .bili-sb-pop-body::-webkit-scrollbar { width: 5px; }
      .bili-sb-pop-body::-webkit-scrollbar-thumb {
        background: rgba(255, 255, 255, 0.2);
        border-radius: 3px;
      }
      .bili-sb-pop-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
        color: hsla(0, 0%, 100%, 0.65);
      }
      .bili-sb-pop-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        height: 26px;
        padding: 0 9px;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(255, 255, 255, 0.07);
        color: #f1f2f3;
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
        transition: background-color 0.15s, border-color 0.15s;
      }
      .bili-sb-pop-btn:hover {
        background: rgba(255, 255, 255, 0.15);
      }
      .bili-sb-pop-btn.pink {
        background: var(--brand_pink, #ff6699);
        border-color: var(--brand_pink, #ff6699);
        color: #fff;
      }
      .bili-sb-pop-btn.pink:hover {
        background: var(--brand_pink_hover, #ff8cb0);
        border-color: var(--brand_pink_hover, #ff8cb0);
      }
      .bili-sb-pop-btn.danger {
        color: #ff8a80;
        border-color: rgba(248, 90, 84, 0.45);
      }
      .bili-sb-pop-btn[disabled] {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .bili-sb-pop-input, .bili-sb-pop-select {
        height: 26px;
        padding: 0 7px;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        background: rgba(255, 255, 255, 0.06);
        color: #f1f2f3;
        font-size: 12px;
        font-family: inherit;
        outline: none;
      }
      .bili-sb-pop-select option {
        background: #1d1f24;
        color: #f1f2f3;
      }
      .bili-sb-pop-input:focus, .bili-sb-pop-select:focus {
        border-color: var(--brand_pink, #ff6699);
      }
      .bili-sb-seg-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 5px;
        background: rgba(255, 255, 255, 0.045);
        border-left: 3px solid #00d400;
        margin-bottom: 8px;
      }
      .bili-sb-seg-row.is-col {
        flex-direction: column;
        align-items: stretch;
      }
      .bili-sb-pop-empty {
        text-align: center;
        padding: 24px 12px;
        color: hsla(0, 0%, 100%, 0.52);
        line-height: 1.6;
      }
      .bili-sb-pop-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 12px;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
        background: rgba(255, 255, 255, 0.025);
        flex-shrink: 0;
      }
      /* Native-style mini switch inside popover header */
      .bili-sb-switch {
        position: relative;
        width: 30px;
        height: 16px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.25);
        cursor: pointer;
        transition: background-color 0.2s;
      }
      .bili-sb-switch.on { background: var(--brand_pink, #ff6699); }
      .bili-sb-switch::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #fff;
        transition: transform 0.2s;
      }
      .bili-sb-switch.on::after { transform: translateX(14px); }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------------- Progress Bar & Net Duration ----------------
  function findProgressContainer() {
    return (
      document.querySelector(".bpx-player-progress-schedule") ||
      document.querySelector(".bpx-player-progress-schedule-wrap") ||
      document.querySelector(".bpx-player-progress")
    );
  }

  function renderProgressBar() {
    const container = findProgressContainer();
    if (!container) return;

    let overlay = container.querySelector("#bili-pc-sb-bar");
    if (!config.enabled || !config.showProgressBar) {
      if (overlay) overlay.remove();
      renderDurationWithoutSkips(0);
      return;
    }

    const dur = getDuration();
    if (!dur || dur <= 0) {
      if (overlay) overlay.innerHTML = "";
      renderDurationWithoutSkips(0);
      return;
    }

    if (getComputedStyle(container).position === "static") {
      container.style.position = "relative";
    }
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "bili-pc-sb-bar";
      container.appendChild(overlay);
    }

    const active = getActiveSegments().filter((s) => s.actionType !== "full");
    const drafts = state.draftSegments.filter((s) => s.segment && s.segment.length === 2);
    const items = [...active, ...drafts];

    overlay.innerHTML = "";
    for (const seg of items) {
      const meta = getCategoryMeta(seg.category);
      const start = Math.max(0, Math.min(dur, seg.segment[0]));
      const end = Math.max(start, Math.min(dur, seg.segment[1]));
      const leftPct = (start / dur) * 100;
      const widthPct = seg.actionType === "poi" ? 0.5 : Math.max(0.35, ((end - start) / dur) * 100);

      const div = document.createElement("div");
      div.className = "bili-pc-sb-seg" + (seg.source === "draft" ? " is-draft" : "") + (seg.actionType === "poi" ? " is-poi" : "");
      div.style.left = `${leftPct}%`;
      div.style.width = `${widthPct}%`;
      div.style.backgroundColor = seg.source === "draft" ? meta.previewColor : meta.color;
      div.title = `${meta.name} (${formatTime(start)} - ${formatTime(end)})`;
      overlay.appendChild(div);
    }

    if (state.activeDraftStart !== null) {
      const cur = getCurrentTime();
      const s = Math.min(state.activeDraftStart, cur);
      const e = Math.max(state.activeDraftStart, cur);
      const div = document.createElement("div");
      div.className = "bili-pc-sb-seg is-draft";
      div.style.left = `${(s / dur) * 100}%`;
      div.style.width = `${Math.max(0.4, ((e - s) / dur) * 100)}%`;
      div.style.backgroundColor = "#ff6699";
      overlay.appendChild(div);
    }

    renderDurationWithoutSkips(dur);
  }

  function renderDurationWithoutSkips(dur) {
    const existing = document.getElementById("bili-pc-sb-net-duration");
    if (!config.enabled || !config.showTimeWithSkips || !dur || dur <= 0) {
      if (existing) existing.remove();
      return;
    }
    const intervals = getActiveSegments()
      .filter((s) => s.actionType === "skip" && getEffectiveMode(s) === "auto_skip" && s.segment[1] > s.segment[0])
      .map((s) => [Math.max(0, s.segment[0]), Math.min(dur, s.segment[1])])
      .sort((a, b) => a[0] - b[0]);

    if (!intervals.length) {
      if (existing) existing.remove();
      return;
    }
    const merged = [];
    for (const [s, e] of intervals) {
      if (!merged.length || s > merged[merged.length - 1][1]) {
        merged.push([s, e]);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
      }
    }
    const skippedTotal = merged.reduce((acc, [s, e]) => acc + (e - s), 0);
    if (skippedTotal < 1) {
      if (existing) existing.remove();
      return;
    }
    const netDur = Math.max(0, dur - skippedTotal);
    const durEl = document.querySelector(".bpx-player-ctrl-time-duration");
    if (!durEl) return;
    const span = existing || document.createElement("span");
    span.id = "bili-pc-sb-net-duration";
    span.title = `扣除自动跳过片段 (${Math.round(skippedTotal)}s) 后的净时长`;
    span.textContent = `(${formatTime(Math.floor(netDur))})`;
    if (!existing) durEl.insertAdjacentElement("afterend", span);
  }

  // ---------------- Full-Video Category Pills under Title ----------------
  function renderFullVideoPills() {
    const existing = document.getElementById("bili-pc-sb-pills");
    if (existing) existing.remove();
    if (!config.enabled || !config.showTitlePill) return;

    const fullSegs = getActiveSegments().filter((s) => s.actionType === "full");
    if (!fullSegs.length) return;

    const titleEl = document.querySelector("h1.video-title.tit, .video-title, h1.tit");
    if (!titleEl || !titleEl.parentElement) return;

    const wrap = document.createElement("div");
    wrap.id = "bili-pc-sb-pills";
    const seen = new Set();
    for (const seg of fullSegs) {
      if (seen.has(seg.category)) continue;
      seen.add(seg.category);
      const meta = getCategoryMeta(seg.category);
      const pill = document.createElement("span");
      pill.className = "bili-pc-sb-pill";
      pill.innerHTML = `<span class="bili-pc-sb-pill-dot" style="background:${meta.color}"></span><span>整片标签 · ${escapeHtml(meta.name)}</span>`;
      pill.title = "点击查看空降片段与投票";
      pill.onclick = (e) => {
        e.stopPropagation();
        openPopover("segments");
      };
      wrap.appendChild(pill);
    }
    titleEl.insertAdjacentElement("afterend", wrap);
  }

  // ---------------- Native Control Bar Buttons & Bottom-Left Stack ----------------
  function ensurePlayerControls() {
    const playerWrap =
      document.querySelector(".bpx-player-video-area") ||
      document.querySelector(".app_video--player") ||
      document.querySelector(".app_player--wrap");
    if (!playerWrap) return;

    if (getComputedStyle(playerWrap).position === "static") {
      playerWrap.style.position = "relative";
    }

    let bottomLeft = document.getElementById("bili-pc-sb-bottom-left");
    if (!bottomLeft) {
      bottomLeft = document.createElement("div");
      bottomLeft.id = "bili-pc-sb-bottom-left";
      for (const ev of ["mousedown", "pointerdown", "dblclick"]) {
        bottomLeft.addEventListener(ev, (e) => e.stopPropagation());
      }
      playerWrap.appendChild(bottomLeft);
    }

    const ctrlRight = document.querySelector(".bpx-player-control-bottom-right");
    if (ctrlRight && !ctrlRight.querySelector(".bili-sb-ctrl-main")) {
      const anchor =
        ctrlRight.querySelector(".bpx-player-ctrl-quality") ||
        ctrlRight.firstElementChild;

      // Single compact SponsorBlock button (native .bpx-player-ctrl-btn-icon > .bpx-common-svg-icon structure)
      const mainBtn = document.createElement("div");
      mainBtn.className = "bpx-player-ctrl-btn bili-sb-ctrl-btn bili-sb-ctrl-main";
      mainBtn.setAttribute("role", "button");
      mainBtn.innerHTML = `<div class="bpx-player-ctrl-btn-icon"><span class="bpx-common-svg-icon">${SVG.shieldSkip}</span></div>`;
      for (const ev of ["mousedown", "pointerdown", "dblclick"]) {
        mainBtn.addEventListener(ev, (e) => e.stopPropagation());
      }
      mainBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (state.popoverOpen) {
          closePopover();
        } else {
          openPopover(state.draftSegments.length > 0 || state.activeDraftStart !== null ? "submit" : "segments");
        }
      });

      if (anchor && anchor.parentElement === ctrlRight) {
        ctrlRight.insertBefore(mainBtn, anchor);
      } else {
        ctrlRight.appendChild(mainBtn);
      }
    }

    syncNarrowState();
    updateControlsBar();
  }

  function syncNarrowState() {
    const area = document.querySelector(".bpx-player-video-area");
    if (!area) return;
    area.classList.toggle("bili-sb-narrow", area.clientWidth > 0 && area.clientWidth < 820);
  }

  function updateControlsBar() {
    const active = getActiveSegments();
    const isRec = state.activeDraftStart !== null;
    const draftCount = state.draftSegments.length;

    const mainBtn = document.querySelector(".bili-sb-ctrl-main");
    if (mainBtn) {
      mainBtn.classList.toggle("is-open", state.popoverOpen);
      mainBtn.classList.toggle("is-disabled", !config.enabled);
      mainBtn.classList.toggle("is-recording", isRec);
      const count = draftCount > 0 ? draftCount : active.length;
      mainBtn.title = isRec
        ? `正在标记空降分段 (起点 ${formatTime(state.activeDraftStart)}，按 ; 结束)`
        : config.enabled
          ? (active.length ? `空降助手 · 当前视频 ${active.length} 个片段 (按 ; 快捷打点)` : "空降助手 · 片段与标记 (按 ; 快捷打点)")
          : "空降助手（已暂停）";
      mainBtn.innerHTML = `<div class="bpx-player-ctrl-btn-icon"><span class="bpx-common-svg-icon">${SVG.shieldSkip}</span>${isRec ? `<span class="bili-sb-rec-dot"></span>` : (count > 0 ? `<span class="bili-sb-ctrl-badge">${count}</span>` : "")}</div>`;
    }

    // Highlight jump pill (poi_highlight) at bottom-left
    const bottomLeft = document.getElementById("bili-pc-sb-bottom-left");
    if (bottomLeft) {
      const oldPoi = document.getElementById("bili-sb-poi-pill");
      const poiSeg = active.find((s) => s.actionType === "poi");
      if (poiSeg) {
        const pill = oldPoi || document.createElement("button");
        pill.id = "bili-sb-poi-pill";
        pill.type = "button";
        pill.className = "bili-sb-poi-pill";
        pill.innerHTML = `${SVG.spark}<span>空降至精彩时刻 ${formatTime(poiSeg.segment[0])}</span>`;
        pill.onclick = (e) => {
          e.stopPropagation();
          seekTo(poiSeg.segment[0]);
          reportViewedSegment(poiSeg.UUID);
          showInfoToast(`已空降至精彩时刻 ${formatTime(poiSeg.segment[0])}`, "#ff6699");
        };
        if (!oldPoi) bottomLeft.appendChild(pill);
      } else if (oldPoi) {
        oldPoi.remove();
      }
    }
  }

  // ---------------- Native Bottom-Left Toasts ----------------
  function clearNotice(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
  }

  function showInfoToast(text, color = "#ff6699", durationMs = 2600) {
    const wrap = document.getElementById("bili-pc-sb-bottom-left");
    if (!wrap) return;
    clearNotice("bili-pc-sb-toast-info");
    const box = document.createElement("div");
    box.id = "bili-pc-sb-toast-info";
    box.className = "bili-pc-sb-notice";
    box.style.borderLeftColor = color;
    box.innerHTML = `<span class="bili-pc-sb-notice-text">${escapeHtml(text)}</span>`;
    wrap.appendChild(box);
    setTimeout(() => box.remove(), durationMs);
  }

  function showSkipNotice(seg, fromTime, toTime, isAuto) {
    if (!config.showNotice) return;
    const wrap = document.getElementById("bili-pc-sb-bottom-left");
    if (!wrap) return;
    clearNotice("bili-pc-sb-toast-skip");

    const meta = getCategoryMeta(seg.category);
    const saved = Math.max(0, toTime - fromTime);
    const box = document.createElement("div");
    box.id = "bili-pc-sb-toast-skip";
    box.className = "bili-pc-sb-notice";
    box.style.borderLeftColor = meta.color;

    box.innerHTML = `
      <span class="bili-pc-sb-notice-text">${isAuto ? "已跳过" : "检测到"} ${escapeHtml(meta.name)} (${saved.toFixed(1)}s)</span>
      <span class="bili-pc-sb-notice-ops">
        ${isAuto
          ? `<button type="button" class="bili-sb-toast-link" data-act="unskip">撤销跳过</button>`
          : `<button type="button" class="bili-sb-toast-link" data-act="skipnow">跳过 (Enter)</button>`
        }
        ${seg.source === "server" ? `
          <button type="button" class="bili-sb-toast-icon" data-act="upvote" title="赞同此片段">${SVG.thumbUp}</button>
          <button type="button" class="bili-sb-toast-icon is-danger" data-act="downvote" title="踩此错误片段">${SVG.thumbDown}</button>
        ` : ""}
        <button type="button" class="bili-sb-toast-icon" data-act="close" title="关闭">${SVG.close}</button>
      </span>
    `;

    box.addEventListener("click", async (e) => {
      e.stopPropagation();
      const target = e.target && e.target.closest ? e.target.closest("[data-act]") : null;
      const act = target && target.getAttribute("data-act");
      if (!act) return;
      if (act === "close") {
        box.remove();
      } else if (act === "unskip") {
        state.unskippedIds.add(seg.UUID);
        seekTo(Math.max(0, fromTime));
        box.remove();
        showInfoToast("已撤销跳过（本段不再自动跳过）");
      } else if (act === "skipnow") {
        performSkip(seg, true);
        box.remove();
      } else if (act === "upvote") {
        const res = await voteOnSegment(seg.UUID, 1);
        showInfoToast(res.ok ? "投票成功，感谢反馈" : `投票失败 (HTTP ${res.status})`, res.ok ? "#2ac864" : "#f85a54");
      } else if (act === "downvote") {
        const res = await voteOnSegment(seg.UUID, 0);
        if (res.ok) {
          state.unskippedIds.add(seg.UUID);
          state.segments = state.segments.filter((s) => s.UUID !== seg.UUID);
          renderProgressBar();
          updateControlsBar();
          if (isAuto) seekTo(Math.max(0, fromTime));
        }
        showInfoToast(res.ok ? "已反对并隐藏该片段" : `投票失败 (HTTP ${res.status})`, res.ok ? "#ff7f24" : "#f85a54");
        box.remove();
      }
    });

    wrap.appendChild(box);
    if (state.activeNoticeTimer) clearTimeout(state.activeNoticeTimer);
    const keepMs = isAuto ? Math.max(2, config.skipNoticeDuration || 5) * 1000 : Math.min(12000, Math.max(4000, saved * 1000));
    state.activeNoticeTimer = setTimeout(() => {
      if (box.isConnected) box.remove();
    }, keepMs);
  }

  // ---------------- Native Player Popover (Segments / Submit) ----------------
  function closePopover() {
    state.popoverOpen = false;
    const el = document.getElementById("bili-sb-popover");
    if (el) el.remove();
    updateControlsBar();
  }

  function openPopover(tab = "segments") {
    const playerWrap =
      document.querySelector(".bpx-player-video-area") ||
      document.querySelector(".app_video--player") ||
      document.querySelector(".app_player--wrap");
    if (!playerWrap) return;

    state.popoverOpen = true;
    state.popoverTab = tab;
    let pop = document.getElementById("bili-sb-popover");
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "bili-sb-popover";
      for (const ev of ["mousedown", "pointerdown", "dblclick", "click"]) {
        pop.addEventListener(ev, (e) => e.stopPropagation());
      }
      for (const ev of ["wheel", "mousewheel", "DOMMouseScroll"]) {
        pop.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
      }
      playerWrap.appendChild(pop);
    }
    renderPopover();
    updateControlsBar();
  }

  function renderPopover() {
    const pop = document.getElementById("bili-sb-popover");
    if (!pop) return;

    const activeCount = getActiveSegments().length;
    const draftCount = state.draftSegments.length;

    pop.innerHTML = `
      <div class="bili-sb-pop-header">
        <div class="bili-sb-pop-tabs">
          <span class="bili-sb-pop-tab ${state.popoverTab === "segments" ? "active" : ""}" data-tab="segments">当前片段${activeCount ? ` (${activeCount})` : ""}</span>
          <span class="bili-sb-pop-tab ${state.popoverTab === "submit" ? "active" : ""}" data-tab="submit">标记提交${draftCount ? ` (${draftCount})` : ""}</span>
        </div>
        <div class="bili-sb-pop-head-ops">
          <div class="bili-sb-switch ${config.enabled ? "on" : ""}" id="bili-sb-quick-toggle" title="${config.enabled ? "点击暂停空降" : "点击启用空降"}"></div>
          <button type="button" class="bili-sb-toast-icon" id="bili-sb-open-settings" title="打开主界面完整设置">${SVG.gear}</button>
          <button type="button" class="bili-sb-toast-icon" id="bili-sb-pop-close" title="关闭">${SVG.close}</button>
        </div>
      </div>
      <div class="bili-sb-pop-body" id="bili-sb-pop-body"></div>
      <div class="bili-sb-pop-footer">
        <span style="color:hsla(0,0%,100%,0.5);font-size:11px">节点：${escapeHtml(normalizeServerUrl(config.serverUrl).replace(/^https?:\/\//, ""))}</span>
        <button type="button" class="bili-sb-toast-link" id="bili-sb-footer-settings">完整设置 →</button>
      </div>
    `;

    pop.querySelectorAll(".bili-sb-pop-tab").forEach((t) => {
      t.onclick = () => {
        state.popoverTab = t.dataset.tab;
        renderPopover();
      };
    });
    pop.querySelector("#bili-sb-quick-toggle").onclick = () => {
      config.enabled = !config.enabled;
      saveConfig(config);
      renderProgressBar();
      renderFullVideoPills();
      updateControlsBar();
      renderPopover();
    };
    pop.querySelector("#bili-sb-open-settings").onclick = openNativeSettingsInMainWindow;
    pop.querySelector("#bili-sb-footer-settings").onclick = openNativeSettingsInMainWindow;
    pop.querySelector("#bili-sb-pop-close").onclick = closePopover;

    const body = pop.querySelector("#bili-sb-pop-body");
    if (state.popoverTab === "segments") {
      renderPopoverSegments(body);
    } else {
      renderPopoverSubmit(body);
    }
  }

  function renderPopoverSegments(body) {
    const upName = getCurrentUploaderName();
    const isWl = isUploaderWhitelisted();
    body.innerHTML = `
      <div class="bili-sb-pop-meta">
        <span>${escapeHtml(state.bvid || "未加载视频")}</span>
        <span style="display:inline-flex;gap:6px;align-items:center">
          ${upName ? `<button type="button" class="bili-sb-pop-btn ${isWl ? "danger" : ""}" id="bili-sb-wl-btn">${isWl ? "移出白名单" : "白名单 UP"}</button>` : ""}
          <button type="button" class="bili-sb-pop-btn" id="bili-sb-refresh-btn" title="刷新云端空降数据">${SVG.refresh}刷新</button>
        </span>
      </div>
      <div id="bili-sb-seg-list"></div>
    `;

    body.querySelector("#bili-sb-refresh-btn").onclick = async () => {
      if (!state.bvid) return;
      await onVideoChanged(state.bvid, state.cid, true);
      renderPopover();
      showInfoToast("已刷新云端空降数据");
    };
    const wlBtn = body.querySelector("#bili-sb-wl-btn");
    if (wlBtn) {
      wlBtn.onclick = () => {
        if (isUploaderWhitelisted()) {
          config.whitelistedUploaders = config.whitelistedUploaders.filter((u) => u.toLowerCase() !== upName.toLowerCase());
          showInfoToast(`已将 ${upName} 移出白名单`);
        } else {
          config.whitelistedUploaders.push(upName);
          showInfoToast(`已将 ${upName} 加入白名单`);
        }
        saveConfig(config);
        renderPopover();
      };
    }

    const listEl = body.querySelector("#bili-sb-seg-list");
    if (!state.segments.length) {
      listEl.innerHTML = `<div class="bili-sb-pop-empty">当前视频暂无社区空降标注<br/>可按分号键 <code>;</code> 或切换至「标记提交」标注片段</div>`;
      return;
    }

    for (const seg of state.segments) {
      const meta = getCategoryMeta(seg.category);
      const card = document.createElement("div");
      card.className = "bili-sb-seg-row";
      card.style.borderLeftColor = meta.color;
      card.innerHTML = `
        <div style="min-width:0">
          <div style="font-weight:500;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
            ${escapeHtml(meta.name)}
            <span style="color:hsla(0,0%,100%,0.48);font-weight:400"> · ${escapeHtml(seg.actionType)}</span>
          </div>
          <div style="color:hsla(0,0%,100%,0.6);font-size:11px;margin-top:2px">
            ${seg.actionType === "full" ? "整片标记" : seg.actionType === "poi" ? `时间点 ${formatTime(seg.segment[0])}` : `${formatTime(seg.segment[0])} → ${formatTime(seg.segment[1])} (${(seg.segment[1] - seg.segment[0]).toFixed(1)}s)`}
            · 票数 ${seg.votes}
          </div>
        </div>
        <div style="display:inline-flex;gap:4px;align-items:center;flex-shrink:0">
          ${seg.actionType !== "full" ? `<button type="button" class="bili-sb-pop-btn" data-op="jump">跳转</button>` : ""}
          ${seg.source === "server" ? `
            <button type="button" class="bili-sb-toast-icon" data-op="up" title="赞同">${SVG.thumbUp}</button>
            <button type="button" class="bili-sb-toast-icon is-danger" data-op="down" title="反对">${SVG.thumbDown}</button>
            <select class="bili-sb-pop-select" style="width:68px" data-op="recat" title="投票更改分类">
              <option value="">改分类</option>
              ${Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}">${escapeHtml(v.short)}</option>`).join("")}
            </select>
          ` : ""}
        </div>
      `;

      card.addEventListener("click", async (e) => {
        const target = e.target && e.target.closest ? e.target.closest("[data-op]") : null;
        const op = target && target.getAttribute("data-op");
        if (op === "jump") {
          seekTo(seg.segment[0]);
        } else if (op === "up") {
          const r = await voteOnSegment(seg.UUID, 1);
          showInfoToast(r.ok ? "赞同投票成功" : `失败 (HTTP ${r.status})`, r.ok ? "#2ac864" : "#f85a54");
        } else if (op === "down") {
          const r = await voteOnSegment(seg.UUID, 0);
          showInfoToast(r.ok ? "反对投票成功" : `失败 (HTTP ${r.status})`, r.ok ? "#ff7f24" : "#f85a54");
          if (r.ok) {
            state.segments = state.segments.filter((x) => x.UUID !== seg.UUID);
            renderProgressBar();
            updateControlsBar();
            renderPopover();
          }
        }
      });

      const recat = card.querySelector("[data-op='recat']");
      if (recat) {
        recat.onchange = async () => {
          if (!recat.value) return;
          const r = await voteOnSegment(seg.UUID, null, recat.value);
          showInfoToast(r.ok ? "已投票修改分类" : `改分类失败 (HTTP ${r.status})`, r.ok ? "#2ac864" : "#f85a54");
          recat.value = "";
        };
      }
      listEl.appendChild(card);
    }
  }

  function renderPopoverSubmit(body) {
    const now = getCurrentTime();
    body.innerHTML = `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
        <button type="button" class="bili-sb-pop-btn pink" id="bili-sb-mark-btn">
          ${state.activeDraftStart !== null ? `结束标记 (${formatTime(state.activeDraftStart)})` : `记录起点 (${formatTime(now)})`}
        </button>
        <button type="button" class="bili-sb-pop-btn" id="bili-sb-add-poi">精彩时刻</button>
        <button type="button" class="bili-sb-pop-btn" id="bili-sb-add-full">整片标签</button>
        <button type="button" class="bili-sb-pop-btn" id="bili-sb-add-manual">手动添加</button>
      </div>
      <div id="bili-sb-draft-list"></div>
      <div style="display:flex;justify-content:flex-end;margin-top:8px">
        <button type="button" class="bili-sb-pop-btn pink" id="bili-sb-submit-all" ${state.draftSegments.length ? "" : "disabled"}>提交全部 (${state.draftSegments.length})</button>
      </div>
    `;

    body.querySelector("#bili-sb-mark-btn").onclick = () => {
      toggleMarkSegment();
      renderPopover();
    };
    body.querySelector("#bili-sb-add-poi").onclick = () => {
      const t = getCurrentTime();
      state.draftSegments.push({ UUID: `draft_${Date.now()}`, segment: [t, t], category: "poi_highlight", actionType: "poi", source: "draft" });
      updateControlsBar();
      renderProgressBar();
      renderPopover();
    };
    body.querySelector("#bili-sb-add-full").onclick = () => {
      state.draftSegments.push({ UUID: `draft_${Date.now()}`, segment: [0, 0], category: "sponsor", actionType: "full", source: "draft" });
      updateControlsBar();
      renderPopover();
    };
    body.querySelector("#bili-sb-add-manual").onclick = () => {
      const t = getCurrentTime();
      const dur = getDuration();
      state.draftSegments.push({ UUID: `draft_${Date.now()}`, segment: [t, Math.min(dur || t + 15, t + 15)], category: "sponsor", actionType: "skip", source: "draft" });
      updateControlsBar();
      renderProgressBar();
      renderPopover();
    };

    const list = body.querySelector("#bili-sb-draft-list");
    if (!state.draftSegments.length) {
      list.innerHTML = `<div class="bili-sb-pop-empty">暂无待提交片段<br/>播放中按 <code>;</code> 键或点击控制栏剪刀图标快速打点</div>`;
    } else {
      state.draftSegments.forEach((d, idx) => {
        const meta = getCategoryMeta(d.category);
        const row = document.createElement("div");
        row.className = "bili-sb-seg-row is-col";
        row.style.borderLeftColor = meta.color;
        row.innerHTML = `
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <select class="bili-sb-pop-select" style="flex:1;min-width:120px" data-field="category">
              ${Object.entries(CATEGORIES).filter(([k]) => k !== "aigc").map(([k, v]) => `<option value="${k}" ${d.category === k ? "selected" : ""}>${escapeHtml(v.name)}</option>`).join("")}
              ${Object.entries(AIGC_SUB_LABELS).map(([k, label]) => `<option value="${k}" ${d.category === k ? "selected" : ""}>AIGC · ${escapeHtml(label)}</option>`).join("")}
            </select>
            <select class="bili-sb-pop-select" data-field="actionType">
              <option value="skip" ${d.actionType === "skip" ? "selected" : ""}>跳过</option>
              <option value="mute" ${d.actionType === "mute" ? "selected" : ""}>静音</option>
              <option value="full" ${d.actionType === "full" ? "selected" : ""}>整片</option>
              <option value="poi" ${d.actionType === "poi" ? "selected" : ""}>精彩</option>
            </select>
            <button type="button" class="bili-sb-pop-btn danger" data-act="del">删</button>
          </div>
          ${d.actionType === "poi" ? `
            <div style="display:flex;gap:5px;align-items:center;margin-top:6px">
              <input class="bili-sb-pop-input" style="width:74px" data-field="start" value="${formatTime(d.segment[0])}" />
              <button type="button" class="bili-sb-pop-btn" data-act="setStart">设为当前</button>
              <button type="button" class="bili-sb-pop-btn" data-act="preview">跳转预览</button>
            </div>
          ` : d.actionType !== "full" ? `
            <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;margin-top:6px">
              <button type="button" class="bili-sb-pop-btn" data-act="sMinus">-0.5</button>
              <input class="bili-sb-pop-input" style="width:58px" data-field="start" value="${formatTime(d.segment[0])}" />
              <button type="button" class="bili-sb-pop-btn" data-act="sPlus">+0.5</button>
              <span>→</span>
              <button type="button" class="bili-sb-pop-btn" data-act="eMinus">-0.5</button>
              <input class="bili-sb-pop-input" style="width:58px" data-field="end" value="${formatTime(d.segment[1])}" />
              <button type="button" class="bili-sb-pop-btn" data-act="ePlus">+0.5</button>
            </div>
            <div style="display:flex;gap:5px;align-items:center;margin-top:6px">
              <button type="button" class="bili-sb-pop-btn" data-act="setStart">设为起</button>
              <button type="button" class="bili-sb-pop-btn" data-act="setEnd">设为终</button>
              <button type="button" class="bili-sb-pop-btn" data-act="preview">预览跳过</button>
            </div>
          ` : `<div style="color:hsla(0,0%,100%,0.55);font-size:11px;margin-top:4px">作用于整部视频</div>`}
        `;

        row.querySelector("[data-field='category']").onchange = (e) => {
          d.category = e.target.value;
          const allowed = CATEGORIES[getCategoryKey(d.category)]?.actions || ["skip"];
          if (!allowed.includes(d.actionType)) d.actionType = allowed[0];
          renderProgressBar();
          renderPopover();
        };
        row.querySelector("[data-field='actionType']").onchange = (e) => {
          d.actionType = e.target.value;
          if (d.actionType === "poi") d.segment[1] = d.segment[0];
          if (d.actionType === "full") d.segment = [0, 0];
          renderProgressBar();
          renderPopover();
        };
        const sIn = row.querySelector("[data-field='start']");
        const eIn = row.querySelector("[data-field='end']");
        if (sIn) sIn.onchange = () => {
          const v = parseTimeInput(sIn.value);
          if (v !== null) {
            d.segment[0] = v;
            if (d.actionType === "poi") d.segment[1] = v;
            renderProgressBar();
          }
        };
        if (eIn) eIn.onchange = () => {
          const v = parseTimeInput(eIn.value);
          if (v !== null) {
            d.segment[1] = v;
            renderProgressBar();
          }
        };
        row.addEventListener("click", (e) => {
          const act = e.target && e.target.getAttribute && e.target.getAttribute("data-act");
          const dur = getDuration() || 999999;
          if (act === "setStart") { d.segment[0] = getCurrentTime(); if (d.actionType === "poi") d.segment[1] = d.segment[0]; renderProgressBar(); renderPopover(); }
          else if (act === "setEnd") { d.segment[1] = getCurrentTime(); renderProgressBar(); renderPopover(); }
          else if (act === "sMinus") { d.segment[0] = Math.max(0, d.segment[0] - 0.5); renderProgressBar(); renderPopover(); }
          else if (act === "sPlus") { d.segment[0] = Math.min(d.segment[1], d.segment[0] + 0.5); renderProgressBar(); renderPopover(); }
          else if (act === "eMinus") { d.segment[1] = Math.max(d.segment[0], d.segment[1] - 0.5); renderProgressBar(); renderPopover(); }
          else if (act === "ePlus") { d.segment[1] = Math.min(dur, d.segment[1] + 0.5); renderProgressBar(); renderPopover(); }
          else if (act === "preview") {
            closePopover();
            if (d.actionType === "poi") {
              seekTo(d.segment[0]);
              showInfoToast(`已跳转至精彩时刻 ${formatTime(d.segment[0])}`);
            } else {
              state.previewDraft = {
                start: d.segment[0],
                end: d.segment[1],
                actionType: d.actionType,
                expiresAt: Date.now() + 25000,
              };
              seekTo(Math.max(0, d.segment[0] - 2));
              showInfoToast(`预览中：到达 ${formatTime(d.segment[0])} 时执行一次${d.actionType === "mute" ? "静音" : "跳过"}`);
            }
          } else if (act === "del") {
            state.draftSegments.splice(idx, 1);
            updateControlsBar();
            renderProgressBar();
            renderPopover();
          }
        });
        list.appendChild(row);
      });
    }

    body.querySelector("#bili-sb-submit-all").onclick = async () => {
      if (!state.bvid || !state.draftSegments.length) return;
      const dur = getDuration();
      for (let i = 0; i < state.draftSegments.length; i++) {
        const seg = state.draftSegments[i];
        if (seg.actionType === "skip" || seg.actionType === "mute") {
          const [s, e] = seg.segment || [0, 0];
          if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s || e - s < 0.5) {
            showInfoToast(`第 ${i + 1} 条片段时间范围无效（终点需大于起点至少 0.5 秒）`, "#f85a54", 4000);
            return;
          }
          if (dur > 0 && s >= dur) {
            showInfoToast(`第 ${i + 1} 条片段起点超出视频总时长`, "#f85a54", 4000);
            return;
          }
        }
      }
      const btn = body.querySelector("#bili-sb-submit-all");
      btn.disabled = true;
      btn.textContent = "提交中...";
      try {
        const res = await submitSegmentsToServer(state.bvid, state.cid, dur, state.draftSegments);
        if (res.ok) {
          state.draftSegments = [];
          await onVideoChanged(state.bvid, state.cid, true);
          showInfoToast("片段提交成功，感谢为社区做贡献", "#2ac864");
          closePopover();
        } else {
          showInfoToast(`提交失败 (HTTP ${res.status}): ${res.text.slice(0, 70)}`, "#f85a54", 4500);
          btn.disabled = false;
          btn.textContent = `提交全部 (${state.draftSegments.length})`;
        }
      } catch (e) {
        showInfoToast(`提交异常：${e.message}`, "#f85a54", 4500);
        btn.disabled = false;
        btn.textContent = `提交全部 (${state.draftSegments.length})`;
      }
    };
  }

  // ---------------- Core Skip & Mute Engine ----------------
  function performSkip(seg) {
    const now = getCurrentTime();
    const target = seg.segment[1];
    state.skippedIds.add(seg.UUID);
    state.recentlySkippedAt.set(seg.UUID, Date.now());
    seekTo(target);

    const saved = Math.max(0, target - Math.max(now, seg.segment[0]));
    config.stats.skipCount = (config.stats.skipCount || 0) + 1;
    config.stats.secondsSaved = (config.stats.secondsSaved || 0) + saved;
    saveConfig(config);

    reportViewedSegment(seg.UUID);
    showSkipNotice(seg, now, target, true);
  }

  function handleTimeTick() {
    if (!config.enabled || !state.bvid) return;

    const now = getCurrentTime();
    const prev = state.lastKnownTime;
    state.lastKnownTime = now;
    const isSeekJump = Math.abs(now - prev) > 1.8;

    if (state.previewDraft) {
      const pd = state.previewDraft;
      if (Date.now() > pd.expiresAt) {
        state.previewDraft = null;
      } else if (pd.actionType === "skip" && now >= pd.start && now < pd.end - 0.15) {
        state.previewDraft = null;
        seekTo(pd.end);
        showInfoToast(`预览跳过完成：${formatTime(pd.start)} → ${formatTime(pd.end)}`, "#2ac864");
        return;
      } else if (pd.actionType === "mute") {
        if (now >= pd.start && now < pd.end - 0.15 && !pd.muted) {
          pd.muted = true;
          setPlayerMuted(true);
          showInfoToast(`预览静音中 (${formatTime(pd.start)} → ${formatTime(pd.end)})`);
        } else if (pd.muted && now >= pd.end) {
          setPlayerMuted(false);
          state.previewDraft = null;
          showInfoToast("预览静音完成", "#2ac864");
        }
      }
    }

    if (isUploaderWhitelisted()) return;

    const active = getActiveSegments();
    if (state.activeDraftStart !== null) {
      renderProgressBar();
    }
    if (!active.length) return;

    let stillInMutedSegment = false;
    const dur = getDuration();

    for (const seg of active) {
      if (seg.actionType === "full" || seg.actionType === "poi") continue;
      const [start, rawEnd] = seg.segment;
      const end = dur > 0 ? Math.min(rawEnd, dur) : rawEnd;
      if (end <= start) continue;

      if (now < start - 2 && state.skippedIds.has(seg.UUID)) {
        state.skippedIds.delete(seg.UUID);
      }

      const mode = getEffectiveMode(seg);
      if (mode === "show_only" || mode === "disabled") continue;

      const inRange = now >= start && now < end - 0.25;
      if (!inRange) {
        if (state.manualPromptUuid === seg.UUID) {
          state.manualPromptUuid = null;
          clearNotice("bili-pc-sb-toast-skip");
        }
        continue;
      }

      if (seg.actionType === "mute") {
        stillInMutedSegment = true;
        if (mode === "auto_skip" && !state.unskippedIds.has(seg.UUID) && !state.mutedBySb) {
          if (!isPlayerMuted()) {
            setPlayerMuted(true);
            state.mutedBySb = true;
            state.mutedSegUuid = seg.UUID;
            showInfoToast(`自动静音 · ${getCategoryMeta(seg.category).name}`, getCategoryMeta(seg.category).color);
          }
        }
        continue;
      }

      if (state.unskippedIds.has(seg.UUID)) continue;

      if (mode === "auto_skip") {
        if (isSeekJump && !config.skipOnSeek && now > start + 1.2) continue;
        const recentTs = state.recentlySkippedAt.get(seg.UUID) || 0;
        if (!state.skippedIds.has(seg.UUID) && Date.now() - recentTs > 2000) {
          performSkip(seg);
          break;
        }
      } else if (mode === "manual_skip") {
        if (state.manualPromptUuid !== seg.UUID) {
          state.manualPromptUuid = seg.UUID;
          showSkipNotice(seg, now, end, false);
        }
      }
    }

    if (state.mutedBySb && !stillInMutedSegment) {
      setPlayerMuted(false);
      state.mutedBySb = false;
      state.mutedSegUuid = null;
    }
  }

  // ---------------- Mark Draft Segment ----------------
  function toggleMarkSegment() {
    const now = getCurrentTime();
    if (state.activeDraftStart === null) {
      state.activeDraftStart = now;
      showInfoToast(`已记录片段起点 ${formatTime(now)}，再次点击或按 ; 结束`);
    } else {
      const start = Math.min(state.activeDraftStart, now);
      const end = Math.max(state.activeDraftStart, now);
      state.activeDraftStart = null;
      if (end - start < 0.5) {
        showInfoToast("片段时长不足 0.5 秒，已取消", "#ff7f24");
      } else {
        state.draftSegments.push({
          UUID: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          segment: [start, end],
          category: "sponsor",
          actionType: "skip",
          description: "",
          source: "draft",
        });
        showInfoToast(`已暂存片段 ${formatTime(start)} → ${formatTime(end)}，点击空降图标提交`, "#2ac864");
      }
    }
    updateControlsBar();
    renderProgressBar();
    if (state.popoverOpen) renderPopover();
  }

  // ---------------- Danmaku Time-Jump Parser ----------------
  function parseChineseNumber(str) {
    const map = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    if (str === "十") return "10";
    if (str.length === 2 && str[0] === "十") return String(10 + (map[str[1]] || 0));
    if (str.length === 2 && str[1] === "十") return String((map[str[0]] || 1) * 10);
    if (str.length === 3 && str[1] === "十") return String((map[str[0]] || 1) * 10 + (map[str[2]] || 0));
    return str.split("").map((c) => (map[c] !== undefined ? map[c] : c)).join("");
  }

  function parseDanmakuTargetTime(text, currentTime) {
    if (!text || text.length > 40) return null;
    if (!/空降|跳过|右|→|进度|正片|拉到|直接|\d{1,2}[:：]\d{2}/.test(text)) return null;
    const norm = text.replace(/[零一二三四五六七八九两十]+/g, parseChineseNumber);
    const m = /(?:(\d{1,2})\s*(?:小时|h|H|:|：)\s*)?(\d{1,2})\s*(?:分钟|分|:|：)\s*(\d{1,2}|整)?\s*(?:秒|s|S)?/.exec(norm);
    if (m) {
      const h = m[1] ? parseInt(m[1], 10) : 0;
      const min = parseInt(m[2], 10);
      const sec = !m[3] || m[3] === "整" ? 0 : parseInt(m[3], 10);
      if (min < 60 && sec < 60) return h * 3600 + min * 60 + sec;
    }
    const off = /(?:右|右滑|按|→)\s*(\d{1,2})\s*(?:下|次)/.exec(norm);
    if (off) return currentTime + parseInt(off[1], 10) * 5;
    return null;
  }

  let danmakuObserver = null;
  function setupDanmakuObserver() {
    if (danmakuObserver) {
      danmakuObserver.disconnect();
      danmakuObserver = null;
    }
    if (!config.enableDanmakuSkip) return;
    const dmWrap = document.querySelector(".bpx-player-row-dm-wrap, .bpx-player-dm-wrap");
    if (!dmWrap) return;

    danmakuObserver = new MutationObserver((mutations) => {
      if (!config.enabled || !config.enableDanmakuSkip) return;
      const now = getCurrentTime();
      const dur = getDuration();
      for (const mut of mutations) {
        for (const node of mut.addedNodes) {
          if (node.nodeType !== 1) continue;
          const txt = (node.textContent || "").trim();
          if (!txt || state.danmakuSeen.has(txt)) continue;
          const target = parseDanmakuTargetTime(txt, now);
          if (target !== null && target > now + 5 && (dur <= 0 || target < dur - 2)) {
            state.danmakuSeen.add(txt);
            const seg = {
              UUID: `dm_${Math.round(now)}_${Math.round(target)}`,
              segment: [now, target],
              category: "sponsor",
              actionType: "skip",
              source: "danmaku",
              description: `弹幕空降: ${txt}`,
            };
            const overlaps = state.segments.some((s) => s.segment[0] <= now + 5 && s.segment[1] >= now - 5);
            if (!overlaps) {
              state.segments.push(seg);
              renderProgressBar();
              showSkipNotice(seg, now, target, false);
            }
          }
        }
      }
    });
    danmakuObserver.observe(dmWrap, { childList: true, subtree: true });
  }

  // ---------------- Video Change Detection ----------------
  async function onVideoChanged(bvid, cid, ignoreCache = false) {
    if (!bvid) return;
    const seq = ++state.fetchSeq;
    const changed = bvid !== state.bvid || String(cid || "") !== String(state.cid || "");
    state.bvid = bvid;
    state.cid = cid ? String(cid) : "";
    if (changed) {
      state.segments = [];
      state.draftSegments = [];
      state.activeDraftStart = null;
      state.previewDraft = null;
      state.skippedIds.clear();
      state.recentlySkippedAt.clear();
      state.unskippedIds.clear();
      state.manualPromptUuid = null;
      state.danmakuSeen.clear();
      if (state.mutedBySb) {
        setPlayerMuted(false);
        state.mutedBySb = false;
        state.mutedSegUuid = null;
      }
      clearNotice("bili-pc-sb-toast-skip");
    }
    ensurePlayerControls();
    renderProgressBar();
    renderFullVideoPills();

    if (!config.enabled) return;

    try {
      const segs = await fetchSegments(bvid, cid, ignoreCache);
      if (seq !== state.fetchSeq) return;
      state.segments = segs;
      renderProgressBar();
      renderFullVideoPills();
      updateControlsBar();
      if (state.popoverOpen) renderPopover();
      setupDanmakuObserver();
    } catch (e) {
      console.warn("[BiliPC-SB] Fetch segments failed:", e);
    }
  }

  function checkManifestSync(force = false) {
    const p = getPlayer();
    if (!p || typeof p.getManifest !== "function") return;
    try {
      const m = p.getManifest();
      if (!m || !m.bvid) return;
      const cid = m.cid ? String(m.cid) : "";
      if (force || m.bvid !== state.bvid || cid !== state.cid) {
        onVideoChanged(m.bvid, cid, force);
      } else {
        if (!document.getElementById("bili-pc-sb-bar") && getActiveSegments().length > 0) {
          renderProgressBar();
        }
        if (!document.querySelector(".bili-sb-ctrl-main")) {
          ensurePlayerControls();
        }
      }
    } catch (_) {}
  }

  // ---------------- Hotkeys & Global Dismiss ----------------
  function onKeyDown(e) {
    if (e.key === "Escape" && state.popoverOpen) {
      closePopover();
      return;
    }
    if (!config.enabled || !config.enableHotkeys) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;

    if (e.key === ";" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      toggleMarkSegment();
    } else if (e.key === "'" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      openPopover("submit");
    } else if (e.key === "Enter" && state.manualPromptUuid) {
      const seg = state.segments.find((s) => s.UUID === state.manualPromptUuid);
      if (seg) {
        e.preventDefault();
        performSkip(seg);
        clearNotice("bili-pc-sb-toast-skip");
      }
    }
  }

  // ---------------- Bootstrap & Cross-Window Live Config Sync ----------------
  function attachToPlayer(p) {
    if (!p || p.__biliPcSbAttached) return;
    p.__biliPcSbAttached = true;
    state.player = p;

    try {
      p.on("Player_LoadedMetadata", () => checkManifestSync(false));
      p.on("Player_Initialized", () => checkManifestSync(false));
      p.on("Player_PlayUrl_Done", () => checkManifestSync(false));
      p.on("Player_TimeUpdate", handleTimeTick);
      p.on("Player_DurationChange", renderProgressBar);
      p.on("Player_Statue_Changed", () => setTimeout(() => { ensurePlayerControls(); renderProgressBar(); }, 200));
    } catch (e) {
      console.warn("[BiliPC-SB] Event bind warning:", e);
    }

    ensurePlayerControls();
    checkManifestSync(false);
  }

  function start() {
    injectStyles();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", () => setTimeout(() => { syncNarrowState(); renderProgressBar(); }, 120));
    document.addEventListener("click", () => {
      if (state.popoverOpen) closePopover();
    });

    // Live sync whenever user modifies settings inside Main Window `设置 -> 空降助手`
    window.addEventListener("storage", (e) => {
      if (e.key === STORAGE_KEY) {
        const prevServer = normalizeServerUrl(config.serverUrl);
        config = loadConfig();
        const nextServer = normalizeServerUrl(config.serverUrl);
        if (prevServer !== nextServer) {
          prefixCache.clear();
          if (state.bvid) onVideoChanged(state.bvid, state.cid, true);
        }
        renderProgressBar();
        renderFullVideoPills();
        updateControlsBar();
        setupDanmakuObserver();
        if (state.popoverOpen) renderPopover();
      }
    });

    setInterval(() => {
      if (window.biliPlayer && !window.biliPlayer.__biliPcSbAttached) {
        attachToPlayer(window.biliPlayer);
      }
      checkManifestSync(false);
      syncNarrowState();
      handleTimeTick();
    }, 350);

    window.__BILI_PC_SB__ = {
      getState: () => ({
        bvid: state.bvid,
        cid: state.cid,
        segmentsCount: state.segments.length,
        activeCount: getActiveSegments().length,
        serverUrl: config.serverUrl,
        enabled: config.enabled,
        uploader: getCurrentUploaderName(),
      }),
      openPopover: (tab = "segments") => openPopover(tab),
      openSettings: openNativeSettingsInMainWindow,
      reload: () => state.bvid && onVideoChanged(state.bvid, state.cid, true),
    };

    console.info(`[BiliPC-SB] Ready (Native Bilibili UI, server=${config.serverUrl})`);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
