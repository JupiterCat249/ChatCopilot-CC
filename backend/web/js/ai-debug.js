// ai-debug.js — split from ai.js
// ===== 调试日志持久化（服务端存储） =====
var _debugFilter = "";  // 分类筛选：""=全部, "scan", "memory", "assist", "cc-chat"
var _serverDebugEntries = [];  // 从服务端加载的日志（memory + 通用）

// SVG icons (纯色矢量，统一 currentColor)
function _debugMaskIcon(name) {
  return '<span class="debug-mask-icon icon-' + name + '"></span>';
}

var _debugIcons = {
  memory: _debugMaskIcon("memory-consolidate"),
  conv_memory: _debugMaskIcon("memory-consolidate"),
  "memory-cc": _debugMaskIcon("memory-consolidate"),
  consolidate: _debugMaskIcon("memory-consolidate"),
  "cc-chat": '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  "cc-scan": '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  scan: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  assist: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
  log: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h18v2H3V3zm0 4h12v2H3V7zm0 4h18v2H3v-2zm0 4h12v2H3v-2zm0 4h18v2H3v-2z"/></svg>',
  delete: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  prompts: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>'
};



function _mapEndpointToType(endpoint) {
  if (!endpoint) return "";
  if (/consolidate-memory|trigger-memory/.test(endpoint)) return "";
  if (/\/api\/ai\/cc-chat/.test(endpoint)) return "cc-chat";
  if (/assist|conversation-assist/.test(endpoint)) return "assist";
  return "";
}

function _mapLogTypeToType(logType) {
  // 服务端日志的 log_type 直接映射到前端 _type
  if (!logType) return "";
  if (logType === "cc-scan" || logType === "scan") return "scan";
  if (logType === "conv_memory" || logType === "memory-cc" || logType === "memory") return "memory";
  if (logType === "cc-chat") return "cc-chat";
  return logType;
}

function _formatTime(t) {
  // t 可以是 _time 秒级时间戳 或 "HH:MM:SS AM/PM" 字符串
  if (typeof t === "number") {
    var d = new Date(t * 1000);
    var yy = String(d.getFullYear()).slice(2);
    var mm = String(d.getMonth() + 1).padStart(2, "0");
    var dd = String(d.getDate()).padStart(2, "0");
    var hh = String(d.getHours()).padStart(2, "0");
    var mi = String(d.getMinutes()).padStart(2, "0");
    var ss = String(d.getSeconds()).padStart(2, "0");
    return yy + "-" + mm + "-" + dd + " " + hh + ":" + mi + ":" + ss;
  }
  return t || "";
}

function addDebugEntry(endpoint, body) {
  var entry = { endpoint: endpoint, body: body, response: "", time: (new Date()).toLocaleTimeString(), done: false, _type: _mapEndpointToType(endpoint), _time: Math.floor(Date.now() / 1000) };
  debugEntries.unshift(entry);
  if (debugEntries.length > 20) debugEntries.pop();
  renderDebugEntries();
  return entry;
}

function appendDebugResponse(entry, chunk) {
  entry.response += chunk;
  renderDebugEntries();
}

function finishDebugEntry(entry) {
  entry.done = true;
  // 后端已统一写入日志（含 usage），前端只保留内存实时展示
  renderDebugEntries();
}

function _saveDebugEntries() {
  // 不再使用 localStorage，保留空函数兼容旧调用
}

function _loadDebugEntries() {
  // 不再使用 localStorage，保留空函数兼容旧调用
}

async function showDebugPage() {
  hideAllPages();
  const pageContent = document.getElementById("page-content");
  pageContent.style.display = "flex";

  _debugPageActive = true;

  let container = document.getElementById("page-debug");
  if (container) {
      container.style.display = "";
      // 每次进入都重新加载日志
  } else {
      container = document.createElement("div");
      container.id = "page-debug";
      container.className = "debug-page";
      container.setAttribute("data-page", "debug");
      pageContent.appendChild(container);
  }

  container.classList.add('is-loading-content');
  container.innerHTML = '<div class="loading-spinner"></div>';
  
  

  try {
    var resp = await apiGet("/api/ai/debug-logs?limit=100");
    _serverDebugEntries = (resp.data || []).map(function(e) {
      e._type = _mapLogTypeToType(e._type || e.log_type) || _mapEndpointToType(e.endpoint);
      return e;
    });
  } catch(e) {
    _serverDebugEntries = [];
  }
  try {
    var memResp = await apiGet("/api/ai/memory-debug-logs?limit=50");
    var memLogs = (memResp.data || []).map(function(e) {
      var source = e.source || "";
      var isScan = /scan/.test(source);
      e._type = isScan ? "scan" : "memory";
      e.endpoint = isScan ? "/api/ai/scan-references" : (source === "cc_chat" ? "/api/ai/cc-chat/consolidate" : "/api/ai/consolidate-memory");
      e.body = { conv_key: e.conv_key, messages_count: e.messages_count, source: source };
      e._debug = { system_prompt: e.system_prompt, user_prompt: e.user_prompt, messages: e.messages, usage: e.usage, parsed_keys: e.parsed_keys, model: e.model, prompt_titles: e.prompt_titles, context: e.context, card_results: e.card_results };
      e.response = e.response || "";
      e.done = true;
      return e;
    });
    _serverDebugEntries = _serverDebugEntries.concat(memLogs);
    _serverDebugEntries.sort(function(a, b) {
      return (b._time || 0) - (a._time || 0);
    });
  } catch(e) {}
  
  renderDebugPage(); // renderDebugPage will now receive a container with a spinner
}

function _getMergedEntries() {
  // 合并服务端日志 + 内存中未完成的实时条目
  var result = _serverDebugEntries.slice();
  var now = Math.floor(Date.now() / 1000);
  // 实时条目：未完成且不超过 5 分钟的
  for (var i = 0; i < debugEntries.length; i++) {
    var e = debugEntries[i];
    if (!e.done && (now - (e._time || 0)) < 300) {
      result.unshift(e);
    }
  }
  // 按时间倒序
  result.sort(function(a, b) {
    var ta = a._time || 0;
    var tb = b._time || 0;
    if (ta !== tb) return tb - ta;
    if (a.done === false && b.done !== false) return -1;
    if (b.done === false && a.done !== false) return 1;
    return 0;
  });
  return result;
}

function renderDebugPage() {
  if (!_debugPageActive) return;
  var container = document.getElementById("page-debug");
  if (!container) return;
  container.classList.remove('is-loading-content');
  var allEntries = _getMergedEntries();
  var filtered = _debugFilter ? allEntries.filter(function(e) { return e._type === _debugFilter; }) : allEntries;

  var typeCounts = { scan: 0, memory: 0, assist: 0, "cc-chat": 0 };
  allEntries.forEach(function(e) { if (e._type) typeCounts[e._type] = (typeCounts[e._type] || 0) + 1; });
  var totalCount = allEntries.length;

  var filterTabs = [
    { key: "", label: "全部 " + totalCount },
    { key: "scan", label: _debugIcons.scan + " 记忆扫描 " + (typeCounts.scan || 0) },
    { key: "assist", label: _debugIcons.assist + " 沟通辅助 " + (typeCounts.assist || 0) },
    { key: "cc-chat", label: _debugIcons["cc-chat"] + " AI对话（CC） " + (typeCounts["cc-chat"] || 0) },
    { key: "memory", label: _debugIcons.consolidate + " 记忆整理 " + (typeCounts.memory || 0) }
  ];

  var tabsHtml = filterTabs.map(function(t) {
    var active = _debugFilter === t.key ? " active" : "";
    return '<button class="debug-filter-tab' + active + '" onclick="_debugFilter=\'' + t.key + '\';renderDebugPage()">' + t.label + '</button>';
  }).join("");

  container.innerHTML = '<div class="debug-page">' +
    '<div class="debug-page-header">' +
      '<h2>' + _debugIcons.log + ' AI日志</h2>' +
      '<button class="debug-clear-btn" onclick="handleClearDebugLogs()" title="清空全部日志">清空</button>' +
    '</div>' +
    '<div class="debug-filter-tabs">' + tabsHtml + '</div>' +
    '<div class="debug-entries-list">' +
      (filtered.length === 0 ? '<div style="color:#888;text-align:center;padding:40px 0">' + t("no_debug_entries") + '</div>' : filtered.map(function(e, i) {
        var typeIcon = _debugIcons[e._type] || "";
        var convKey = e.body?.conv_key || "";
        var endpointShort = e.endpoint ? e.endpoint.replace(/^\/api\/ai\//, "") : "";
        var displayLabel = convKey || endpointShort || "";
        var timeStr = _formatTime(e._time);
        var rawModelId = (e._debug && e._debug.model) ? e._debug.model : "";
        var modelId = rawModelId.replace(/^[^:]+:/, "");  // 去掉 provider 前缀（如 p1:）
        return '<div class="debug-entry-page">' +
          '<div class="debug-entry-page-header" onclick="toggleDebugPageEntry(' + i + ')">' +
            '<span class="debug-method">' + typeIcon + '</span>' +
            '<span class="debug-endpoint">' + esc(displayLabel) + '</span>' +
            (modelId ? '<span class="debug-model">' + esc(modelId) + '</span>' : '') +
            '<span class="debug-time">' + timeStr + '</span>' +
            '<button class="debug-delete-btn" onclick="event.stopPropagation();handleDeleteDebugEntry(\'' + (e._type || "") + '\',' + (e._time || 0) + ')" title="删除">' + _debugIcons.delete + '</button>' +
          '</div>' +
          '<div class="debug-entry-page-body" id="debug-page-entry-' + i + '">' +
            (e.body ? '<details><summary><div class="debug-section-label">// REQUEST</div></summary>' +
              '<pre>' + syntaxHighlight(JSON.stringify(e.body || {}, null, 2)) + '</pre>' +
            '</details>' : '') +
                        (e._debug ? (function() {
              var summaryHtml = '<div class="debug-prompt-summary-content">';
              if (e._debug.prompt_titles && e._debug.prompt_titles.length) {
                  summaryHtml += '<div class="debug-prompt-list">' + e._debug.prompt_titles.map(function(t) { return '<span class="debug-prompt-tag">' + esc(t) + '</span>'; }).join(' ') + '</div>';
              }
              if (e._debug.scanned_files && e._debug.scanned_files.length) {
                  summaryHtml += '<div class="debug-file-list" style="margin-left: 8px;">' + e._debug.scanned_files.map(function(f) { return '<span class="debug-file-tag">' + esc(f) + '</span>'; }).join('') + '</div>';
              }
              summaryHtml += '</div>';

              return '<details open><summary><div class="debug-section-label">// PROMPT</div>' + summaryHtml + '</summary><div class="debug-prompt-details-content">' + _renderDebugPromptSection(e._debug) + '</div></details>';
            })() : '') +
            (e._debug ? (function() {
                var rest = {};
                var skipKeys = {system_prompt: true, user_prompt: true, prompt_titles: true, scanned_files: true, messages: true};
                for (var k in e._debug) {
                    if (e._debug.hasOwnProperty(k) && !skipKeys[k] && e._debug[k]) {
                        if (typeof e._debug[k] === 'object' && Object.keys(e._debug[k]).length === 0) continue;
                        if (Array.isArray(e._debug[k]) && e._debug[k].length === 0) continue;
                        rest[k] = e._debug[k];
                    }
                }
                if (Object.keys(rest).length > 0) {
                    return '<details><summary><div class="debug-section-label">// ADDITIONAL CONTEXT</div></summary><pre>' + syntaxHighlight(JSON.stringify(rest, null, 2)) + '</pre></details>';
                }
                return '';
            })() : '') +
            (e.response !== void 0 ? '<details><summary><div class="debug-section-label">// RESPONSE</div></summary><pre>' + syntaxHighlight(String(e.response)) + '</pre></details>' : '<div style="color:#888;padding:4px 0">' + t("waiting_response") + '</div>') +
          '</div>' +
        '</div>';
      }).join("")) +
    '</div>' +
  '</div>';
}

function _renderDebugPromptSection(debug) {
  // Renders ONLY the inner content for the prompt details block
  if (!debug) return '';
  var html = '';
  // System Prompt
  if (debug.system_prompt) {
    html += '<h6>SYSTEM PROMPT</h6><pre>' + esc(debug.system_prompt) + '</pre>';
  }
  // User Prompt
  if (debug.user_prompt) {
    html += '<h6>USER PROMPT</h6><pre>' + esc(debug.user_prompt) + '</pre>';
  }
  if (debug.messages && debug.messages.length) {
    html += '<h6>LLM MESSAGES</h6><pre>' + syntaxHighlight(JSON.stringify(debug.messages, null, 2)) + '</pre>';
  }
  return html;
}

async function handleDeleteDebugEntry(type, entryTime) {
  try {
    await apiDelete("/api/ai/debug-log?log_type=" + encodeURIComponent(type) + "&entry_time=" + entryTime);
    // 从内存中移除
    _serverDebugEntries = _serverDebugEntries.filter(function(e) { return !(e._type === type && e._time === entryTime); });
    renderDebugPage();
  } catch(e) {
    showToast(t("delete_failed") || "删除失败");
  }
}

async function handleClearDebugLogs() {
  if (!confirm("确认清空全部日志？此操作不可撤销。")) return;
  try {
    await apiDelete("/api/ai/debug-logs");
    _serverDebugEntries = [];
    debugEntries = [];
    renderDebugPage();
  } catch(e) {
    showToast(t("clear_failed") || "清空失败");
  }
}

function toggleDebugPageEntry(i) {
  var el = document.getElementById("debug-page-entry-" + i);
  if (!el) return;
  el.classList.toggle("open");
}

function clearDebugEntries() {
  debugEntries = [];
}

function deleteDebugEntry(i) {
  debugEntries.splice(i, 1);
}

function renderDebugEntries() {
  if (_debugPageActive) renderDebugPage();
}

function copyDebugEntry(i) {
  var entries = _getMergedEntries();
  var e = entries[i];
  if (!e) return;
  var toSave = { request: e.body };
  if (e.response !== void 0) toSave.response = e.response;
  navigator.clipboard.writeText(JSON.stringify(toSave, null, 2)).then(function() { showToast(t("copied")); });
}

function _formatTokens(n) {
  if (n == null) return '';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K tokens';
  return n + ' tokens';
}

var _tokenUpdateTimer = 0;

async function _updateEditorTokenCount() {
  var el = document.getElementById("prompts-token-count");
  if (!el) return;
  var text = document.getElementById("prompts-editor")?.value;
  if (!text) { el.textContent = "0 tokens"; return; }
  try {
    var resp = await apiPost("/api/ai/token-count", { text: text });
    el.textContent = _formatTokens(resp.tokens);
  } catch (e) {
    el.textContent = "-";
  }
}

async function showPromptsPage() {
  hideAllPages();
  const pageContent = document.getElementById("page-content");
  pageContent.style.display = "flex";

  _debugPageActive = false;
  _promptsActive = true;
  _promptsEditing = null;
  _promptsSavePromise = null;

  let container = document.getElementById("page-prompts");
  if (container) {
      container.style.display = "";
  } else {
      container = document.createElement("div");
      container.id = "page-prompts";
      container.className = "prompts-page";
      container.setAttribute("data-page", "prompts");
      pageContent.appendChild(container);
  }

  container.classList.add('is-loading-content');
  container.innerHTML = '<div class="loading-spinner"></div>';

  try {
    _promptsList = await apiGet("/api/ai/prompts");
  } catch (e) {
    _promptsList = [];
  }
  renderPromptsPage();
}

function renderPromptsPage() {
  if (!_promptsActive) return;
  var container = document.getElementById("page-prompts");
  if (!container) return;
  container.classList.remove('is-loading-content');
  if (!_promptsEditing) {
    // 按分类分组
    var cats = ["基础设定", "扫描/检索", "对话功能", "记忆整理"];
    var grouped = {};
    cats.forEach(function(c) { grouped[c] = []; });
    (_promptsList || []).forEach(function(p) {
      var cat = p.category || "对话功能";
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(p);
    });
    var listHtml = cats.map(function(cat) {
      var items = grouped[cat] || [];
      if (items.length === 0) return "";
      return '<div class="prompts-category">' +
        '<div class="prompts-cat-title">' + cat + '</div>' +
        items.map(function(p) {
          return '<div class="prompts-item" onclick="openPromptFile(\'' + p.name + '\')">' +
            '<div class="prompts-item-info">' +
              '<div class="prompts-item-title-row">' +
                '<div class="prompts-item-title">' + esc(p.title) + '</div>' +
                '<div class="prompts-item-tokens">' + _formatTokens(p.tokens) + '</div>' +
              '</div>' +
              '<div class="prompts-item-desc">' + esc(p.description || t("no_desc")) + '</div>' +
              '<div class="prompts-item-file">' + esc(p.file) + '</div>' +
            '</div>' +
          '</div>';
        }).join("") +
      '</div>';
    }).join("");

    container.innerHTML = '<div class="prompts-page">' +
      '<div class="prompts-page-header">' +
        '<h2>' + _debugIcons.prompts + ' ' + t("prompts") + '</h2>' +
        '<p class="prompts-page-desc">' + t("prompts_desc") + '</p>' +
      '</div>' +
      '<div class="prompts-list">' +
        (_promptsList.length === 0 ? '<div style="color:#888;text-align:center;padding:40px">' + t("no_prompts") + '</div>' : listHtml) +
      '</div>' +
    '</div>';
  } else {
    var prompt = _promptsList.find(function(p) { return p.name === _promptsEditing; });
    renderPromptsEditor(prompt);
  }
}

async function openPromptFile(name) {
  if (!name) return;
  _promptsEditing = name;
  renderPromptsPage();
}

async function renderPromptsEditor(prompt) {
  var container = document.getElementById("page-prompts");
  if (!container) return;
  container.innerHTML = '<div class="prompts-page">' +
    '<div class="prompts-editor-header">' +
      '<button class="prompts-back-btn icon-only" onclick="closePromptsEditor()">\u2190</button>' +
      '<h2 class="prompts-editor-title">' + esc(prompt?.title || _promptsEditing) + '</h2>' +
      '<div class="prompts-editor-meta">' + esc(prompt?.file || _promptsEditing + ".md") + ' · <span id="prompts-token-count">-</span></div>' +
    '</div>' +
    '<div class="prompts-editor-wrap">' +
      '<textarea id="prompts-editor" class="prompts-editor" spellcheck="false"></textarea>' +
    '</div>' +
    '<div class="prompts-editor-hint">' + t("placeholder_hint") + '\uFF1A{{SYSTEM_PROMPT}} = \u7CFB\u7EDF\u57FA\u7840\u63D0\u793A\u8BCD\uFF1B{{MEMORY_BLOCK}} = \u8BB0\u5FC6\u4E0A\u4E0B\u6587\uFF1B{{TONE}} = \u8BED\u6C14\u8BBE\u5B9A\uFF1B{{\u5360\u4F4D\u7B26}} = \u8FD0\u884C\u65F6\u52A8\u6001\u66FF\u6362</div>' +
  '</div>';
  try {
    var content = await apiGetText("/api/ai/prompts/" + _promptsEditing);
    document.getElementById("prompts-editor").value = content;
  } catch (e) {
    document.getElementById("prompts-editor").value = t("load_failed") + ": " + e;
  }
  _updateEditorTokenCount();
  document.getElementById("prompts-editor").addEventListener("input", function() {
    clearTimeout(_tokenUpdateTimer);
    _tokenUpdateTimer = setTimeout(_updateEditorTokenCount, 400);
  });
  document.getElementById("prompts-editor").addEventListener("blur", function() {
    var content = document.getElementById("prompts-editor")?.value;
    if (_promptsEditing && content !== void 0 && !_promptsSavePromise) {
      _promptsSavePromise = autoSavePrompt(content).finally(function() { _promptsSavePromise = null; });
    }
  });
}

async function autoSavePrompt(content) {
  try {
    await apiPut("/api/ai/prompts/" + _promptsEditing, { content: content });
  } catch (e) {
    showToast(t("save_failed"));
  }
}

async function closePromptsEditor() {
  if (_promptsSavePromise) {
    try { await _promptsSavePromise; } catch(e) {}
  } else {
    var content = document.getElementById("prompts-editor")?.value;
    if (content) {
      try { await autoSavePrompt(content); } catch(e) {}
    }
  }
  _promptsEditing = null;
  apiGet("/api/ai/prompts").then(function(list) {
    _promptsList = list;
    renderPromptsPage();
  }).catch(function() {
    renderPromptsPage();
  });
}

function syntaxHighlight(json) {
  if (!json) return "";
  var result = "";
  var re = /("(?:[^"\\]|\\.)*")\s*:|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)|(\btrue\b|\bfalse\b|\bnull\b)|(\\[ntr"])/g;
  var lastIdx = 0;
  var m;
  while ((m = re.exec(json)) !== null) {
    result += esc(json.slice(lastIdx, m.index));
    if (m[1]) {
      result += '<span class="debug-json-key">' + esc(m[1]).replace(/\\n/g, "\n").replace(/\\t/g, "\t") + '</span>:';
    } else if (m[2]) {
      result += '<span class="debug-json-str">' + esc(m[2]).replace(/\\n/g, "\n").replace(/\\t/g, "\t") + '</span>';
    } else if (m[3] || m[4]) {
      result += '<span class="debug-json-num">' + esc(m[0]) + '</span>';
    } else if (m[5]) {
      var escSeq = m[5];
      if (escSeq === "\\n") result += "\n";
      else if (escSeq === "\\t") result += "\t";
      else if (escSeq === "\\r") result += "";
      else result += escSeq;
    }
    lastIdx = re.lastIndex;
  }
  result += esc(json.slice(lastIdx));
  return result;
}

var _origStreamAI = streamAI;
streamAI = async function(endpoint, body, onChunk, onDone, onError) {
  var entry = addDebugEntry(endpoint, body);
  // 任务中心：根据 endpoint 生成任务标签
  var taskLabel = endpoint === "/api/ai/cc-chat" ? "CC 回复" : endpoint === "/api/ai/assist" ? "沟通辅助" : "AI 调用";
  var taskId = "stream-" + endpoint.replace(/\//g, "-");
  return _enqueueAiTask(taskId, taskLabel, function() {
    return new Promise(function(resolve) {
      _origStreamAI(
        endpoint,
        body,
        function(chunk) {
          if (chunk.startsWith("\x00_debug\x00")) {
            try {
              var debugData = JSON.parse(chunk.slice(8));
              entry._debug = Object.assign(entry._debug || {}, debugData);
              renderDebugEntries();
            } catch(e) {}
            // 转发 _debug chunk 给原始 onChunk（CC 聊天需要 mood 数据）
            onChunk(chunk);
            return;
          }
          appendDebugResponse(entry, chunk);
          onChunk(chunk);
        },
        function() {
          finishDebugEntry(entry);
          updateTask(taskId, "completed", "回复完成");
          setTimeout(function() { removeTask(taskId); }, 3000);
          onDone && onDone();
          resolve();
        },
        function(err) {
          entry.response = "ERROR: " + err;
          entry.done = true;
          renderDebugEntries();
          updateTask(taskId, "failed", "调用失败: " + (err || "").slice(0, 30));
          setTimeout(function() { removeTask(taskId); }, 5000);
          onError && onError(err);
          resolve();
        }
      );
    });
  });
};
