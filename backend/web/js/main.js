async function init() {
  var _setTitle = function(sel, key) { var el = document.querySelector(sel); if (el) el.title = t(key); };
  _setTitle('[data-page="chat"]', "nav_chat");
  _setTitle('[data-page="memory"]', "nav_memory");
  _setTitle('[data-page="cc-chat"]', "cc_chat");
  _setTitle('[data-page="settings"]', "nav_settings");
  _setTitle('[data-page="prompts"]', "nav_prompts");
  _setTitle('[data-page="debug"]', "nav_debug");
  _setTitle('[data-page="about"]', "nav_about");
  await loadLocal();
  loadTempConvs();
  _loadDebugEntries();
  initNotification();
  loadAllListenStates();
  if (selfId) {
    document.getElementById("self-avatar").src = avatarProxyUrl("private", selfId, 100);
  }
  if (conversations.length > 0) {
    sortAndRenderConvList();
  }
  try {
    const s = await apiGet("/api/status");
    updateConn(s.napcat_connected, s.self_id);
  } catch (e) {
    updateConn(false, null);
  }
  await loadConversations();
  loadTempConvs();
  connectWS();
  setupScrollLoader();
  setupEditorDragDrop();
  loadAllListenStates();
  // 确保 AI 标记在会话列表渲染后立即显示
  sortAndRenderConvList();
  loadBalance();
}
var _navBtns = document.querySelectorAll(".nav-btn");
_navBtns.forEach(function(btn) {
  // (Nav debug logs removed)
});
_navBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const page = btn.dataset.page;
    // 非导航按钮（如任务浮窗按钮）不处理
    if (!page) return;
    if (_promptsEditing && page !== "prompts") {
      if (_promptsSavePromise) {
        _promptsSavePromise.catch(function(){});
      } else {
        var content = document.getElementById("prompts-editor")?.value;
        if (content) autoSavePrompt(content).catch(function(){});
      }
      _promptsEditing = null;
    }
    // 离开 CC 页面时停止页面专属动画循环，避免 DOM 销毁后继续消耗资源
    var leavingCc = document.querySelector(".nav-btn.active")?.dataset?.page === "cc-chat" && page !== "cc-chat";
    if (leavingCc) {
      // 停止视差动画循环，避免游离 DOM 节点持续消耗资源
      if (typeof _ccParallaxRaf !== 'undefined' && _ccParallaxRaf) {
        console.log("[CC] Leaving page, cancelling animation frame " + _ccParallaxRaf);
        cancelAnimationFrame(_ccParallaxRaf);
        _ccParallaxRaf = null;
      }
    }
    // 导航切走时同步消息缓存（记忆整理由后端新消息事件自动触发）
    if (page !== "chat" && currentPeer && typeof aiListenConvs !== 'undefined') {
      const convKey = pk(currentPeer.type, currentPeer.id);
      if (aiListenConvs[convKey] ?? false) {
        // 仅同步，不触发整理
      }
    }
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const chatView = document.getElementById("chat-view");
    const pageContent = document.getElementById("page-content");
    // 统一由 showXxxPage 函数自行处理 DOM 创建/显示/隐藏，main.js 只做路由
    if (page === "chat") {
        showChatPage();
    } else if (page === "about") {
        showAboutPage();
    } else if (page === "settings") {
        showSettingsPage();
    } else if (page === "memory") {
        showMemoryPage();
    } else if (page === "cc-chat") {
        showAgentChatPage();
    } else if (page === "debug") {
        showDebugPage();
    } else if (page === "prompts") {
        showPromptsPage();
    }
  });
});

// 页面切换统一入口
function hideAllPages() {
    const chatView = document.getElementById("chat-view");
    const pageContent = document.getElementById("page-content");
    const convPanel = document.getElementById("conv-panel");
    const connBar = document.getElementById("conn-bar");
    
    if (chatView) chatView.style.display = "none";
    if (pageContent) pageContent.style.display = "none";
    if (convPanel) convPanel.style.display = "none";
    if (connBar) connBar.style.display = "none";

    const subPages = pageContent ? pageContent.querySelectorAll('[data-page]') : [];
    subPages.forEach(p => p.style.display = 'none');
}

function showChatPage() {
    hideAllPages();
    const chatView = document.getElementById("chat-view");
    const convPanel = document.getElementById("conv-panel");
    const connBar = document.getElementById("conn-bar");

    if (chatView) chatView.style.display = "";
    if (convPanel) convPanel.style.display = "";
    if (connBar) connBar.style.display = (window._napcatOk === false) ? "block" : "none";
    // 确保非内容页面隐藏
    const pageContent = document.getElementById("page-content");
    if (pageContent) pageContent.style.display = "none";
}

async function showAboutPage() {
    hideAllPages();
    const pageContent = document.getElementById("page-content");
    pageContent.style.display = "flex";

    let container = document.getElementById("page-about");
    if (container) {
        container.style.display = "";
        return;
    }

    pageContent.classList.add("is-loading");
    pageContent.innerHTML = '<div class="content-spinner"></div>';

    try {
        const resp = await fetch("/api/about");
        const data = await resp.json();
        container = document.createElement("div");
        container.id = "page-about";
        container.setAttribute("data-page", "about");
        container.innerHTML = `<div class="about-page"><div class="about-inner about-md">${data.html}</div></div>`;
        pageContent.innerHTML = '';
        pageContent.appendChild(container);
    } catch (e) {
        pageContent.innerHTML = '<div class="about-page"><div class="about-inner"><p>加载失败</p></div></div>';
    } finally {
        pageContent.classList.remove("is-loading");
    }
}

// ========== 余额显示 ==========

async function loadBalance() {
  var textEl = document.getElementById("nav-balance-text");
  var tipEl = document.getElementById("nav-balance-tip");
  var balanceEl = document.getElementById("nav-balance");
  if (!textEl) return;

  try {
    var resp = await fetch("/api/balance");
    var json = await resp.json();
    var data = json.data || {};
    var entries = Object.values(data);
    if (entries.length === 0) {
      textEl.textContent = "—";
      return;
    }
    var valid = entries.filter(function(e) { return e.balance != null && !isNaN(Number(e.balance)); });
    var currencies = Array.from(new Set(valid.map(function(e) { return e.currency || "CNY"; })));
    var tipLines = [];
    entries.forEach(function(e) {
      if (e.balance != null && !isNaN(Number(e.balance))) {
        var sym = _currencySymbol(e.currency);
        tipLines.push('<div class="tip-row"><span class="tip-label">' + _esc(e.label) + '</span><span class="tip-val">' + sym + Number(e.balance).toFixed(2) + '</span></div>');
      } else {
        tipLines.push('<div class="tip-row"><span class="tip-label">' + _esc(e.label) + '</span><span class="tip-val na">' + _esc(e.message || _balanceStatusText(e.status)) + '</span></div>');
      }
    });
    if (valid.length === 1) {
      textEl.textContent = _currencySymbol(valid[0].currency) + Number(valid[0].balance).toFixed(2);
      textEl.style.color = "";
    } else if (valid.length > 1 && currencies.length === 1 && entries.length === valid.length) {
      var total = valid.reduce(function(sum, e) { return sum + Number(e.balance || 0); }, 0);
      textEl.textContent = _currencySymbol(currencies[0]) + total.toFixed(2);
      textEl.style.color = "";
    } else if (entries.length > 0) {
      textEl.textContent = valid.length > 0 ? "余额" : "—";
      textEl.style.color = "";
    } else {
      textEl.textContent = "—";
      textEl.style.color = "";
    }
    // 构建 tooltip
    if (tipEl) {
      tipEl.innerHTML = tipLines.join("");
      // 鼠标事件绑定
      balanceEl.onmouseenter = function() {
        var rect = balanceEl.getBoundingClientRect();
        tipEl.style.top = (rect.top + rect.height / 2) + "px";
        tipEl.style.display = "block";
      };
      balanceEl.onmouseleave = function() {
        tipEl.style.display = "none";
      };
    }
  } catch (e) {
    console.warn("余额查询失败:", e);
    textEl.textContent = "—";
  }
}

function _esc(s) {
  var d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

function _currencySymbol(currency) {
  if (currency === "USD") return "$";
  if (currency === "CNY" || !currency) return "¥";
  return currency + " ";
}

function _balanceStatusText(status) {
  if (status === "not_configured") return "未配置";
  if (status === "unsupported") return "不支持查询";
  if (status === "error") return "查询失败";
  return "不详";
}
