/* Shared configuration, category metadata, and Re:BSB API utilities for Bilibili PC Client */

export const STORAGE_KEY = "bili_pc_sb_config_v1";
export const OPEN_SETTINGS_SIGNAL_KEY = "bili_pc_sb_open_settings_v1";
export const USER_AGENT = "BiliSponsorBlock-PC/1.1.0";

export const PRESET_SERVERS = [
  { name: "Re:BSB 主节点 (SG)", url: "https://bsb.prts.cc" },
  { name: "Re:BSB 备用节点 (CF)", url: "https://bsb.mugendaimewtype.com" },
  { name: "国内加速镜像 (CN)", url: "https://bsb.konfan.cn" },
  { name: "EdgeOne 加速镜像", url: "https://eo.bsb.9612306.xyz" },
];

export const CATEGORIES = {
  sponsor:          { name: "赞助广告 / 恰饭",     short: "恰饭",   color: "#00d400", previewColor: "#007800", actions: ["skip", "mute", "full"], defaultMode: "auto_skip" },
  selfpromo:        { name: "无偿 / 自我推广",     short: "自推",   color: "#ffff00", previewColor: "#bfbf35", actions: ["skip", "mute", "full"], defaultMode: "manual_skip" },
  interaction:      { name: "三连 / 互动提醒",     short: "三连",   color: "#cc00ff", previewColor: "#6c0087", actions: ["skip", "mute"],         defaultMode: "manual_skip" },
  intro:            { name: "过场 / 开场动画",     short: "片头",   color: "#00ffff", previewColor: "#008080", actions: ["skip", "mute"],         defaultMode: "manual_skip" },
  outro:            { name: "鸣谢 / 片尾画面",     short: "片尾",   color: "#0202ed", previewColor: "#000070", actions: ["skip", "mute"],         defaultMode: "manual_skip" },
  preview:          { name: "回顾 / 概要预告",     short: "回顾",   color: "#008fd6", previewColor: "#005799", actions: ["skip", "mute"],         defaultMode: "show_only" },
  filler:           { name: "离题闲聊 / 玩笑",     short: "闲聊",   color: "#7300ff", previewColor: "#2e0066", actions: ["skip", "mute"],         defaultMode: "disabled" },
  music_offtopic:   { name: "音乐中的非音乐部分",   short: "非音乐", color: "#ff9900", previewColor: "#a6634a", actions: ["skip"],                 defaultMode: "auto_skip" },
  padding:          { name: "填充 / 前黑 / 后黑",   short: "填充",   color: "#61666d", previewColor: "#333333", actions: ["skip"],                 defaultMode: "auto_skip" },
  jumpscare:        { name: "突发惊吓 / 高能预警", short: "预警",   color: "#f85a54", previewColor: "#9f1922", actions: ["mute"],                 defaultMode: "auto_skip" },
  poi_highlight:    { name: "精彩时刻 / 空降点",   short: "精彩",   color: "#ff6699", previewColor: "#ad1c5b", actions: ["poi"],                  defaultMode: "manual_skip" },
  exclusive_access: { name: "品牌合作 / 整片推广", short: "合作",   color: "#0eb350", previewColor: "#046e35", actions: ["full"],                 defaultMode: "show_only" },
  aigc:             { name: "AIGC 内容标识",       short: "AIGC",   color: "#8f56e4", previewColor: "#5627b3", actions: ["full"],                 defaultMode: "show_only" },
};

export const AIGC_SUB_LABELS = {
  aigc_voiceover: "AI 配音",
  aigc_script: "AI 脚本",
  aigc_video: "AI 视频",
  aigc_overall: "AI 全生成",
};

export const SKIP_MODES = [
  { value: "auto_skip", label: "自动跳过 / 静音" },
  { value: "manual_skip", label: "手动跳过提示" },
  { value: "show_only", label: "仅进度条标记" },
  { value: "disabled", label: "关闭" },
];

export function getCategoryKey(cat) {
  if (!cat) return "sponsor";
  if (cat.startsWith("aigc_")) return "aigc";
  return CATEGORIES[cat] ? cat : "sponsor";
}

export function getCategoryMeta(cat) {
  const key = getCategoryKey(cat);
  const base = CATEGORIES[key] || CATEGORIES.sponsor;
  if (AIGC_SUB_LABELS[cat]) {
    return { ...base, name: AIGC_SUB_LABELS[cat], short: AIGC_SUB_LABELS[cat] };
  }
  return base;
}

export function generateUserId(len = 36) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  let out = "";
  for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length];
  return out;
}

export function buildDefaultConfig() {
  const categoryModes = {};
  for (const [k, v] of Object.entries(CATEGORIES)) {
    categoryModes[k] = v.defaultMode;
  }
  return {
    enabled: true,
    serverUrl: "https://bsb.prts.cc",
    fallbackServerUrl: "https://bsb.mugendaimewtype.com",
    userId: generateUserId(36),
    username: "",
    categoryModes,
    minDuration: 0,
    skipNoticeDuration: 5,
    skipOnSeek: true,
    muteSegments: true,
    fullVideoSegments: true,
    showProgressBar: true,
    showTitlePill: true,
    showThumbnailLabels: true,
    showTimeWithSkips: true,
    showNotice: true,
    trackViewCount: true,
    enableDanmakuSkip: false,
    enableHotkeys: true,
    purifyAds: true,
    purifyHomeAds: true,
    whitelistedUploaders: [],
    stats: {
      skipCount: 0,
      secondsSaved: 0,
      submissions: 0,
    },
  };
}

export function loadConfig() {
  const def = buildDefaultConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      saveConfig(def);
      return def;
    }
    const parsed = JSON.parse(raw);
    const merged = {
      ...def,
      ...parsed,
      categoryModes: { ...def.categoryModes, ...(parsed.categoryModes || {}) },
      stats: { ...def.stats, ...(parsed.stats || {}) },
      whitelistedUploaders: Array.isArray(parsed.whitelistedUploaders) ? parsed.whitelistedUploaders : [],
    };
    if (!merged.userId || merged.userId.length < 30) {
      merged.userId = generateUserId(36);
    }
    if (/bsbsb\.top|bsbsb\.cc/i.test(merged.serverUrl || "")) {
      merged.serverUrl = def.serverUrl;
    }
    return merged;
  } catch (_) {
    return def;
  }
}

export function saveConfig(cfg) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    if (typeof window.__BILI_PC_APPLY_PURIFY__ === "function") {
      window.__BILI_PC_APPLY_PURIFY__();
    }
  } catch (e) {
    console.warn("[BiliPC-SB] Failed to persist config:", e);
  }
}

export async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function normalizeServerUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const ms = Math.floor((sec - s) * 10);
  const base = h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return ms > 0 ? `${base}.${ms}` : base;
}

export function parseTimeInput(str) {
  if (!str) return null;
  const clean = String(str).trim();
  if (/^\d+(\.\d+)?$/.test(clean)) return parseFloat(clean);
  const parts = clean.split(":").map((p) => parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function formatDurationSaved(totalSec) {
  const s = Math.round(totalSec || 0);
  if (s < 60) return `${s} 秒`;
  if (s < 3600) return `${(s / 60).toFixed(1)} 分钟`;
  return `${(s / 3600).toFixed(2)} 小时`;
}

export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function apiFetch(cfg, path, options = {}) {
  const primary = normalizeServerUrl(cfg.serverUrl) || "https://bsb.prts.cc";
  const fallback = normalizeServerUrl(cfg.fallbackServerUrl) || "https://bsb.mugendaimewtype.com";
  const servers = primary === fallback ? [primary] : [primary, fallback];
  let lastErr = null;
  let lastRes = null;

  for (const base of servers) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs || 6500);
    try {
      const res = await fetch(`${base}${path}`, {
        method: options.method || "GET",
        headers: {
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.status < 500) {
        const text = await res.text();
        return { ok: res.ok, status: res.status, text, server: base };
      }
      lastRes = { ok: false, status: res.status, text: await res.text(), server: base };
    } catch (e) {
      clearTimeout(timeoutId);
      lastErr = e;
    }
  }
  if (lastRes) return lastRes;
  throw lastErr || new Error("Network error");
}

export async function probeServerLatency(url) {
  const clean = normalizeServerUrl(url);
  if (!/^https?:\/\/[^/\s]+/i.test(clean)) {
    return { ok: false, ms: 0, msg: "URL 格式无效" };
  }
  const t0 = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${clean}/api/skipSegments/0000`, { signal: controller.signal, cache: "no-store" });
    clearTimeout(timer);
    const ms = Math.round(performance.now() - t0);
    const text = await res.text();
    if (res.status === 200 || res.status === 404) {
      return { ok: true, ms, msg: `可用 (${ms} ms, HTTP ${res.status})` };
    }
    return { ok: false, ms, msg: `HTTP ${res.status}: ${text.slice(0, 60)}` };
  } catch (e) {
    clearTimeout(timer);
    return { ok: false, ms: Math.round(performance.now() - t0), msg: e.name === "AbortError" ? "请求超时" : String(e.message || e) };
  }
}

export async function fetchUserInfo(cfg) {
  const publicUserID = await sha256Hex(cfg.userId);
  const values = encodeURIComponent(JSON.stringify(["userName", "viewCount", "minutesSaved", "vip", "segmentCount"]));
  return apiFetch(cfg, `/api/userInfo?publicUserID=${publicUserID}&values=${values}`, { method: "GET" });
}

export async function setRemoteUsername(cfg, name) {
  return apiFetch(
    cfg,
    `/api/setUsername?userID=${encodeURIComponent(cfg.userId)}&username=${encodeURIComponent(name)}`,
    { method: "POST" }
  );
}
