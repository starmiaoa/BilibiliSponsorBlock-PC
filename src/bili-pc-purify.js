/* Bilibili PC Client Purify (Removes FlyVideoCard / AdArea / Home Feed Ads & Blocks Ad Requests) */
(function () {
  "use strict";
  if (window.__BILI_PC_PURIFY_LOADED__) return;
  window.__BILI_PC_PURIFY_LOADED__ = true;

  const STORAGE_KEY = "bili_pc_sb_config_v1";

  function isPurifyEnabled() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return true;
      const cfg = JSON.parse(raw);
      return cfg.purifyAds !== false;
    } catch (_) {
      return true;
    }
  }

  function isHomePurifyEnabled() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return true;
      const cfg = JSON.parse(raw);
      return cfg.purifyHomeAds !== false;
    } catch (_) {
      return true;
    }
  }

  // Expose helper so SponsorBlock settings panel can toggle CSS immediately
  function applyPurifyClass() {
    const root = document.documentElement;
    if (!root) return;
    root.classList.toggle("bili-pc-purify-on", isPurifyEnabled());
    root.classList.toggle("bili-pc-purify-home-on", isHomePurifyEnabled());
    if (typeof syncLabelVisibility === "function") syncLabelVisibility();
  }
  window.__BILI_PC_APPLY_PURIFY__ = applyPurifyClass;

  // Inject CSS as early as possible to guarantee zero flash of AdArea / FlyVideoCard
  const style = document.createElement("style");
  style.id = "bili-pc-purify-style";
  style.textContent = `
    html.bili-pc-purify-on .ad-area,
    html.bili-pc-purify-on .ad-area-placeholder,
    html.bili-pc-purify-on .fly_video_card,
    html.bili-pc-purify-on .picture-ad-card,
    html.bili-pc-purify-on .ad-feedback-modal {
      display: none !important;
      height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: hidden !important;
    }
    html.bili-pc-purify-home-on .picture-ad-card,
    html.bili-pc-purify-home-on .bili-video-card:has(.ad_tag),
    html.bili-pc-purify-home-on .bili-video-card:has(.icon-rocket),
    html.bili-pc-purify-home-on .bili-video-card:has([class*="fly_video"]) {
      display: none !important;
    }
    .bili-pc-sb-thumb-badge {
      position: absolute;
      top: 6px;
      left: 6px;
      z-index: 9;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 20px;
      padding: 0 6px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 500;
      line-height: 20px;
      color: #fff;
      background: rgba(24, 25, 28, 0.78);
      backdrop-filter: blur(6px);
      pointer-events: none;
      user-select: none;
    }
    .bili-pc-sb-thumb-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    html.bili-pc-sb-labels-off .bili-pc-sb-thumb-badge { display: none !important; }
  `;
  (document.head || document.documentElement).appendChild(style);
  applyPurifyClass();

  // Helper to filter ad items out of Bilibili API JSON payloads
  function filterApiPayload(url, text) {
    if (!text || typeof text !== "string") return text;
    try {
      // 1. Player right-sidebar AdArea API: /x/web-show/res/locs?ids=5834
      if (isPurifyEnabled() && url.includes("/x/web-show/res/locs") && url.includes("5834")) {
        const json = JSON.parse(text);
        if (json && json.data && json.data["5834"]) {
          json.data["5834"] = [];
          return JSON.stringify(json);
        }
      }

      // 2. Home recommended feed & CLIENT_SELECTED carousel: /x/web-interface/wbi/index/top/feed/rcmd
      if (isHomePurifyEnabled() && url.includes("/index/top/feed/rcmd")) {
        const json = JSON.parse(text);
        if (json && json.data && Array.isArray(json.data.item)) {
          const before = json.data.item.length;
          json.data.item = json.data.item.filter((item) => {
            if (!item) return false;
            if (item.goto === "ad") return false;
            if (item.is_ad || item.is_ad_loc) return false;
            if (item.business_info && (item.business_info.creative_id || item.business_info.is_ad || item.business_info.ad_cb || item.business_info.archive)) {
              return false;
            }
            return true;
          });
          if (json.data.item.length !== before) {
            return JSON.stringify(json);
          }
        }
      }

      // 3. Video related/detail view fallback: strip any cm/ad items in Related or Spec if present
      if (isPurifyEnabled() && url.includes("/x/web-interface/view/detail")) {
        const json = JSON.parse(text);
        if (json && json.data) {
          let changed = false;
          if (Array.isArray(json.data.Related)) {
            const origLen = json.data.Related.length;
            json.data.Related = json.data.Related.filter(
              (item) => item && !item.is_ad && !item.is_ad_loc && item.goto !== "ad" && !item.business_info
            );
            if (json.data.Related.length !== origLen) changed = true;
          }
          if (changed) return JSON.stringify(json);
        }
      }
    } catch (_) {
      // Never break original API response on parse errors
    }
    return text;
  }

  // Intercept XMLHttpRequest (used by axios inside Bilibili PC renderer)
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  const responseTextDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "responseText");
  const responseDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "response");

  XMLHttpRequest.prototype.open = function (method, url) {
    this.__biliPurifyUrl = typeof url === "string" ? url : String(url || "");
    return origOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function () {
    const url = this.__biliPurifyUrl || "";
    const shouldInspect =
      (url.includes("/x/web-show/res/locs") && url.includes("5834")) ||
      url.includes("/index/top/feed/rcmd") ||
      url.includes("/x/web-interface/view/detail");

    if (shouldInspect && responseTextDesc && responseDesc) {
      let cachedFiltered = null;
      let cachedRaw = null;
      const getFiltered = (xhr) => {
        const raw = responseTextDesc.get.call(xhr);
        if (raw === cachedRaw && cachedFiltered !== null) return cachedFiltered;
        cachedRaw = raw;
        cachedFiltered = filterApiPayload(url, raw);
        return cachedFiltered;
      };
      try {
        Object.defineProperty(this, "responseText", {
          configurable: true,
          get() {
            if (this.readyState === 4) return getFiltered(this);
            return responseTextDesc.get.call(this);
          },
        });
        Object.defineProperty(this, "response", {
          configurable: true,
          get() {
            if (this.readyState === 4 && (!this.responseType || this.responseType === "text")) {
              return getFiltered(this);
            }
            if (this.readyState === 4 && this.responseType === "json") {
              try {
                return JSON.parse(getFiltered(this));
              } catch (_) {
                return responseDesc.get.call(this);
              }
            }
            return responseDesc.get.call(this);
          },
        });
      } catch (_) {}
    }
    return origSend.apply(this, arguments);
  };

  // Also intercept fetch() in case newer/auxiliary code paths use fetch
  if (typeof window.fetch === "function") {
    const origFetch = window.fetch.bind(window);
    window.fetch = async function (input, init) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      const res = await origFetch(input, init);
      const shouldInspect =
        (url.includes("/x/web-show/res/locs") && url.includes("5834")) ||
        url.includes("/index/top/feed/rcmd") ||
        url.includes("/x/web-interface/view/detail");
      if (!shouldInspect) return res;
      try {
        const cloned = res.clone();
        const text = await cloned.text();
        const filtered = filterApiPayload(url, text);
        if (filtered === text) return res;
        return new Response(filtered, {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        });
      } catch (_) {
        return res;
      }
    };
  }

  // Listen for storage updates across main/player windows
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) {
      applyPurifyClass();
      syncLabelVisibility();
    }
  });

  // ---------------- Video Card Full-Video Labels (Re:BSB /api/videoLabels) ----------------
  const LABEL_META = {
    sponsor:          { text: "整片恰饭", color: "#00d400", light: true },
    selfpromo:        { text: "整片自推", color: "#ffff00", light: true },
    exclusive_access: { text: "品牌合作", color: "#008a5c", light: false },
    aigc:             { text: "AIGC",    color: "#7c4dff", light: false },
    aigc_voiceover:   { text: "AI配音",  color: "#7c4dff", light: false },
    aigc_script:      { text: "AI脚本",  color: "#7c4dff", light: false },
    aigc_video:       { text: "AI视频",  color: "#7c4dff", light: false },
    aigc_overall:     { text: "AI生成",  color: "#7c4dff", light: false },
  };

  function getSbConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function isThumbnailLabelsEnabled() {
    const cfg = getSbConfig();
    return cfg.enabled !== false && cfg.showThumbnailLabels !== false && cfg.fullVideoSegments !== false;
  }

  function syncLabelVisibility() {
    if (document.documentElement) {
      document.documentElement.classList.toggle("bili-pc-sb-labels-off", !isThumbnailLabelsEnabled());
    }
  }
  syncLabelVisibility();

  const LABEL_CACHE_TTL_MS = 5 * 60 * 1000;
  const labelPrefixCache = new Map(); // key -> { ts, map }
  const labelInFlight = new Map();
  const queuedPrefixes = [];
  let activeFetches = 0;

  async function sha256Prefix4(str) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    const arr = new Uint8Array(buf);
    return ((arr[0] << 8) | arr[1]).toString(16).padStart(4, "0");
  }

  function pumpLabelQueue() {
    while (activeFetches < 3 && queuedPrefixes.length > 0) {
      const job = queuedPrefixes.shift();
      activeFetches++;
      job().finally(() => {
        activeFetches--;
        pumpLabelQueue();
      });
    }
  }

  function fetchVideoLabelMap(prefix) {
    const cfg = getSbConfig();
    const primary = String(cfg.serverUrl || "https://bsb.prts.cc").trim().replace(/\/+$/, "");
    const fallback = String(cfg.fallbackServerUrl || "https://bsb.mugendaimewtype.com").trim().replace(/\/+$/, "");
    const servers = primary === fallback ? [primary] : [primary, fallback];
    const key = `${primary}::${prefix}`;

    const cached = labelPrefixCache.get(key);
    if (cached && Date.now() - cached.ts < LABEL_CACHE_TTL_MS) {
      return Promise.resolve(cached.map);
    }
    if (labelInFlight.has(key)) return labelInFlight.get(key);

    const p = new Promise((resolve) => {
      queuedPrefixes.push(async () => {
        const map = new Map();
        let authoritative = false;
        for (const base of servers) {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 5000);
          try {
            const res = await fetch(`${base}/api/videoLabels/${prefix}`, { signal: ctrl.signal });
            clearTimeout(t);
            if (res.status === 200) {
              const arr = await res.json();
              if (Array.isArray(arr)) {
                for (const item of arr) {
                  if (item && item.videoID && Array.isArray(item.segments) && item.segments.length) {
                    map.set(item.videoID, item.segments[0].category);
                  }
                }
              }
              authoritative = true;
              break;
            } else if (res.status === 404) {
              authoritative = true;
              break;
            }
          } catch (_) {
            clearTimeout(t);
          }
        }
        // Only cache authoritative 200/404 responses; never permanently cache network timeouts/errors
        if (authoritative) {
          labelPrefixCache.set(key, { ts: Date.now(), map });
        }
        labelInFlight.delete(key);
        resolve(map);
      });
      pumpLabelQueue();
    });
    labelInFlight.set(key, p);
    return p;
  }

  function extractBvidFromCard(card) {
    const a = card.querySelector("a[href*='BV1']");
    if (a) {
      const m = /(BV1[0-9A-Za-z]{9})/.exec(a.getAttribute("href") || "");
      if (m) return m[1];
    }
    return null;
  }

  async function annotateCard(card) {
    if (!isThumbnailLabelsEnabled() || !card) return;
    const bvid = extractBvidFromCard(card);
    if (!bvid) return;
    if (card.dataset.biliSbLabeled === bvid) return;

    // Remove any stale badge from a recycled Vue card DOM node
    card.querySelectorAll(".bili-pc-sb-thumb-badge").forEach((el) => el.remove());
    card.dataset.biliSbLabeled = bvid;

    const prefix = await sha256Prefix4(bvid);
    const map = await fetchVideoLabelMap(prefix);
    // Re-check in case Vue recycled this card while the network request was in flight
    if (extractBvidFromCard(card) !== bvid) return;

    const cat = map.get(bvid);
    if (!cat) return;

    const meta = LABEL_META[cat] || LABEL_META[cat.startsWith("aigc_") ? "aigc" : ""] || null;
    if (!meta) return;

    const cover =
      card.querySelector(".bili-video-card__image--wrap, .bili-video-card__cover, .cover-wrap") ||
      (card.querySelector("img") && card.querySelector("img").parentElement);
    if (!cover || cover.querySelector(".bili-pc-sb-thumb-badge")) return;
    if (getComputedStyle(cover).position === "static") cover.style.position = "relative";

    const badge = document.createElement("span");
    badge.className = "bili-pc-sb-thumb-badge";
    const dot = document.createElement("span");
    dot.className = "bili-pc-sb-thumb-dot";
    dot.style.background = meta.color;
    badge.appendChild(dot);
    badge.appendChild(document.createTextNode(meta.text));
    cover.appendChild(badge);
  }

  function initCardLabelObserver() {
    if (typeof IntersectionObserver !== "function") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          if (ent.isIntersecting) {
            io.unobserve(ent.target);
            annotateCard(ent.target);
          }
        }
      },
      { rootMargin: "120px" }
    );

    const observeCards = () => {
      if (!isThumbnailLabelsEnabled()) return;
      const cards = document.querySelectorAll(".bili-video-card");
      if (!cards.length) return;
      cards.forEach((card) => {
        const bvid = extractBvidFromCard(card);
        if (!bvid) return;
        if (card.dataset.biliSbObserved !== bvid) {
          // Card is new or recycled by Vue for a different video -> clear old badge and re-observe
          card.querySelectorAll(".bili-pc-sb-thumb-badge").forEach((el) => el.remove());
          delete card.dataset.biliSbLabeled;
          card.dataset.biliSbObserved = bvid;
          io.observe(card);
        }
      });
    };

    // Throttled MutationObserver (coalesces high-frequency danmaku/scroll DOM updates)
    let scanTimer = null;
    const scheduleScan = () => {
      if (scanTimer !== null) return;
      scanTimer = setTimeout(() => {
        scanTimer = null;
        observeCards();
      }, 160);
    };

    const mo = new MutationObserver(scheduleScan);
    if (document.body) {
      mo.observe(document.body, { childList: true, subtree: true });
      observeCards();
    } else {
      document.addEventListener("DOMContentLoaded", () => {
        mo.observe(document.body, { childList: true, subtree: true });
        observeCards();
      }, { once: true });
    }
  }
  initCardLabelObserver();

  console.info("[BiliPC-Purify] Loaded: player AdArea/FlyVideoCard + home feed ad blocker + thumbnail labels active.");
})();
