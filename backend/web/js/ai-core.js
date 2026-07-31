// ai-core.js — split from ai.js
async function loadAIConfig() {
  try {
    const response = await apiGet("/api/ai/config");
    aiConfig = response.values;
    // 成功加载配置后，清除错误状态（用户可能已修好）
    clearAIStatus();
    return aiConfig;
  } catch (e) {
    console.error("加载AI配置失败:", e);
    return null;
  }
}

// ===== AI 状态管理（全局横幅 + localStorage） =====
var AI_STATUS_KEY = "cc_ai_status";

function getAIStatus() {
  try {
    return JSON.parse(localStorage.getItem(AI_STATUS_KEY) || "null");
  } catch (e) { return null; }
}

function setAIStatus(errorCode, message) {
  var status = { code: errorCode, message: message, time: Date.now() };
  try { localStorage.setItem(AI_STATUS_KEY, JSON.stringify(status)); } catch (e) {}
  showAIStatusBanner(status);
}

function clearAIStatus() {
  try { localStorage.removeItem(AI_STATUS_KEY); } catch (e) {}
  hideAIStatusBanner();
}

function showAIStatusBanner(status) {
  var banner = document.getElementById("ai-status-banner");
  if (!banner) return;
  var cls = status.code === "no_quota" ? "no_quota" : "missing";
  var icon = status.code === "no_quota" ? "&#9888;" : "&#9432;";
  banner.className = "ai-status-banner " + cls;
  banner.innerHTML = '<span class="banner-icon">' + icon + '</span>'
    + '<span class="banner-text">' + esc(status.message) + '</span>'
    + '<button class="banner-close" onclick="dismissAIStatusBanner()" title="关闭">&#10005;</button>';
}

function hideAIStatusBanner() {
  var banner = document.getElementById("ai-status-banner");
  if (banner) banner.className = "ai-status-banner hidden";
}

function dismissAIStatusBanner() {
  hideAIStatusBanner();
  // 24 小时内不再显示
  try { localStorage.setItem("cc_ai_status_dismissed", String(Date.now())); } catch (e) {}
}

function initAIStatusBanner() {
  var status = getAIStatus();
  if (!status) return;
  // 检查是否在 24 小时内被关闭
  var dismissed = 0;
  try { dismissed = parseInt(localStorage.getItem("cc_ai_status_dismissed") || "0"); } catch (e) {}
  if (Date.now() - dismissed < 86400000) return;
  showAIStatusBanner(status);
}

function handleAIError(errorText, errorCode) {
  // 分类处理：对话场景直接显示消息，非对话场景显示横幅
  errorCode = errorCode || "unknown";
  if (errorCode === "missing_api_key" || errorCode === "invalid_api_key" || errorCode === "no_quota") {
    setAIStatus(errorCode, errorText);
  }
  return errorText;  // 返回给调用方用于显示
}

async function showSettingsPage() {
  hideAllPages();
  const pageContent = document.getElementById("page-content");
  pageContent.style.display = "flex";

  let container = document.getElementById("page-settings");
  if (container) {
      container.style.display = "";
      return;
  }
  
  // 页面不存在，创建骨架并异步加载
  container = document.createElement("div");
  container.id = "page-settings";
  container.setAttribute("data-page", "settings");
  pageContent.appendChild(container);
  
  // 先渲染页面骨架，让用户立即看到结构，再异步加载配置
  container.innerHTML = `
    <div class="settings-page">
      <div class="settings-inner">
        <h2>${t("settings")}</h2>
        <div class="settings-section">
          <div class="settings-section-header">
            <h3>${t("ai_service")}</h3>
            <button class="settings-reset-btn" onclick="resetAIServiceDefaults()" title="${t("reset_defaults")}"><i class="icon icon-refresh"></i></button>
          </div>
          <div class="settings-subsection-title">服务商列表</div>
          <div id="model-list" class="model-list"><div class="loading-spinner loading-sm"></div></div>
          <button class="settings-add-btn" onclick="showAddProviderDialog()">+ 添加服务商</button>
          <div class="settings-subsection-title" style="margin-top:16px">模型选择</div>
          <div class="settings-row">
            <label>记忆扫描</label>
            <select id="ai-memory-scan-model" onchange="autoSaveAISettings()"><option value="" disabled selected>加载中…</option></select>
          </div>
          <div class="settings-row">
            <label>对话辅助</label>
            <select id="ai-assist-model" onchange="autoSaveAISettings()"><option value="" disabled selected>加载中…</option></select>
          </div>
          <div class="settings-row">
            <label>记忆整理</label>
            <select id="ai-memory-model" onchange="autoSaveAISettings()"><option value="" disabled selected>加载中…</option></select>
          </div>
          <div class="settings-row">
            <label>CC 对话</label>
            <select id="ai-cc-model" onchange="autoSaveAISettings()"><option value="" disabled selected>加载中…</option></select>
          </div>
        </div>
        <div class="settings-section">
          <div class="settings-section-header">
            <h3>${t("general")}</h3>
            <button class="settings-reset-btn" onclick="resetGeneralDefaults()" title="${t("reset_defaults")}"><i class="icon icon-refresh"></i></button>
          </div>
          <div class="settings-row">
            <label>主题色</label>
            <div class="theme-color-picker">
              <input type="color" id="set-theme-color" value="#FF9500" onchange="onThemeColorChange()" oninput="onThemeColorChange()">
              <input type="text" class="theme-color-hex" id="theme-color-hex" value="#FF9500" maxlength="7" onchange="onThemeHexInput()">
            </div>
          </div>
          <div class="settings-row">
            <label>${t("language")}</label>
            <select id="set-lang" onchange="setLang(this.value)">
              <option value="zh" ${_lang === "zh" ? "selected" : ""}>中文</option>
              <option value="en" ${_lang === "en" ? "selected" : ""}>English</option>
            </select>
          </div>
          <div class="settings-row">
            <label>${t("notify_popup")}</label>
            <input type="checkbox" id="set-notif-popup" ${notifySettings.popup ? "checked" : ""} onchange="onNotifySettingChange()">
          </div>
          <div class="settings-row">
            <label>${t("notify_sound")}</label>
            <input type="checkbox" id="set-notif-sound" ${notifySettings.sound ? "checked" : ""} onchange="onNotifySettingChange()">
          </div>
        </div>
        <div class="settings-section">
          <div class="settings-section-header">
            <h3>${t("memory_settings")}</h3>
            <button class="settings-reset-btn" onclick="resetMemoryDefaults()" title="${t("reset_defaults")}"><i class="icon icon-refresh"></i></button>
          </div>
          <div class="settings-subsection-title">沟通辅助（好友）</div>
          <div class="settings-row">
            <label>上下文缓存上限</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-priv-cache-max" min="5" max="500" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-500)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>辅助上下文条数</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-priv-upload-count" min="5" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-200)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>记忆整理阈值</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-priv-trigger-threshold" min="5" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-200)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>记忆整理上下文</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-priv-summary-count" min="5" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-200)</span>
            </div>
          </div>

          <div class="settings-subsection-title">沟通辅助（群聊）</div>
          <div class="settings-row">
            <label>上下文缓存上限</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-group-cache-max" min="5" max="1000" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-1000)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>辅助上下文条数</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-group-upload-count" min="5" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-200)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>记忆整理阈值</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-group-trigger-threshold" min="5" max="500" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-500)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>记忆整理上下文</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-group-summary-count" min="5" max="500" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-500)</span>
            </div>
          </div>
          
          <div class="settings-subsection-title">记忆读取</div>
          <div class="settings-row">
            <label>联系人最近上下文</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-read-contact-recent-count" min="0" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(0-200)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>CC 最近上下文</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-read-cc-recent-count" min="0" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(0-200)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>语言样本上限</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-speech-samples-limit" min="5" max="100" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-100)</span>
            </div>
          </div>
          
          <div class="settings-subsection-title">CC 对话</div>
          <div class="settings-row">
            <label>上下文缓存上限</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-cc-cache-max" min="5" max="500" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-500)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>对话上下文条数</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-cc-upload-count" min="5" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-200)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>记忆整理阈值</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-cc-trigger-threshold" min="3" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(3-200)</span>
            </div>
          </div>
          <div class="settings-row">
            <label>记忆整理上下文</label>
            <div class="settings-input-group">
              <input type="number" class="settings-num-input" id="mem-cc-summary-count" min="5" max="200" onblur="clampMemoryInput(this)">
              <span class="settings-range-hint">(5-200)</span>
            </div>
          </div>
        </div>
      </div>
    </div>`;
    
  await loadAIConfig();
  if (aiConfig) {
    renderProviderList();
    populateModelSelectors();
    populateMemorySettings();
    // ... (populate settings values)
  }
  const tc = document.getElementById("set-theme-color");
  const th = document.getElementById("theme-color-hex");
  if (tc) {
    const cur = getThemeColor();
    tc.value = cur;
    if (th) th.value = cur;
  }
}

// ===== 服务商列表渲染 =====

function renderProviderList() {
  const container = document.getElementById("model-list");
  if (!container || !aiConfig) return;
  const providers = aiConfig.providers || [];
  if (providers.length === 0) {
    container.innerHTML = '<div class="model-empty">暂无服务商，请点击下方按钮添加</div>';
    return;
  }
  let html = "";
  providers.forEach(p => {
    const hasKey = p.api_key_set;
    const keyHint = p.api_key_hint || "";
    const modelLabels = (p.models || []).map(m => m.label).join(" / ");
    html += `<div class="model-item" id="provider-item-${p.id}">
      <div class="model-item-info">
        <span class="model-item-label">${escHtml(p.label)}</span>
        <span class="model-item-provider">${modelLabels}</span>
        ${hasKey ? `<span class="model-item-key">${escHtml(keyHint)}</span>` : '<span class="model-item-key model-no-key">未配置密钥</span>'}
      </div>
      <div class="model-item-actions">
        <button class="model-item-btn model-item-edit" onclick="showEditProviderDialog('${p.id}')" title="编辑">
          <i class="icon icon-edit"></i>
        </button>
        ${p.id !== "default" ? `<button class="model-item-btn model-item-delete" onclick="deleteProvider('${p.id}')" title="删除">
          <i class="icon icon-trash"></i>
        </button>` : ""}
      </div>
    </div>`;
  });
  container.innerHTML = html;
}

function populateModelSelectors() {
  const selectorMap = {
    memory_scan_model: document.getElementById("ai-memory-scan-model"),
    assist_model: document.getElementById("ai-assist-model"),
    memory_model: document.getElementById("ai-memory-model"),
    cc_model: document.getElementById("ai-cc-model"),
  };
  const selectors = Object.values(selectorMap);
  if (selectors.some(sel => !sel) || !aiConfig) return;
  const providers = aiConfig.providers || [];
  if (providers.length === 0) {
    selectors.forEach(sel => { sel.innerHTML = '<option value="" disabled selected>请先添加服务商</option>'; });
    return;
  }
  let opts = "";
  providers.forEach(p => {
    const models = p.models || [];
    models.forEach(m => {
      const val = p.id + ":" + m.id;
      const label = p.label + " — " + m.label;
      opts += `<option value="${val}">${escHtml(label)}</option>`;
    });
  });
  for (const [key, sel] of Object.entries(selectorMap)) {
    sel.innerHTML = opts;
    sel.value = aiConfig[key] || "";
  }
}

// ===== 添加服务商弹窗 =====

function showAddProviderDialog() {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "model-dialog-overlay";
  overlay.onclick = function(e) { if (e.target === overlay) closeModelDialog(); };
  overlay.innerHTML = `<div class="modal-dialog model-dialog">
    <div class="modal-header">
      <h3>添加服务商</h3>
      <button class="modal-close" onclick="closeModelDialog()">&times;</button>
    </div>
    <div class="modal-body">
      <div class="settings-row">
        <label>服务商</label>
        <select id="mdl-provider" onchange="onProviderTypeChange()">
          <option value="deepseek">DeepSeek</option>
          <option value="openai">OpenAI</option>
          <option value="custom">自定义</option>
        </select>
      </div>
      <div class="settings-row" id="mdl-base-url-row" style="display:none">
        <label>API URL</label>
        <input type="text" id="mdl-base-url" placeholder="https://api.example.com/v1">
      </div>
      <div class="settings-row">
        <label>API Key</label>
        <div class="key-input-group">
          <input type="password" id="mdl-api-key" placeholder="输入 API Key" autocomplete="off">
          <span class="key-eye-icon" onclick="toggleMdlKeyVisibility()">
            <i class="icon icon-eye-off"></i>
          </span>
        </div>
        <span id="mdl-key-hint" class="settings-hint"></span>
      </div>
    </div>
    <div class="modal-footer">
      <button class="settings-btn secondary" onclick="closeModelDialog()">取消</button>
      <button class="settings-btn primary" onclick="saveProviderDialog()">添加</button>
    </div>
  </div>`;
  document.body.appendChild(overlay);
}

function closeModelDialog() {
  const overlay = document.getElementById("model-dialog-overlay");
  if (overlay) overlay.remove();
}

function onProviderTypeChange() {
  const prov = document.getElementById("mdl-provider").value;
  document.getElementById("mdl-base-url-row").style.display = prov === "custom" ? "" : "none";
}

function toggleMdlKeyVisibility() {
  const input = document.getElementById("mdl-api-key");
  if (!input) return;
  input.type = input.type === "password" ? "text" : "password";
}

async function saveProviderDialog() {
  const provider = document.getElementById("mdl-provider").value;
  const apiKey = document.getElementById("mdl-api-key").value.trim();
  const hint = document.getElementById("mdl-key-hint");
  const saveBtn = document.querySelector("#model-dialog-overlay .settings-btn.primary");

  if (!apiKey) { hint.textContent = "请输入 API Key"; hint.style.color = "#f44336"; return; }

  const body = { provider, api_key: apiKey };
  if (provider === "custom") {
    body.base_url = document.getElementById("mdl-base-url").value.trim();
  }

  // 先测试 API Key 是否有效
  hint.textContent = "正在验证 API Key…";
  hint.style.color = "";
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = "验证中…"; }

  try {
    const testResp = await fetch("/api/ai/test-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const testResult = await testResp.json();

    if (!testResult.ok) {
      hint.textContent = testResult.error || "请求失败，请稍后重试";
      hint.style.color = "#f44336";
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "添加"; }
      return;
    }

    // 验证通过，保存服务商
    hint.textContent = "验证通过，正在保存…";
    hint.style.color = "#4caf50";
    const resp = await fetch("/api/ai/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(err.detail || "保存失败");
    }
    closeModelDialog();
    await loadAIConfig();
    renderProviderList();
    populateModelSelectors();
    showToast("服务商已添加", 1500);
    loadBalance();
  } catch (e) {
    hint.textContent = e.message;
    hint.style.color = "#f44336";
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "添加"; }
  }
}

// ===== 编辑服务商弹窗 =====

function showEditProviderDialog(providerId) {
  const providers = aiConfig?.providers || [];
  const p = providers.find(x => x.id === providerId);
  if (!p) return;
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "model-dialog-overlay";
  overlay.onclick = function(e) { if (e.target === overlay) closeModelDialog(); };
  overlay.innerHTML = `<div class="modal-dialog model-dialog">
    <div class="modal-header">
      <h3>编辑服务商</h3>
      <button class="modal-close" onclick="closeModelDialog()">&times;</button>
    </div>
    <div class="modal-body">
      <div class="settings-row">
        <label>服务商</label>
        <span style="line-height:36px;color:var(--text-secondary)">${escHtml(p.label)} (${escHtml(p.provider)})</span>
      </div>
      <div class="settings-row">
        <label>API Key</label>
        <div class="key-input-group">
          <input type="password" id="mdl-api-key" placeholder="输入新 API Key（留空不修改）" autocomplete="off">
          <span class="key-eye-icon" onclick="toggleMdlKeyVisibility()">
            <i class="icon icon-eye-off"></i>
          </span>
        </div>
        <span id="mdl-key-hint" class="settings-hint">${p.api_key_set ? '(已配置密钥 ' + escHtml(p.api_key_hint || "") + ')' : ''}</span>
      </div>
    </div>
    <div class="modal-footer">
      <button class="settings-btn secondary" onclick="closeModelDialog()">取消</button>
      <button class="settings-btn primary" onclick="saveEditProviderDialog('${p.id}')">保存</button>
    </div>
  </div>`;
  document.body.appendChild(overlay);
}

async function saveEditProviderDialog(providerId) {
  const apiKey = document.getElementById("mdl-api-key").value.trim();
  const hint = document.getElementById("mdl-key-hint");
  const saveBtn = document.querySelector("#model-dialog-overlay .settings-btn.primary");
  if (!apiKey) { hint.textContent = "请输入 API Key"; hint.style.color = "#f44336"; return; }

  const providers = aiConfig?.providers || [];
  const p = providers.find(function(x) { return x.id === providerId; });
  if (!p) { hint.textContent = "服务商不存在"; hint.style.color = "#f44336"; return; }

  // 先验证 API Key
  hint.textContent = "正在验证 API Key…";
  hint.style.color = "";
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = "验证中…"; }

  try {
    const testBody = { provider: p.provider, api_key: apiKey };
    if (p.provider === "custom") { testBody.base_url = p.base_url; }
    const testResp = await fetch("/api/ai/test-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(testBody)
    });
    const testResult = await testResp.json();

    if (!testResult.ok) {
      hint.textContent = testResult.error || "请求失败，请稍后重试";
      hint.style.color = "#f44336";
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "保存"; }
      return;
    }

    // 验证通过，保存
    hint.textContent = "验证通过，正在保存…";
    hint.style.color = "#4caf50";
    const resp = await fetch("/api/ai/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider_id: providerId, api_key: apiKey })
    });
    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(err.detail || "保存失败");
    }
    closeModelDialog();
    await loadAIConfig();
    renderProviderList();
    populateModelSelectors();
    showToast("服务商已更新", 1500);
  } catch (e) {
    hint.textContent = e.message;
    hint.style.color = "#f44336";
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "保存"; }
  }
}

async function deleteProvider(providerId) {
  if (!confirm("确定要删除这个服务商吗？")) return;
  try {
    const resp = await fetch("/api/ai/providers/" + providerId, { method: "DELETE" });
    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(err.detail || "删除失败");
    }
    await loadAIConfig();
    renderProviderList();
    populateModelSelectors();
    showToast("服务商已删除", 1500);
    loadBalance();
  } catch (e) {
    showToast("删除失败: " + e.message);
  }
}

function populateMemorySettings() {
    if (!aiConfig) return;
    const idMap = { priv_cache_max: "mem-priv-cache-max", priv_upload_count: "mem-priv-upload-count", priv_trigger_threshold: "mem-priv-trigger-threshold", priv_summary_count: "mem-priv-summary-count", group_cache_max: "mem-group-cache-max", group_upload_count: "mem-group-upload-count", group_trigger_threshold: "mem-group-trigger-threshold", group_summary_count: "mem-group-summary-count", cc_cache_max: "mem-cc-cache-max", cc_upload_count: "mem-cc-upload-count", cc_trigger_threshold: "mem-cc-trigger-threshold", cc_summary_count: "mem-cc-summary-count", memory_read_contact_recent_count: "mem-read-contact-recent-count", memory_read_cc_recent_count: "mem-read-cc-recent-count", speech_samples_limit: "mem-speech-samples-limit" };
    for (const key in idMap) {
        if (aiConfig.hasOwnProperty(key)) {
            const el = document.getElementById(idMap[key]);
            if (el) {
                el.value = aiConfig[key];
            }
        }
    }
}

// ===== 一键恢复默认参数 ======
function resetAIServiceDefaults() {
  apiPost("/api/ai/config", { providers: [], memory_scan_model: "", assist_model: "", memory_model: "", cc_model: "" }).then(() => {
    loadAIConfig().then(() => {
      renderProviderList();
      populateModelSelectors();
      showToast("已重置服务商配置", 1500);
      loadBalance();
    });
  }).catch(() => {});
}

function resetMemoryDefaults() {
  apiGet("/api/ai/config/defaults").then(defaults => {
    const idMap = { priv_cache_max: "mem-priv-cache-max", priv_upload_count: "mem-priv-upload-count", priv_trigger_threshold: "mem-priv-trigger-threshold", priv_summary_count: "mem-priv-summary-count", group_cache_max: "mem-group-cache-max", group_upload_count: "mem-group-upload-count", group_trigger_threshold: "mem-group-trigger-threshold", group_summary_count: "mem-group-summary-count", cc_cache_max: "mem-cc-cache-max", cc_upload_count: "mem-cc-upload-count", cc_trigger_threshold: "mem-cc-trigger-threshold", cc_summary_count: "mem-cc-summary-count", memory_read_contact_recent_count: "mem-read-contact-recent-count", memory_read_cc_recent_count: "mem-read-cc-recent-count", speech_samples_limit: "mem-speech-samples-limit" };
    for (const [key, val] of Object.entries(defaults)) {
      const el = document.getElementById(idMap[key]);
      if (el) el.value = val;
    }
    autoSaveMemorySettings();
  });
}

function resetGeneralDefaults() {
  localStorage.setItem("cc-theme-color", "#FF9500");
  applyTheme("#FF9500");
  const tc = document.getElementById("set-theme-color");
  const th = document.getElementById("theme-color-hex");
  if (tc) tc.value = "#FF9500";
  if (th) th.value = "#FF9500";
  document.getElementById("set-lang").value = "zh";
  setLang("zh");
  document.getElementById("set-notif-popup").checked = true;
  document.getElementById("set-notif-sound").checked = true;
  notifySettings.popup = true;
  notifySettings.sound = true;
  saveNotifySettings();
  showToast(t("ai_settings_saved"), 1500);
}

async function saveAISettings(silent = false) {
  const memoryScanModel = document.getElementById("ai-memory-scan-model")?.value;
  const assistModel = document.getElementById("ai-assist-model")?.value;
  const memoryModel = document.getElementById("ai-memory-model")?.value;
  const ccModel = document.getElementById("ai-cc-model")?.value;
  const body = {};
  if (memoryScanModel) body.memory_scan_model = memoryScanModel;
  if (assistModel) body.assist_model = assistModel;
  if (memoryModel) body.memory_model = memoryModel;
  if (ccModel) body.cc_model = ccModel;
  try {
    await apiPost("/api/ai/config", body);
    await loadAIConfig();
    if (!silent) showToast(t("ai_settings_saved"));
  } catch (e) {
    if (!silent) showToast(t("save_failed") + ": " + e.message);
    else throw e;
  }
}

async function autoSaveAISettings() {
  try {
    await saveAISettings(true);
    showToast(t("ai_settings_saved"), 1500);
  } catch (e) {
    showToast(t("save_failed") + ": " + e.message);
  }
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function clampMemoryInput(el) {
  const min = parseInt(el.min, 10);
  const max = parseInt(el.max, 10);
  if (!isNaN(min) && !isNaN(max)) {
    const v = parseInt(el.value, 10);
    if (!isNaN(v)) el.value = clamp(v, min, max);
  }
  autoSaveMemorySettings();
}

async function autoSaveMemorySettings() {
  try {
    const body = {
      priv_cache_max: clamp(parseInt(document.getElementById("mem-priv-cache-max").value, 10) || 500, 5, 500),
      priv_upload_count: clamp(parseInt(document.getElementById("mem-priv-upload-count").value, 10) || 20, 5, 200),
      priv_trigger_threshold: clamp(parseInt(document.getElementById("mem-priv-trigger-threshold").value, 10) || 40, 5, 200),
      priv_summary_count: clamp(parseInt(document.getElementById("mem-priv-summary-count").value, 10) || 80, 5, 200),
      group_cache_max: clamp(parseInt(document.getElementById("mem-group-cache-max").value, 10) || 500, 5, 1000),
      group_upload_count: clamp(parseInt(document.getElementById("mem-group-upload-count").value, 10) || 20, 5, 200),
      group_trigger_threshold: clamp(parseInt(document.getElementById("mem-group-trigger-threshold").value, 10) || 100, 5, 500),
      group_summary_count: clamp(parseInt(document.getElementById("mem-group-summary-count").value, 10) || 200, 5, 500),
      cc_cache_max: clamp(parseInt(document.getElementById("mem-cc-cache-max").value, 10) || 500, 5, 500),
      cc_upload_count: clamp(parseInt(document.getElementById("mem-cc-upload-count").value, 10) || 50, 5, 200),
      cc_trigger_threshold: clamp(parseInt(document.getElementById("mem-cc-trigger-threshold").value, 10) || 50, 3, 200),
      cc_summary_count: clamp(parseInt(document.getElementById("mem-cc-summary-count").value, 10) || 100, 5, 200),
      memory_read_contact_recent_count: clamp(parseInt(document.getElementById("mem-read-contact-recent-count").value, 10) || 20, 0, 200),
      memory_read_cc_recent_count: clamp(parseInt(document.getElementById("mem-read-cc-recent-count").value, 10) || 20, 0, 200),
      speech_samples_limit: clamp(parseInt(document.getElementById("mem-speech-samples-limit").value, 10) || 20, 5, 100),
    };
    await apiPost("/api/ai/config", body);
    showToast(t("ai_settings_saved"), 1500);
  } catch (e) {
    showToast(t("save_failed") + ": " + e.message);
  }
}

function onNotifySettingChange() {
  notifySettings.popup = document.getElementById("set-notif-popup").checked;
  notifySettings.sound = document.getElementById("set-notif-sound").checked;
  saveNotifySettings();
}

async function streamAI(endpoint, body, onChunk, onDone, onError) {
  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!resp.ok) {
      const err = await resp.text();
      throw new Error(`HTTP ${resp.status}: ${err.slice(0, 100)}`);
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const data = line.slice(6);
          if (data === "[DONE]") { onDone(); return; }
          try {
            const parsed = JSON.parse(data);
            if (parsed.error) { onError(parsed.error, parsed.error_code); return; }
            if (parsed._debug) {
              onChunk("\x00_debug\x00" + JSON.stringify(parsed._debug));
            } else if (parsed._status) {
              onChunk(JSON.stringify(parsed));
            } else if (parsed.content) {
              onChunk(parsed.content);
            }
          } catch (e) {}
        }
      }
    }
    onDone();
  } catch (e) {
    onError(e.message);
  }
}

function showAIPanel(title, content, actions) {
  removeAIPanel();
  const panel = document.createElement("div");
  panel.id = "ai-panel";
  panel.className = "ai-panel";
  var actionsHtml = actions ? '<div class="ai-panel-actions">' + actions + '</div>' : '';
  panel.innerHTML = '<div class="ai-panel-header"><span class="ai-panel-title">🤖 ' + esc(title) + '</span><button class="ai-panel-close" onclick="removeAIPanel()">✕</button></div><div class="ai-panel-body" id="ai-panel-body">' + content + '</div>' + actionsHtml;
  const chatContent = document.getElementById("chat-content");
  if (chatContent) chatContent.appendChild(panel);
  return panel;
}

function removeAIPanel() {
  const existing = document.getElementById("ai-panel");
  if (existing) existing.remove();
}

function getRecentContext(n = 10) {
  const container = document.getElementById("chat-messages");
  if (!container) return "";
  const msgs = container.querySelectorAll(".msg-wrap");
  const recent = Array.from(msgs).slice(-n);
  return recent.map((m) => {
    const isSelf = m.classList.contains("self");
    const sender = isSelf ? t("me_label") : m.dataset.senderName || m.querySelector(".msg-sender")?.textContent || t("other_label");
    const text = m.dataset.preview || m.querySelector(".msg-bubble")?.textContent?.trim() || "";
    const userId = m.dataset.userId || "";
    const ts = parseInt(m.dataset.msgTime || "0", 10);
    const timeStr = ts ? new Date(ts > 1e12 ? ts : ts * 1e3).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
    const prefix = timeStr ? `[${timeStr}] ` : "";
    const idStr = userId ? ` (${userId})` : "";
    return `${prefix}${sender}${idStr}: ${text}`;
  }).join("\n\n");
}

function getSelectedMsgText() {
  if (!ctxMenuMsgId) return "";
  const el = document.querySelector(`[data-msg-id="${ctxMenuMsgId}"]`);
  if (!el) return "";
  return el.textContent || "";
}

function renderMarkdown(text) {
  return esc(text).replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>").replace(/^- /gm, "\u2022 ");
}

function showToast(msg) {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.className = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.display = "";
  toast.style.opacity = "1";
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => toast.style.display = "none", 300);
  }, 2500);
}
