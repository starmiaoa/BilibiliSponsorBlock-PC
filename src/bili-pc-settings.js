/*
 * Bilibili PC Native Settings Page Integration (Re:BilibiliSponsorBlock & Ad Purify)
 * Mounts seamlessly inside Bilibili's native `#/page/settings` page and right-side `.settings_catalog`
 * with level-3 submenu items, native `.vui_checkbox`, `.vui_button`, `.vui_input`, and automatic Dark/Light theme support.
 */
import {
  STORAGE_KEY,
  OPEN_SETTINGS_SIGNAL_KEY,
  PRESET_SERVERS,
  CATEGORIES,
  SKIP_MODES,
  generateUserId,
  buildDefaultConfig,
  loadConfig,
  saveConfig,
  normalizeServerUrl,
  formatDurationSaved,
  escapeHtml,
  probeServerLatency,
  fetchUserInfo,
  setRemoteUsername,
} from "./bili-pc-sb-shared.js";

(function () {
  "use strict";
  if (window.__BILI_PC_SETTINGS_LOADED__) return;
  window.__BILI_PC_SETTINGS_LOADED__ = true;

  const SECTIONS = [
    { key: "bili_sb_general",    id: "bili-sb-sec-general",    title: "基础与节点" },
    { key: "bili_sb_categories", id: "bili-sb-sec-categories", title: "分类策略" },
    { key: "bili_sb_purify",     id: "bili-sb-sec-purify",     title: "广告净化" },
    { key: "bili_sb_account",    id: "bili-sb-sec-account",    title: "账户与白名单" },
  ];

  let config = loadConfig();
  let submenuExpanded = true;
  let pendingScrollTargetId = null;

  function injectStyles() {
    if (document.getElementById("bili-pc-native-settings-style")) return;
    const style = document.createElement("style");
    style.id = "bili-pc-native-settings-style";
    style.textContent = `
      /* Native Bilibili Settings Select (matches native dropdown_select--button in dark & light themes) */
      .bili-sb-select-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
      }
      .bili-sb-native-select {
        appearance: none;
        -webkit-appearance: none;
        height: 32px;
        min-width: 180px;
        padding: 0 30px 0 12px;
        border-radius: 6px;
        border: 1px solid var(--line_regular);
        background-color: var(--bg1);
        color: var(--text1);
        font-size: 14px;
        font-family: inherit;
        outline: none;
        cursor: pointer;
        transition: border-color 0.2s, background-color 0.2s;
      }
      .bili-sb-native-select:hover {
        border-color: var(--line_bold, var(--line_regular));
        background-color: var(--bg2);
      }
      .bili-sb-native-select:focus {
        border-color: var(--brand_pink);
      }
      .bili-sb-native-select option {
        background-color: var(--bg1_float);
        color: var(--text1);
      }
      .bili-sb-select-wrap::after {
        content: "";
        position: absolute;
        right: 11px;
        top: 50%;
        width: 7px;
        height: 7px;
        border-right: 1.5px solid var(--text2);
        border-bottom: 1.5px solid var(--text2);
        transform: translateY(-65%) rotate(45deg);
        pointer-events: none;
      }
      .bili-sb-native-input {
        height: 32px;
        padding: 0 10px;
        border-radius: 6px;
        border: 1px solid var(--line_regular);
        background-color: var(--bg1);
        color: var(--text1);
        font-size: 14px;
        font-family: inherit;
        outline: none;
        box-sizing: border-box;
        transition: border-color 0.2s;
      }
      .bili-sb-native-input:focus {
        border-color: var(--brand_pink);
      }
      .bili-sb-native-input::placeholder {
        color: var(--text3);
      }

      /* Right-side Settings Catalog Level-2 Group & Level-3 Submenu */
      .bili-sb-catalog-divider {
        height: 1px;
        margin: 6px 12px;
        background: var(--line_light);
      }
      .bili-sb-catalog-group-btn {
        display: flex !important;
        align-items: center;
        justify-content: space-between;
        padding-right: 10px !important;
      }
      .bili-sb-catalog-chevron {
        width: 12px;
        height: 12px;
        flex-shrink: 0;
        color: var(--text3);
        transition: transform 0.2s ease, color 0.2s ease;
      }
      .bili-sb-catalog-group-btn.is-expanded .bili-sb-catalog-chevron {
        transform: rotate(90deg);
      }
      .bili-sb-catalog-sublist {
        position: relative;
        margin-left: 16px;
        padding-left: 6px;
        border-left: 1px solid var(--line_light);
        overflow: hidden;
      }
      .bili-sb-catalog-sublist.is-collapsed {
        display: none;
      }
      .bili-sb-catalog-subitem.settings_catalog--item {
        height: 28px;
        line-height: 28px;
        font-size: 13px;
        padding-left: 14px;
      }
      .bili-sb-catalog-subitem.settings_catalog--item:before {
        left: 2px;
        height: 12px;
      }

      /* Native Settings Section Layout Helpers */
      .bili-sb-setting-block {
        margin-top: 14px;
      }
      .bili-sb-check-row {
        display: flex;
        align-items: center;
        margin-top: 10px;
      }
      .bili-sb-check-hint {
        color: var(--text3);
        font-size: 13px;
        margin-left: 4px;
      }
      .bili-sb-inline-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 10px;
      }
      .bili-sb-cat-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
        gap: 10px 24px;
        margin-top: 12px;
      }
      .bili-sb-cat-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 6px 0;
      }
      .bili-sb-cat-label {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--text1);
        font-size: 14px;
        min-width: 0;
      }
      .bili-sb-cat-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      .bili-sb-stat-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 24px;
        padding: 12px 16px;
        margin-top: 12px;
        border-radius: 6px;
        background: var(--graph_bg_thin);
        border: 1px solid var(--line_light);
      }
      .bili-sb-stat-cell {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .bili-sb-stat-val {
        font-size: 18px;
        font-weight: 600;
        color: var(--text1);
      }
      .bili-sb-stat-lbl {
        font-size: 12px;
        color: var(--text3);
      }
      .bili-sb-tag-list {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }
      .bili-sb-tag {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 26px;
        padding: 0 10px;
        border-radius: 4px;
        background: var(--graph_bg_regular);
        color: var(--text1);
        font-size: 13px;
      }
      .bili-sb-tag-del {
        cursor: pointer;
        color: var(--text3);
        font-size: 12px;
        line-height: 1;
      }
      .bili-sb-tag-del:hover {
        color: var(--brand_pink);
      }
      .bili-sb-status-msg {
        margin-top: 8px;
        font-size: 13px;
        color: var(--text2);
      }
      .bili-sb-status-msg.is-ok { color: var(--success_green, #2ac864); }
      .bili-sb-status-msg.is-err { color: var(--stress_red, #f85a54); }

      /* Native Bilibili-style inline toast notification in Settings */
      #bili-sb-settings-toast {
        position: fixed;
        top: 64px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 99999;
        padding: 8px 18px;
        border-radius: 6px;
        background: var(--bg1_float);
        color: var(--text1);
        border: 1px solid var(--line_regular);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24);
        font-size: 13px;
        pointer-events: none;
        animation: biliSbToastIn 0.16s ease-out;
      }
      @keyframes biliSbToastIn {
        from { opacity: 0; transform: translate(-50%, -6px); }
        to { opacity: 1; transform: translate(-50%, 0); }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  let toastTimer = null;
  function showNativeToast(text) {
    const old = document.getElementById("bili-sb-settings-toast");
    if (old) old.remove();
    const div = document.createElement("div");
    div.id = "bili-sb-settings-toast";
    div.textContent = text;
    document.body.appendChild(div);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => div.remove(), 2400);
  }

  // Helper: creates an exact native Bilibili pink checkbox (.vui_checkbox.vui_checkbox--pink)
  function createNativeCheckbox(labelText, checked, hintText, onChange) {
    const row = document.createElement("div");
    row.className = "bili-sb-check-row";

    const label = document.createElement("label");
    label.className = "vui_checkbox vui_checkbox--pink" + (checked ? " vui_checkbox--checked" : "");
    label.innerHTML = `
      <span class="vui_checkbox--input">
        <input type="checkbox" class="vui_checkbox--input-original" ${checked ? "checked" : ""} />
        <span class="vui_checkbox--input-box"></span>
      </span>
      <span class="vui_checkbox--label">${escapeHtml(labelText)}</span>
    `;
    const input = label.querySelector("input");
    input.addEventListener("change", () => {
      label.classList.toggle("vui_checkbox--checked", input.checked);
      onChange(input.checked);
    });
    row.appendChild(label);

    if (hintText) {
      const hint = document.createElement("span");
      hint.className = "bili-sb-check-hint";
      hint.textContent = hintText;
      row.appendChild(hint);
    }
    return row;
  }

  function createNativeSelect(options, selectedValue, onChange, widthPx = 180) {
    const wrap = document.createElement("span");
    wrap.className = "bili-sb-select-wrap";
    const sel = document.createElement("select");
    sel.className = "bili-sb-native-select";
    sel.style.minWidth = `${widthPx}px`;
    for (const opt of options) {
      const o = document.createElement("option");
      o.value = opt.value;
      o.textContent = opt.label;
      if (opt.value === selectedValue) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener("change", () => onChange(sel.value));
    wrap.appendChild(sel);
    return { wrap, select: sel };
  }

  function buildSections() {
    config = loadConfig();
    const frag = document.createDocumentFragment();

    // ---------- 1. 基础与节点 ----------
    const secGen = document.createElement("div");
    secGen.id = "bili-sb-sec-general";
    secGen.className = "settings_content--item bili-sb-native-section";
    secGen.innerHTML = `<h4 class="b_text mt_0">空降助手 · 基础与节点</h4>`;

    const genChecks = document.createElement("div");
    genChecks.className = "bili-sb-setting-block";
    genChecks.innerHTML = `<p class="b_text text2">空降核心选项：</p>`;
    const boolItems = [
      ["enabled", "启用 Re:BilibiliSponsorBlock 空降助手", "（关闭后暂停全部跳过、静音与进度条标注）"],
      ["showProgressBar", "在播放器进度条上显示彩色分段标记", ""],
      ["showTimeWithSkips", "在视频总时长旁显示扣除跳过片段后的净时长", ""],
      ["showTitlePill", "在播放页视频标题下方显示整片标签", "（如品牌合作、整片恰饭、AIGC）"],
      ["showThumbnailLabels", "在首页视频封面左上角显示整片标签角标", ""],
      ["showNotice", "跳过后在播放器左下角显示撤销与投票提示", ""],
      ["skipOnSeek", "手动拖动进度条进入片段中间时依然自动跳过", ""],
      ["muteSegments", "启用「静音类」片段自动静音（离开后自动恢复）", ""],
      ["enableDanmakuSkip", "启用弹幕空降识别", "（解析弹幕中的“空降 mm:ss / 向右x下”并提示跳过）"],
      ["enableHotkeys", "启用播放器快捷键", "（分号 ; 标记起止，引号 ' 打开提交，Enter 手动跳过）"],
      ["trackViewCount", "向社区服务器回报已跳过片段计数", "（帮助统计社区贡献者节省时长）"],
    ];
    for (const [key, label, hint] of boolItems) {
      genChecks.appendChild(
        createNativeCheckbox(label, Boolean(config[key]), hint, (val) => {
          config[key] = val;
          saveConfig(config);
        })
      );
    }
    secGen.appendChild(genChecks);

    // Numeric parameters
    const numBlock = document.createElement("div");
    numBlock.className = "bili-sb-setting-block";
    numBlock.innerHTML = `<p class="b_text text2">时间参数设置：</p>`;
    const numRow = document.createElement("div");
    numRow.className = "bili-sb-inline-row";
    numRow.innerHTML = `
      <span class="text1">最短跳过片段时长（秒，0 为不限）</span>
      <input type="number" min="0" max="600" id="bili-sb-min-dur" class="bili-sb-native-input" style="width:88px" value="${config.minDuration}" />
      <span class="text1" style="margin-left:16px">跳过提示停留时长（秒）</span>
      <input type="number" min="2" max="30" id="bili-sb-notice-dur" class="bili-sb-native-input" style="width:88px" value="${config.skipNoticeDuration}" />
    `;
    numRow.querySelector("#bili-sb-min-dur").addEventListener("change", (e) => {
      config.minDuration = Math.max(0, Number(e.target.value) || 0);
      saveConfig(config);
    });
    numRow.querySelector("#bili-sb-notice-dur").addEventListener("change", (e) => {
      config.skipNoticeDuration = Math.max(2, Math.min(30, Number(e.target.value) || 5));
      saveConfig(config);
    });
    numBlock.appendChild(numRow);
    secGen.appendChild(numBlock);

    // Server configuration
    const srvBlock = document.createElement("div");
    srvBlock.className = "bili-sb-setting-block";
    srvBlock.innerHTML = `<p class="b_text text2">社区服务器节点（主节点不可用时自动切换至容灾备用节点）：</p>`;

    const presetRow = document.createElement("div");
    presetRow.className = "bili-sb-inline-row";
    const presetLabel = document.createElement("span");
    presetLabel.className = "text2";
    presetLabel.style.minWidth = "96px";
    presetLabel.textContent = "预置社区节点";
    const presetOpts = [
      { value: "", label: "自定义服务器地址" },
      ...PRESET_SERVERS.map((s) => ({ value: s.url, label: `${s.name} (${s.url.replace(/^https?:\/\//, "")})` })),
    ];
    const presetSelObj = createNativeSelect(
      presetOpts,
      PRESET_SERVERS.some((s) => s.url === config.serverUrl) ? config.serverUrl : "",
      (val) => {
        if (!val) return;
        primaryInput.value = val;
        config.serverUrl = val;
        saveConfig(config);
        showNativeToast("已切换主节点，播放页已自动生效");
      },
      300
    );
    presetRow.appendChild(presetLabel);
    presetRow.appendChild(presetSelObj.wrap);
    srvBlock.appendChild(presetRow);

    const primaryRow = document.createElement("div");
    primaryRow.className = "bili-sb-inline-row";
    primaryRow.innerHTML = `
      <span class="text2" style="min-width:96px">主服务器地址</span>
      <input type="text" class="bili-sb-native-input" style="width:300px" value="${escapeHtml(config.serverUrl)}" placeholder="https://bsb.prts.cc" />
      <button type="button" class="vui_button vui_button--default" style="height:32px">测速</button>
    `;
    const primaryInput = primaryRow.querySelector("input");
    const primaryProbeBtn = primaryRow.querySelector("button");
    primaryInput.addEventListener("change", () => {
      config.serverUrl = normalizeServerUrl(primaryInput.value) || "https://bsb.prts.cc";
      saveConfig(config);
    });
    srvBlock.appendChild(primaryRow);

    const fallbackRow = document.createElement("div");
    fallbackRow.className = "bili-sb-inline-row";
    fallbackRow.innerHTML = `
      <span class="text2" style="min-width:96px">容灾备用地址</span>
      <input type="text" class="bili-sb-native-input" style="width:300px" value="${escapeHtml(config.fallbackServerUrl)}" placeholder="https://bsb.mugendaimewtype.com" />
      <button type="button" class="vui_button vui_button--default" style="height:32px">测速</button>
    `;
    const fallbackInput = fallbackRow.querySelector("input");
    const fallbackProbeBtn = fallbackRow.querySelector("button");
    fallbackInput.addEventListener("change", () => {
      config.fallbackServerUrl = normalizeServerUrl(fallbackInput.value) || "https://bsb.mugendaimewtype.com";
      saveConfig(config);
    });
    srvBlock.appendChild(fallbackRow);

    const probeMsg = document.createElement("div");
    probeMsg.className = "bili-sb-status-msg";
    probeMsg.textContent = "默认直连 Re:BSB 社区主节点，支持随时测速或填写自建镜像地址。";
    srvBlock.appendChild(probeMsg);

    primaryProbeBtn.addEventListener("click", async () => {
      probeMsg.className = "bili-sb-status-msg";
      probeMsg.textContent = "正在测试主节点连通性...";
      const r = await probeServerLatency(primaryInput.value);
      probeMsg.className = "bili-sb-status-msg " + (r.ok ? "is-ok" : "is-err");
      probeMsg.textContent = `主节点 [${primaryInput.value}]：${r.msg}`;
    });
    fallbackProbeBtn.addEventListener("click", async () => {
      probeMsg.className = "bili-sb-status-msg";
      probeMsg.textContent = "正在测试备用节点连通性...";
      const r = await probeServerLatency(fallbackInput.value);
      probeMsg.className = "bili-sb-status-msg " + (r.ok ? "is-ok" : "is-err");
      probeMsg.textContent = `备用节点 [${fallbackInput.value}]：${r.msg}`;
    });

    secGen.appendChild(srvBlock);
    frag.appendChild(secGen);

    // ---------- 2. 分类策略 ----------
    const secCat = document.createElement("div");
    secCat.id = "bili-sb-sec-categories";
    secCat.className = "settings_content--item bili-sb-native-section";
    secCat.innerHTML = `
      <h4 class="b_text mt_0">空降助手 · 分类策略</h4>
      <p class="b_text text2 mt_sm">按片段类型独立配置跳过方式（修改后对已打开的播放窗口即时生效）：</p>
    `;
    const grid = document.createElement("div");
    grid.className = "bili-sb-cat-grid";
    for (const [key, meta] of Object.entries(CATEGORIES)) {
      const row = document.createElement("div");
      row.className = "bili-sb-cat-row";
      const lbl = document.createElement("div");
      lbl.className = "bili-sb-cat-label";
      lbl.innerHTML = `<span class="bili-sb-cat-dot" style="background:${meta.color}"></span><span>${escapeHtml(meta.name)}</span>`;
      const selObj = createNativeSelect(
        SKIP_MODES,
        config.categoryModes[key] || meta.defaultMode,
        (val) => {
          config.categoryModes[key] = val;
          saveConfig(config);
        },
        148
      );
      row.appendChild(lbl);
      row.appendChild(selObj.wrap);
      grid.appendChild(row);
    }
    secCat.appendChild(grid);
    frag.appendChild(secCat);

    // ---------- 3. 广告净化 ----------
    const secPurify = document.createElement("div");
    secPurify.id = "bili-sb-sec-purify";
    secPurify.className = "settings_content--item bili-sb-native-section";
    secPurify.innerHTML = `<h4 class="b_text mt_0">空降助手 · 广告净化</h4>`;

    const purifyBlock = document.createElement("div");
    purifyBlock.className = "bili-sb-setting-block";
    purifyBlock.innerHTML = `<p class="b_text text2">商业推广与推流卡片拦截：</p>`;
    purifyBlock.appendChild(
      createNativeCheckbox(
        "去除播放页右侧置顶推流广告",
        config.purifyAds !== false,
        "（移除小火箭推流视频、传奇等商业推广与图片广告位）",
        (val) => {
          config.purifyAds = val;
          saveConfig(config);
        }
      )
    );
    purifyBlock.appendChild(
      createNativeCheckbox(
        "同步去除首页推荐流里的同款推流 / 推广卡片",
        config.purifyHomeAds !== false,
        "（刷新推荐流后彻底屏蔽广告卡片）",
        (val) => {
          config.purifyHomeAds = val;
          saveConfig(config);
        }
      )
    );
    const updateNote = document.createElement("p");
    updateNote.className = "text3 mt_md";
    updateNote.style.fontSize = "13px";
    updateNote.textContent = "客户端防自动更新已通过只读权限锁定生效（防止静默热更新覆盖补丁）；如需恢复官方原版，请运行补丁目录中的 restore.ps1。";
    purifyBlock.appendChild(updateNote);
    secPurify.appendChild(purifyBlock);
    frag.appendChild(secPurify);

    // ---------- 4. 账户与白名单 ----------
    const secAcc = document.createElement("div");
    secAcc.id = "bili-sb-sec-account";
    secAcc.className = "settings_content--item bili-sb-native-section";
    secAcc.innerHTML = `<h4 class="b_text mt_0">空降助手 · 账户与白名单</h4>`;

    const statStrip = document.createElement("div");
    statStrip.className = "bili-sb-stat-strip";
    statStrip.innerHTML = `
      <div class="bili-sb-stat-cell"><span class="bili-sb-stat-val" id="bili-sb-st-cnt">${config.stats.skipCount || 0} 次</span><span class="bili-sb-stat-lbl">本机累计跳过</span></div>
      <div class="bili-sb-stat-cell"><span class="bili-sb-stat-val" id="bili-sb-st-sec">${formatDurationSaved(config.stats.secondsSaved)}</span><span class="bili-sb-stat-lbl">累计节省时间</span></div>
      <div class="bili-sb-stat-cell"><span class="bili-sb-stat-val" id="bili-sb-st-sub">${config.stats.submissions || 0} 条</span><span class="bili-sb-stat-lbl">本机提交片段</span></div>
    `;
    secAcc.appendChild(statStrip);

    // Identity block
    const idBlock = document.createElement("div");
    idBlock.className = "bili-sb-setting-block";
    idBlock.innerHTML = `<p class="b_text text2">社区提交者身份（可填入浏览器扩展的 Private UserID 同步社区信誉）：</p>`;

    const uidRow = document.createElement("div");
    uidRow.className = "bili-sb-inline-row";
    uidRow.innerHTML = `
      <span class="text2" style="min-width:96px">Private UserID</span>
      <input type="text" class="bili-sb-native-input" style="width:300px" value="${escapeHtml(config.userId)}" />
      <button type="button" class="vui_button vui_button--default" style="height:32px">随机生成</button>
    `;
    const uidIn = uidRow.querySelector("input");
    uidIn.addEventListener("change", () => {
      if (uidIn.value.trim().length >= 30) {
        config.userId = uidIn.value.trim();
        saveConfig(config);
        showNativeToast("Private UserID 已保存");
      }
    });
    uidRow.querySelector("button").addEventListener("click", () => {
      config.userId = generateUserId(36);
      uidIn.value = config.userId;
      saveConfig(config);
      showNativeToast("已重新生成 Private UserID");
    });
    idBlock.appendChild(uidRow);

    const nameRow = document.createElement("div");
    nameRow.className = "bili-sb-inline-row";
    nameRow.innerHTML = `
      <span class="text2" style="min-width:96px">社区显示昵称</span>
      <input type="text" class="bili-sb-native-input" style="width:200px" value="${escapeHtml(config.username)}" placeholder="输入自定义昵称" />
      <button type="button" class="vui_button vui_button--pink" style="height:32px">保存到服务器</button>
      <button type="button" class="vui_button vui_button--default" style="height:32px" data-op="remote">查询云端统计</button>
    `;
    const nameIn = nameRow.querySelector("input");
    const saveNameBtn = nameRow.querySelector(".vui_button--pink");
    const remoteBtn = nameRow.querySelector("[data-op='remote']");
    const remoteMsg = document.createElement("div");
    remoteMsg.className = "bili-sb-status-msg";

    saveNameBtn.addEventListener("click", async () => {
      const name = nameIn.value.trim();
      if (!name) return;
      const r = await setRemoteUsername(config, name);
      if (r.ok) {
        config.username = name;
        saveConfig(config);
        showNativeToast("社区昵称已同步至服务器");
      } else {
        showNativeToast(`设置昵称失败 (HTTP ${r.status})`);
      }
    });
    remoteBtn.addEventListener("click", async () => {
      remoteMsg.className = "bili-sb-status-msg";
      remoteMsg.textContent = "正在查询云端贡献数据...";
      try {
        const r = await fetchUserInfo(config);
        if (r.ok) {
          const info = JSON.parse(r.text);
          remoteMsg.className = "bili-sb-status-msg is-ok";
          remoteMsg.textContent = `昵称：${info.userName || "-"} ｜ 提交数：${info.segmentCount || 0} ｜ 帮他人跳过：${info.viewCount || 0} 次 ｜ 帮他人省时：${Number(info.minutesSaved || 0).toFixed(1)} 分钟`;
        } else {
          remoteMsg.className = "bili-sb-status-msg is-err";
          remoteMsg.textContent = `查询失败 (HTTP ${r.status})`;
        }
      } catch (e) {
        remoteMsg.className = "bili-sb-status-msg is-err";
        remoteMsg.textContent = `查询失败：${e.message}`;
      }
    });
    idBlock.appendChild(nameRow);
    idBlock.appendChild(remoteMsg);
    secAcc.appendChild(idBlock);

    // Uploader whitelist
    const wlBlock = document.createElement("div");
    wlBlock.className = "bili-sb-setting-block";
    wlBlock.innerHTML = `<p class="b_text text2">UP 主白名单（白名单内的 UP 主视频将不执行自动跳过）：</p>`;
    const wlRow = document.createElement("div");
    wlRow.className = "bili-sb-inline-row";
    wlRow.innerHTML = `
      <input type="text" class="bili-sb-native-input" style="width:260px" placeholder="输入 UP 主昵称添加至白名单" />
      <button type="button" class="vui_button vui_button--pink" style="height:32px" data-op="add">添加</button>
      <button type="button" class="vui_button vui_button--default" style="height:32px" data-op="clear">清空</button>
    `;
    const wlTags = document.createElement("div");
    wlTags.className = "bili-sb-tag-list";

    function renderWhitelistTags() {
      wlTags.innerHTML = "";
      if (!config.whitelistedUploaders.length) {
        const empty = document.createElement("span");
        empty.className = "text3";
        empty.style.fontSize = "13px";
        empty.textContent = "暂无白名单 UP 主（也可以在播放页点击空降面板一键添加）";
        wlTags.appendChild(empty);
        return;
      }
      config.whitelistedUploaders.forEach((u, idx) => {
        const tag = document.createElement("span");
        tag.className = "bili-sb-tag";
        tag.innerHTML = `<span>${escapeHtml(u)}</span><span class="bili-sb-tag-del" title="移除">✕</span>`;
        tag.querySelector(".bili-sb-tag-del").addEventListener("click", () => {
          config.whitelistedUploaders.splice(idx, 1);
          saveConfig(config);
          renderWhitelistTags();
        });
        wlTags.appendChild(tag);
      });
    }
    const wlInput = wlRow.querySelector("input");
    wlRow.querySelector("[data-op='add']").addEventListener("click", () => {
      const name = wlInput.value.trim();
      if (!name) return;
      if (!config.whitelistedUploaders.some((u) => u.toLowerCase() === name.toLowerCase())) {
        config.whitelistedUploaders.push(name);
        saveConfig(config);
      }
      wlInput.value = "";
      renderWhitelistTags();
    });
    wlRow.querySelector("[data-op='clear']").addEventListener("click", () => {
      config.whitelistedUploaders = [];
      saveConfig(config);
      renderWhitelistTags();
    });
    renderWhitelistTags();
    wlBlock.appendChild(wlRow);
    wlBlock.appendChild(wlTags);
    secAcc.appendChild(wlBlock);

    // Config backup / restore
    const ioBlock = document.createElement("div");
    ioBlock.className = "bili-sb-setting-block";
    ioBlock.innerHTML = `<p class="b_text text2">配置备份与重置：</p>`;
    const ioRow = document.createElement("div");
    ioRow.className = "bili-sb-inline-row";
    ioRow.innerHTML = `
      <button type="button" class="vui_button vui_button--default" style="height:32px" data-op="export">复制配置 JSON</button>
      <button type="button" class="vui_button vui_button--default" style="height:32px" data-op="import">导入配置 JSON</button>
      <button type="button" class="vui_button vui_button--default" style="height:32px" data-op="reset">恢复默认设置</button>
    `;
    ioRow.querySelector("[data-op='export']").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(config, null, 2));
        showNativeToast("配置 JSON 已复制到剪贴板");
      } catch (_) {
        window.prompt("请复制以下配置 JSON：", JSON.stringify(config));
      }
    });
    ioRow.querySelector("[data-op='import']").addEventListener("click", () => {
      const raw = window.prompt("请粘贴之前导出的配置 JSON：");
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") throw new Error("格式不正确");
        saveConfig({ ...buildDefaultConfig(), ...parsed });
        remountSettingsSections();
        showNativeToast("配置已导入并生效");
      } catch (e) {
        showNativeToast(`导入失败：${e.message}`);
      }
    });
    ioRow.querySelector("[data-op='reset']").addEventListener("click", () => {
      const uid = config.userId;
      const stats = config.stats;
      const def = buildDefaultConfig();
      def.userId = uid;
      def.stats = stats;
      saveConfig(def);
      remountSettingsSections();
      showNativeToast("已恢复默认设置（保留 UserID 与统计）");
    });
    ioBlock.appendChild(ioRow);
    secAcc.appendChild(ioBlock);

    frag.appendChild(secAcc);
    return frag;
  }

  function scrollToSection(sectionId) {
    const scroller = document.querySelector(".app_settings .settings_content");
    const target = document.getElementById(sectionId);
    if (!scroller || !target) return;
    const top = Math.max(0, target.offsetTop - 16);
    scroller.scrollTo({ top, behavior: "smooth" });
  }

  function buildCatalogMenu(catalog) {
    const frag = document.createDocumentFragment();

    const divider = document.createElement("div");
    divider.className = "bili-sb-catalog-divider bili-sb-catalog-node";
    frag.appendChild(divider);

    const groupBtn = document.createElement("button");
    groupBtn.type = "button";
    groupBtn.className = "settings_catalog--item text_ellipsis bili-sb-catalog-group-btn bili-sb-catalog-node" + (submenuExpanded ? " is-expanded" : "");
    groupBtn.innerHTML = `
      <span>空降助手</span>
      <svg class="bili-sb-catalog-chevron" viewBox="0 0 12 12" fill="none">
        <path d="M4.2 2.4L7.8 6L4.2 9.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `;

    const subList = document.createElement("div");
    subList.className = "bili-sb-catalog-sublist bili-sb-catalog-node" + (submenuExpanded ? "" : " is-collapsed");

    groupBtn.addEventListener("click", () => {
      submenuExpanded = !submenuExpanded;
      groupBtn.classList.toggle("is-expanded", submenuExpanded);
      subList.classList.toggle("is-collapsed", !submenuExpanded);
      if (submenuExpanded) {
        scrollToSection("bili-sb-sec-general");
        setActiveCustomKey("bili_sb_general", catalog);
      }
    });

    for (const sec of SECTIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "settings_catalog--item text_ellipsis bili-sb-catalog-subitem";
      btn.dataset.sbKey = sec.key;
      btn.innerHTML = `<span>${escapeHtml(sec.title)}</span>`;
      btn.addEventListener("click", () => {
        scrollToSection(sec.id);
        setActiveCustomKey(sec.key, catalog);
      });
      subList.appendChild(btn);
    }

    frag.appendChild(groupBtn);
    frag.appendChild(subList);
    return frag;
  }

  function setActiveCustomKey(activeKey, catalog) {
    if (!catalog) return;
    const nativeBtns = catalog.querySelectorAll(".settings_catalog--item:not(.bili-sb-catalog-group-btn):not(.bili-sb-catalog-subitem)");
    const groupBtn = catalog.querySelector(".bili-sb-catalog-group-btn");
    const subBtns = catalog.querySelectorAll(".bili-sb-catalog-subitem");

    if (activeKey) {
      nativeBtns.forEach((b) => b.classList.remove("active"));
      if (groupBtn) groupBtn.classList.add("active");
      subBtns.forEach((b) => b.classList.toggle("active", b.dataset.sbKey === activeKey));
    } else {
      if (groupBtn) groupBtn.classList.remove("active");
      subBtns.forEach((b) => b.classList.remove("active"));
    }
  }

  function bindScrollSpy(scroller, catalog) {
    if (!scroller || scroller.__biliSbScrollBound) return;
    scroller.__biliSbScrollBound = true;

    const updateActive = () => {
      const firstEl = document.getElementById(SECTIONS[0].id);
      if (!firstEl) return;
      const scrollTop = scroller.scrollTop;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      const threshold = scrollTop + 110;

      if (threshold < firstEl.offsetTop && maxScroll - scrollTop > 4) {
        setActiveCustomKey(null, catalog);
        return;
      }
      if (maxScroll > 0 && maxScroll - scrollTop <= 4) {
        setActiveCustomKey(SECTIONS[SECTIONS.length - 1].key, catalog);
        return;
      }
      let matched = SECTIONS[0].key;
      for (const sec of SECTIONS) {
        const el = document.getElementById(sec.id);
        if (el && el.offsetTop <= threshold) matched = sec.key;
      }
      setActiveCustomKey(matched, catalog);
    };

    scroller.addEventListener("scroll", () => {
      // Run after Vue's own scroll handler in the next animation frame so our active state wins cleanly when inside our sections
      requestAnimationFrame(updateActive);
    }, { passive: true });

    if (catalog && !catalog.__biliSbClickBound) {
      catalog.__biliSbClickBound = true;
      catalog.addEventListener("click", (e) => {
        const btn = e.target && e.target.closest && e.target.closest(".settings_catalog--item");
        if (btn && !btn.classList.contains("bili-sb-catalog-group-btn") && !btn.classList.contains("bili-sb-catalog-subitem")) {
          setActiveCustomKey(null, catalog);
        }
      });
    }
  }

  function remountSettingsSections() {
    const padding = document.querySelector(".app_settings .settings_content--padding");
    if (!padding) return;
    padding.querySelectorAll(".bili-sb-native-section").forEach((el) => el.remove());
    padding.appendChild(buildSections());
  }

  function tryMountSettings() {
    const appSettings = document.querySelector(".app_settings");
    if (!appSettings) return;
    const padding = appSettings.querySelector(".settings_content--padding");
    const catalog = appSettings.querySelector(".settings_catalog");
    const scroller = appSettings.querySelector(".settings_content");
    if (!padding || !catalog) return;

    if (!padding.querySelector("#bili-sb-sec-general")) {
      padding.appendChild(buildSections());
    }
    if (!catalog.querySelector(".bili-sb-catalog-group-btn")) {
      catalog.appendChild(buildCatalogMenu(catalog));
    }
    bindScrollSpy(scroller, catalog);

    if (pendingScrollTargetId) {
      const targetId = pendingScrollTargetId;
      pendingScrollTargetId = null;
      setTimeout(() => {
        scrollToSection(targetId);
        setActiveCustomKey("bili_sb_general", catalog);
      }, 180);
    }
  }

  function navigateToSbSettings() {
    pendingScrollTargetId = "bili-sb-sec-general";
    if (!location.hash.includes("/page/settings")) {
      const link = document.querySelector('a[href="#/page/settings"], a[href*="/page/settings"]');
      if (link) {
        link.click();
      } else {
        location.hash = "#/page/settings";
      }
    }
    setTimeout(tryMountSettings, 160);
    setTimeout(tryMountSettings, 480);
  }

  function start() {
    injectStyles();

    let mountRaf = null;
    const scheduleMount = () => {
      if (!location.hash.includes("/page/settings")) return;
      if (mountRaf !== null) return;
      mountRaf = requestAnimationFrame(() => {
        mountRaf = null;
        if (document.querySelector(".app_settings .settings_content--padding")) {
          tryMountSettings();
        }
      });
    };

    const mo = new MutationObserver(scheduleMount);
    mo.observe(document.body || document.documentElement, { childList: true, subtree: true });

    window.addEventListener("hashchange", () => setTimeout(tryMountSettings, 120));
    window.addEventListener("storage", (e) => {
      if (e.key === STORAGE_KEY) {
        config = loadConfig();
        const active = document.activeElement;
        const isEditingOurs = Boolean(active && active.closest && active.closest(".bili-sb-native-section") && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName));
        if (document.querySelector(".app_settings .settings_content--padding") && !isEditingOurs) {
          remountSettingsSections();
        } else {
          const stCnt = document.getElementById("bili-sb-st-cnt");
          const stSec = document.getElementById("bili-sb-st-sec");
          const stSub = document.getElementById("bili-sb-st-sub");
          if (stCnt) stCnt.textContent = `${config.stats.skipCount || 0} 次`;
          if (stSec) stSec.textContent = formatDurationSaved(config.stats.secondsSaved);
          if (stSub) stSub.textContent = `${config.stats.submissions || 0} 条`;
        }
      } else if (e.key === OPEN_SETTINGS_SIGNAL_KEY && e.newValue) {
        navigateToSbSettings();
      }
    });

    tryMountSettings();
    window.__BILI_PC_SETTINGS__ = { mount: tryMountSettings, open: navigateToSbSettings };
    console.info("[BiliPC-Settings] Native Bilibili Settings integration ready.");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
