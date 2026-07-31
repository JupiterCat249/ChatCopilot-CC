// ai-agent.js — split from ai.js

// CC 独立聊天页（导航栏 CC tab）
let _ccChatHistory = [];  // [{role, content, time}, ...]
const CC_HISTORY_KEY = "cc_chat_history";
let _ccPageGen = 0;  // 页面生成计数器，防止切页后回调操作旧 DOM
let _ccAbortController = null;  // 当前 CC 流式请求的 AbortController，撤回时使用
let _ccMousemoveListener = null;
let _ccResizeListener = null;
let _ccBlinkTimer = null;
let _ccClickCooldown = 0;
let _ccParallaxFrameFn = null;

function _loadCcHistory() {
  try {
    const saved = localStorage.getItem(CC_HISTORY_KEY);
    _ccChatHistory = saved ? JSON.parse(saved) : [];
  } catch (e) {
    _ccChatHistory = [];
  }
}
function _saveCcHistory() {
  try { localStorage.setItem(CC_HISTORY_KEY, JSON.stringify(_ccChatHistory)); } catch(e) {}
}

function showAgentChatPage() {
  hideAllPages();
  const pageContent = document.getElementById("page-content");
  pageContent.style.display = "flex";
  
  var container = document.getElementById("page-cc-chat");
  if (container) {
    container.style.display = ""; // 确保是可见的
    _restoreCcTaskTag();
    var msgs = document.getElementById("cc-messages");
    if (msgs) msgs.scrollTop = msgs.scrollHeight;
    if (_ccParallaxFrameFn && !_ccParallaxRaf) {
        _ccParallaxRaf = requestAnimationFrame(_ccParallaxFrameFn);
    }
    setTimeout(function() { document.getElementById("cc-editor")?.focus(); }, 100);
    return;
  }

  // 初次加载：创建带加载动画的容器
  container = document.createElement("div");
  container.id = "page-cc-chat";
  container.className = "cc-chat-container"; // For layout styling
  container.setAttribute("data-page", "cc-chat");
  container.classList.add('is-loading-content');
  container.innerHTML = '<div class="loading-spinner"></div>';
  pageContent.appendChild(container);

  // 延迟渲染实际内容，让加载动画先显示
  setTimeout(() => {
    if (!document.body.contains(container)) {
        console.warn("[CC] Container detached before rendering, aborting.");
        return;
    }
    _ccPageGen++;
    _loadCcHistory();
    
    const pageHtml = `
    <div class="cc-chat-page">
      <div class="cc-left-panel">
        <div class="cc-character-area">
          <div class="cc-sprite-container">
            <img class="cc-sprite-bg" src="avatars/cc-bg-bedroom.jpg" alt="">
            <div class="cc-sprite-stack">
              <img class="cc-sprite" id="cc-sprite" src="avatars/cc-neutral.png" alt="CC" data-mood="neutral" onerror="this.style.display='none'">
              <img class="cc-sprite cc-sprite-overlay" id="cc-sprite-next" src="" alt="">
            </div>
          </div>
          <div class="cc-speech-bubble" id="cc-speech-bubble">
            <div class="cc-bubble-name" id="cc-bubble-name">【CC】</div>
            <div class="cc-bubble-body"></div>
          </div>
          <div class="cc-mood-indicator" id="cc-mood-text"></div>
          <button class="cc-music-btn" id="cc-music-btn" onclick="toggleCcMusic(event)" title="音乐">
            <i class="icon icon-music"></i>
          </button>
          <button class="cc-settings-btn" id="cc-settings-btn" onclick="toggleCcSettings(event)" title="画面设置">
            <i class="icon icon-settings"></i>
          </button>
          <div class="cc-settings-panel" id="cc-settings-panel">
            <label><span>立绘缩放</span><span id="cc-val-scale">120%</span></label>
            <input type="range" id="cc-range-scale" min="50" max="150" step="5" value="120" oninput="updateCcSetting('scale', this.value)">
            <label><span>立绘视差</span><span id="cc-val-sp-parallax">20px</span></label>
            <input type="range" id="cc-range-sp-parallax" min="0" max="60" step="5" value="20" oninput="updateCcSetting('spParallax', this.value)">
            <label><span>背景视差</span><span id="cc-val-bg-parallax">30px</span></label>
            <input type="range" id="cc-range-bg-parallax" min="0" max="60" step="5" value="30" oninput="updateCcSetting('bgParallax', this.value)">
            <label><span>背景上移</span><span id="cc-val-bg-shift">10%</span></label>
            <input type="range" id="cc-range-bg-shift" min="0" max="50" step="5" value="10" oninput="updateCcSetting('bgShift', this.value)">
            <label><span>插值速度</span><span id="cc-val-lerp">0.5</span></label>
            <input type="range" id="cc-range-lerp" min="0.1" max="1" step="0.1" value="0.5" oninput="updateCcSetting('lerp', this.value)">
            <label><span>浮动幅度</span><span id="cc-val-float-dist">3px</span></label>
            <input type="range" id="cc-range-float-dist" min="0" max="15" step="1" value="3" oninput="updateCcSetting('floatDist', this.value)">
            <label><span>浮动速率</span><span id="cc-val-float-rate">0.5</span></label>
            <input type="range" id="cc-range-float-rate" min="0.1" max="2" step="0.1" value="0.5" oninput="updateCcSetting('floatRate', this.value)">
            <label><span>气泡停留</span><span id="cc-val-bubble-stay">3s</span></label>
            <input type="range" id="cc-range-bubble-stay" min="1" max="10" step="0.5" value="3" oninput="updateCcSetting('bubbleStay', this.value)">
            <label><span>立绘恢复</span><span id="cc-val-mood-return">5s</span></label>
            <input type="range" id="cc-range-mood-return" min="0.5" max="10" step="0.5" value="5" oninput="updateCcSetting('moodReturn', this.value)">
            <button class="cc-settings-reset" onclick="resetCcSettings()">恢复默认</button>
          </div>
          <div class="cc-music-panel" id="cc-music-panel" onclick="event.stopPropagation()">
            <div class="cc-music-title-bar">
              <span class="cc-music-title" id="cc-music-title">未在播放</span>
            </div>
            <div class="cc-music-controls">
              <button class="cc-music-ctrl-btn" id="cc-music-mode-btn" onclick="cycleMusicMode()" title="顺序播放">
                <i class="icon icon-repeat"></i>
              </button>
              <span class="cc-music-mid-group">
              <span class="cc-music-play-group">
              <button class="cc-music-ctrl-btn" onclick="musicPrev()" title="上一首"><i class="icon icon-prev"></i></button>
              <button class="cc-music-ctrl-btn" id="cc-music-play-btn" onclick="toggleMusicPlay()" title="播放"><i class="icon icon-play"></i></button>
              <button class="cc-music-ctrl-btn" onclick="musicNext()" title="下一首"><i class="icon icon-next"></i></button>
            </span>
              <span class="cc-music-vol-group">
                <i class="cc-music-vol-icon"></i>
                <input type="range" class="cc-music-vol-slider" id="cc-music-vol-slider" min="0" max="100" value="50" oninput="setMusicVolume(this.value)">
              </span>
            </span>
              <button class="cc-music-ctrl-btn" id="cc-music-plmgr-btn" onclick="toggleMusicPlaylists()" title="歌单管理">
                <i class="icon icon-folder"></i>
              </button>
              <button class="cc-music-ctrl-btn" id="cc-music-list-btn" onclick="toggleMusicPlaylist()" title="歌单">
                <i class="icon icon-list"></i>
              </button>
            </div>
            <div class="cc-music-playlist" id="cc-music-playlist"></div>
            <div class="cc-music-playlists" id="cc-music-playlists"></div>
          </div>
        </div>
        <div class="cc-input-area">
          <div class="cc-input-editor" id="cc-editor" contenteditable="true" data-placeholder="${t("cc_input_placeholder")}" onkeydown="handleCcKey(event)"></div>
          <div class="cc-status-line" id="cc-status-line"></div>
          <div class="cc-send-row">
            <span class="cc-send-hint">Enter发送 · Shift+Enter换行</span>
            <button class="cc-send-btn" onclick="sendCcMsg()">
              <i class="icon icon-send"></i>
            </button>
          </div>
        </div>
      </div>
      <div class="cc-right-panel">
        <div class="cc-header">
          <span class="cc-header-title">CC</span>
          <div class="cc-header-spacer"></div>
          <div class="cc-header-actions">
            <button class="cc-header-btn" onclick="consolidateCcMemory()" title="整理记忆">
              <i class="icon icon-memory-consolidate"></i>
            </button>
            <button class="cc-header-btn" onclick="clearCcContext()" title="清除上下文">
              <i class="icon icon-trash"></i>
            </button>
          </div>
        </div>
        <div class="cc-messages" id="cc-messages"></div>
      </div>
    </div>
    `;
    container.innerHTML = pageHtml;
    container.classList.remove('is-loading-content');
    
    _ccTaskTag = "chat";
  
    // ── 阶段 1：骨架立即显示（同步） ──
    var bubble = document.getElementById("cc-speech-bubble");
    if (bubble) {
      if (!document.getElementById("cc-bubble-name")) {
        var nameEl = document.createElement("div");
        nameEl.id = "cc-bubble-name"; nameEl.className = "cc-bubble-name"; nameEl.textContent = "CC";
        bubble.appendChild(nameEl);
      }
      if (!document.getElementById("cc-bubble-body")) {
        var bodyEl = document.createElement("div");
        bodyEl.id = "cc-bubble-body"; bodyEl.className = "cc-bubble-body";
        bubble.appendChild(bodyEl);
      }
    }
    // 锁定全屏宽度（同步，保证首次布局正确）
    const characterArea = document.querySelector(".cc-character-area");
    if (characterArea) {
      var isFull = window.innerWidth >= window.screen.width - 20;
      var lockW;
      if (isFull) {
        lockW = characterArea.clientWidth;
        try { localStorage.setItem("cc_locked_w", lockW); } catch(e) {}
      } else {
        lockW = parseInt(localStorage.getItem("cc_locked_w"), 10) || characterArea.clientWidth;
      }
      if (lockW > 0) characterArea.style.setProperty("--cc-locked-w", lockW + "px");
    }
    // 设置立即应用（同步）
    _loadCcSettings();
    _applyCcSettings();

    // ── 阶段 2：异步加载历史消息 + 视差（骨架先上屏） ──
    requestAnimationFrame(function() {
      const msgsContainer = document.getElementById("cc-messages");
      if (msgsContainer && _ccChatHistory.length > 0) {
        // 分批渲染历史消息，每批 20 条，避免长列表阻塞主线程
        var batchSize = 20;
        var idx = 0;
        function renderBatch() {
          var end = Math.min(idx + batchSize, _ccChatHistory.length);
          for (; idx < end; idx++) {
            var h = _ccChatHistory[idx];
            appendCcMsgEl(msgsContainer, h.role, h.content, h.time, idx);
          }
          if (idx < _ccChatHistory.length) {
            requestAnimationFrame(renderBatch);
          } else {
            msgsContainer.scrollTop = msgsContainer.scrollHeight;
          }
        }
        renderBatch();
      } else if (msgsContainer) {
        msgsContainer.scrollTop = msgsContainer.scrollHeight;
      }
      setTimeout(function() { document.getElementById("cc-editor")?.focus(); }, 100);
  
      // 视差动画初始化（延迟，不阻塞首帧）
      var bgEl = document.querySelector(".cc-sprite-bg");
      var spEl = document.getElementById("cc-sprite");
      if (bgEl && spEl && characterArea) {
        var curBgX = 0, curBgY = 0, curSpX = 0, curSpY = 0;
        var targetBgX = 0, targetBgY = 0, targetSpX = 0, targetSpY = 0;
        var lastT = performance.now();
        var staticBgShiftY = 0;
        _ccClickCooldown = 0;
        function _recalcBgShift() {
          if (!bgEl.naturalWidth || !bgEl.naturalHeight) return;
          var lockW = parseFloat(getComputedStyle(characterArea).getPropertyValue("--cc-locked-w"));
          if (isNaN(lockW) || lockW <= 0) return;
          var bgParallax = _ccSettings.bgParallax;
          var imgW = lockW + 2 * bgParallax;
          var ratio = bgEl.naturalHeight / bgEl.naturalWidth;
          var imgH = imgW * ratio;
          var baseShift = -bgParallax;
          staticBgShiftY = baseShift - (imgH * _ccSettings.bgShift / 100);
        }
        _ccParallaxFrameFn = function(now) {
          var dt = Math.min(0.1, (now - lastT) / 1000);
          lastT = now;
          var lerp = parseFloat(getComputedStyle(characterArea).getPropertyValue("--cc-lerp")) || 0.5;
          var factor = Math.min(1, lerp * dt * 4);
          curBgX += (targetBgX - curBgX) * factor;
          curBgY += (targetBgY - curBgY) * factor;
          curSpX += (targetSpX - curSpX) * factor;
          curSpY += (targetSpY - curSpY) * factor;
          bgEl.style.transform = "translateX(calc(-50% + " + curBgX + "px)) translateY(" + (staticBgShiftY + curBgY) + "px)";
          var floatPx = 0;
          if (_ccSettings.floatDist > 0 && _ccSettings.floatRate > 0) {
            floatPx = Math.sin(now / 1000 * _ccSettings.floatRate * Math.PI) * _ccSettings.floatDist;
          }
          spEl.style.transform = "translateX(" + curSpX + "px) translateY(" + (curSpY + floatPx) + "px)";
          var ov = document.getElementById("cc-sprite-next");
          if (ov && ov.src) {
            ov.style.transform = "translateX(" + curSpX + "px) translateY(" + (curSpY + floatPx) + "px)";
          }
          _ccParallaxRaf = requestAnimationFrame(_ccParallaxFrameFn);
        }
        _ccParallaxRaf = requestAnimationFrame(_ccParallaxFrameFn);
        var _blinkCache = {};
        var _blinkTimer;
        var overlay = document.getElementById("cc-sprite-next");
        function _scheduleBlink() {
          clearTimeout(_blinkTimer);
          _blinkTimer = setTimeout(function() {
            var mood = spEl.dataset.mood;
            if (!mood || overlay._fadeTimer) { _scheduleBlink(); return; }
            var cached = _blinkCache[mood];
            if (cached === undefined) {
              _blinkCache[mood] = "loading";
              var testBlink = new Image();
              testBlink.onload = function() { _blinkCache[mood] = true; };
              testBlink.onerror = function() { _blinkCache[mood] = false; };
              testBlink.src = "avatars/cc-" + mood + "-blink.png";
            }
            if (_blinkCache[mood] === true) {
              overlay.src = "avatars/cc-" + mood + "-blink.png";
              overlay.style.transition = "opacity 0.08s ease";
              overlay.style.opacity = "1";
              overlay._blinkClear = setTimeout(function() {
                overlay.style.opacity = "0";
                spEl.style.opacity = "1";
                setTimeout(function() { overlay.src = ""; overlay.style.transition = ""; }, 100);
              }, 150);
            }
            _scheduleBlink();
          }, 3000 + Math.random() * 5000);
        }
        _scheduleBlink();
        window.addEventListener("mousemove", function(e) {
          var rx = (e.clientX / window.innerWidth - 0.5) * 2;
          var ry = (e.clientY / window.innerHeight - 0.5) * 2;
          var aspect = window.innerWidth / window.innerHeight;
          var scaleX = aspect >= 1 ? 1 : aspect;
          var scaleY = aspect >= 1 ? 1 / aspect : 1;
          var cs = getComputedStyle(characterArea);
          var bgPx = parseFloat(cs.getPropertyValue("--cc-bg-parallax"));
          var spPx = parseFloat(cs.getPropertyValue("--cc-sp-parallax"));
          targetBgX = -rx * bgPx * scaleX;
          targetBgY = -ry * bgPx * scaleY;
          targetSpX = -rx * spPx * scaleX;
          targetSpY = -ry * spPx * scaleY;
        });
        window.addEventListener("resize", function() { _recalcBgShift(); });
        if (bgEl.complete) _recalcBgShift(); else bgEl.addEventListener("load", _recalcBgShift, { once: true });
        window._ccRecalcBgShift = _recalcBgShift;
      }
    });
  }, 50);
}

// ── CC 画面设置（持久化 + 实时生效） ──
const CC_SETTINGS_KEY = "cc_sprite_settings";
const CC_SETTINGS_DEFAULTS = { scale: 120, spParallax: 20, bgParallax: 30, bgShift: 10, lerp: 0.5, floatDist: 3, floatRate: 0.5, bubbleStay: 3000, moodReturn: 5000 };
let _ccSettings = Object.assign({}, CC_SETTINGS_DEFAULTS);

function _loadCcSettings() {
  try {
    var saved = JSON.parse(localStorage.getItem(CC_SETTINGS_KEY));
    if (saved && typeof saved === "object") {
      _ccSettings = Object.assign({}, CC_SETTINGS_DEFAULTS, saved);
    }
  } catch(e) { _ccSettings = Object.assign({}, CC_SETTINGS_DEFAULTS); }
}

function _saveCcSettings() {
  try { localStorage.setItem(CC_SETTINGS_KEY, JSON.stringify(_ccSettings)); } catch(e) {}
}

function _applyCcSettings() {
  var area = document.querySelector(".cc-character-area");
  if (!area) return;
  area.style.setProperty("--cc-scale", _ccSettings.scale / 100);
  area.style.setProperty("--cc-sp-parallax", _ccSettings.spParallax + "px");
  area.style.setProperty("--cc-bg-parallax", _ccSettings.bgParallax + "px");
  area.style.setProperty("--cc-bg-shift", _ccSettings.bgShift + "%");
  area.style.setProperty("--cc-lerp", _ccSettings.lerp);
  // 同步滑块和数值显示
  _syncCcSlider("cc-range-scale", "cc-val-scale", _ccSettings.scale, "%");
  _syncCcSlider("cc-range-sp-parallax", "cc-val-sp-parallax", _ccSettings.spParallax, "px");
  _syncCcSlider("cc-range-bg-parallax", "cc-val-bg-parallax", _ccSettings.bgParallax, "px");
  _syncCcSlider("cc-range-bg-shift", "cc-val-bg-shift", _ccSettings.bgShift, "%");
  _syncCcSlider("cc-range-lerp", "cc-val-lerp", _ccSettings.lerp, "");
  _syncCcSlider("cc-range-float-dist", "cc-val-float-dist", _ccSettings.floatDist, "px");
  _syncCcSlider("cc-range-float-rate", "cc-val-float-rate", _ccSettings.floatRate, "");
  _syncCcSlider("cc-range-bubble-stay", "cc-val-bubble-stay", _ccSettings.bubbleStay / 1000, "s");
  _syncCcSlider("cc-range-mood-return", "cc-val-mood-return", _ccSettings.moodReturn / 1000, "s");
}

// 预加载所有 mood 立绘，避免首次切换时网络延迟
(function _preloadCcSprites() {
  var moods = ["neutral", "happy", "thinking", "confused", "serious", "shy", "blink"];
  moods.forEach(function(m) {
    var img = new Image();
    img.src = "avatars/cc-" + m + ".png";
  });
})();

function _syncCcSlider(rangeId, valId, value, unit) {
  var r = document.getElementById(rangeId);
  var v = document.getElementById(valId);
  if (r) r.value = value;
  if (v) v.textContent = value + unit;
}

function toggleCcSettings(e) {
  if (e) e.stopPropagation();
  var panel = document.getElementById("cc-settings-panel");
  var btn = document.getElementById("cc-settings-btn");
  if (!panel) return;
  var open = panel.classList.toggle("open");
  if (btn) { if (open) btn.classList.add("active"); else btn.classList.remove("active"); }
}

function updateCcSetting(key, val) {
  var v = parseFloat(val);
  if (key === "bubbleStay" || key === "moodReturn") v = v * 1000;  // 滑块秒 → 内部 ms
  _ccSettings[key] = v;
  _applyCcSettings();
  // 背景上移或背景视差变化时重算
  if (key === "bgShift" || key === "bgParallax") {
    if (window._ccRecalcBgShift) window._ccRecalcBgShift();
  }
  _saveCcSettings();
}

function resetCcSettings() {
  _ccSettings = Object.assign({}, CC_SETTINGS_DEFAULTS);
  _applyCcSettings();
  if (window._ccRecalcBgShift) window._ccRecalcBgShift();
  _saveCcSettings();
}

// 点击面板外关闭（设置面板 + 音乐面板统一处理）
document.addEventListener("click", function(e) {
  // 设置面板
  var sp = document.getElementById("cc-settings-panel");
  var sb = document.getElementById("cc-settings-btn");
  if (sp && sp.classList.contains("open") && !sp.contains(e.target) && e.target !== sb && (!sb || !sb.contains(e.target))) {
    sp.classList.remove("open");
    if (sb) sb.classList.remove("active");
  }
  // 音乐面板
  var mp = document.getElementById("cc-music-panel");
  var mb = document.getElementById("cc-music-btn");
  if (mp && mp.classList.contains("open") && !mp.contains(e.target) && e.target !== mb && (!mb || !mb.contains(e.target))) {
    mp.classList.remove("open");
    if (mb) mb.classList.remove("active");
  }
});

function appendCcMsgEl(container, role, text, time, index) {
  const row = document.createElement("div");
  row.className = "cc-msg-row cc-msg-" + role;
  if (index !== undefined) row.setAttribute("data-cc-index", index);

  const avatar = document.createElement("img");
  avatar.className = "cc-msg-avatar";
  avatar.loading = "lazy";
  avatar.decoding = "async";
  avatar.src = role === "user" ? avatarProxyUrl("private", selfId, 100) : "avatars/cc.jpg";
  avatar.onerror = function() { this.style.display = "none"; };

  const body = document.createElement("div");
  body.className = "cc-msg-body";

  const meta = document.createElement("div");
  meta.className = "cc-msg-meta";

  const name = document.createElement("span");
  name.className = "cc-msg-name";
  name.textContent = role === "user" ? "我" : "CC";

  const timeEl = document.createElement("span");
  timeEl.className = "cc-msg-time";
  if (time) {
    var d = new Date(time * 1000);
    timeEl.textContent = d.getHours().toString().padStart(2, "0") + ":" + d.getMinutes().toString().padStart(2, "0");
  }

  meta.appendChild(name);
  meta.appendChild(timeEl);

  const bubble = document.createElement("div");
  bubble.className = "cc-msg-bubble";
  bubble.textContent = text;
  bubble.style.whiteSpace = "pre-wrap";

  // 右键菜单
  bubble.addEventListener("contextmenu", function(e) {
    e.preventDefault();
    showCcContextMenu(e.clientX, e.clientY, text);
  });

  body.appendChild(meta);
  body.appendChild(bubble);
  row.appendChild(avatar);
  row.appendChild(body);

  // 用户消息：撤回按钮（放在 body 之后，视觉上在消息最左边）
  if (role === "user" && index !== undefined) {
    var recallBtn = document.createElement("button");
    recallBtn.className = "cc-msg-recall";
    recallBtn.title = "撤回到此消息";
    var recallIcon = document.createElement("span");
    recallIcon.className = "cc-recall-icon";
    recallBtn.appendChild(recallIcon);
    recallBtn.onclick = function(e) {
      e.stopPropagation();
      recallCcMessage(index);
    };
    row.appendChild(recallBtn);
  }

  container.appendChild(row);
  return bubble;
}

// ========== 任务 Tag ==========
let _ccTaskTag = "chat";

function selectCcMode(tag, e) {
  if (e) { e.stopPropagation(); }
  _ccTaskTag = "chat";
  var editor = document.getElementById("cc-editor");
  if (editor) editor.setAttribute("data-placeholder", "和 CC 聊天…");
}

function _restoreCcTaskTag() {
  selectCcMode("chat");
}

function handleCcKey(e) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendCcMsg();
  }
}

async function sendCcMsg() {
  const editor = document.getElementById("cc-editor");
  if (!editor) return;
  const clone = editor.cloneNode(true);
  clone.querySelectorAll("br").forEach(br => br.replaceWith("\n"));
  clone.querySelectorAll("div").forEach(div => {
    if (div.previousSibling && div.previousSibling.nodeType !== 3) {
      div.prepend(document.createTextNode("\n"));
    }
  });
  const text = clone.innerText.replace(/\n{3,}/g, "\n\n").replace(/^[ \t]+|[ \t]+$/g, "");
  if (!text) return;

  // 服务商检查：无可用服务商时拦截，不进入聊天
  if (!aiConfig || !aiConfig.providers || !aiConfig.providers.some(function(p) { return p.api_key_set; })) {
    showToast("AI 服务未配置，请先到设置 → AI 服务中添加服务商");
    return;
  }

  editor.textContent = "";

  const container = document.getElementById("cc-messages");
  // 清除上一次的对话框（如果有的话）
  var prevBubble = document.getElementById("cc-speech-bubble");
  var bodyEl = document.getElementById("cc-bubble-body");
  if (prevBubble) { prevBubble.classList.remove("visible"); prevBubble.style.opacity = ""; prevBubble.style.transition = ""; clearTimeout(prevBubble._bubbleStayTimer); }
  // 重置立绘抖动标记
  var sprite = document.getElementById("cc-sprite");
  var stack = sprite && sprite.parentNode;
  if (stack) { stack._shakenForThisMsg = false; }
  var userMsgIndex = _ccChatHistory.length;
  appendCcMsgEl(container, "user", text, Math.floor(Date.now() / 1000), userMsgIndex);
  _ccChatHistory.push({ role: "user", content: text, time: Math.floor(Date.now() / 1000) });
  _saveCcHistory();
  var assistantMsgIndex = userMsgIndex + 1;

  // 延迟创建 AI 消息：先插入思考中占位，等首个 chunk 到达时替换
  var aiEl = null;
  var _firstChunk = true;
  var _pendingMood = null;
  var _pendingMoodSource = null;
  var _ccCleanResponse = null;
  var _myGen = _ccPageGen;  // 记录当前页面代际，防止切页后回调操作旧 DOM
  var thinkingEl = appendCcMsgEl(container, "assistant", "", undefined, assistantMsgIndex);
  thinkingEl.innerHTML = '<span class="cc-dot-pulse"><span>.</span><span>.</span><span>.</span></span>';
  var thinkingRow = thinkingEl.closest(".cc-msg-row");
  if (thinkingRow) {
    thinkingRow.classList.add("cc-thinking");
    thinkingRow.style.display = "none";  // 1 秒内不显示
  }
  var _statusTimer = null;
  var _statusText = "";
  _statusTimer = setTimeout(function() {
    if (thinkingRow && _ccPageGen === _myGen) {
      thinkingRow.style.display = "";
      if (_statusText) {
        thinkingEl.textContent = _statusText;
        thinkingEl.classList.add("cc-thinking-text");
      }
    }
  }, 1000);
  setCcMood("thinking");
  container.scrollTop = container.scrollHeight;

  if (!aiConfig || aiConfig.cc_upload_count == null) {
    console.error("[CC] aiConfig 未加载");
    if (thinkingRow) { thinkingRow.remove(); thinkingRow = null; }
    thinkingEl = null;
    showToast("AI配置未加载，请刷新页面");
    return;
  }

  const ctxCount = aiConfig.cc_upload_count ?? 20;

  const hist = _ccChatHistory.slice(0, -1);  // 不含刚发的这条
  // 状态提示
  showCcStatus("");
  // 对话框提前显示三点加载动画，等正文到后替换
  var bubble = document.getElementById("cc-speech-bubble");
  var bubbleBody = document.getElementById("cc-bubble-body");
  if (bubble && bubbleBody) {
    bubble.style.opacity = "";
    bubble.style.transition = "";
    clearTimeout(bubble._bubbleStayTimer);
    bubble.classList.add("visible");
    bubbleBody.innerHTML = '<span class="cc-dot-pulse"><span>.</span><span>.</span><span>.</span></span>';
  }
  // 创建 AbortController，供撤回功能取消请求
  _ccAbortController = new AbortController();
  streamAI(
    "/api/ai/cc-chat",
    {
      message: text,
      history: hist.slice(-ctxCount),
      task_tag: "chat",
    },
    (chunk) => {
      if (_ccAbortController && _ccAbortController.signal.aborted) return;
      if (_ccPageGen !== _myGen) {
        console.warn("[CC] 页面已切换（gen", _myGen, "→", _ccPageGen, "），丢弃 chunk");
        return;
      }
      const DEBUG_PREFIX = "\x00_debug\x00";
      // 状态透传事件：更新 thinking 气泡文本
      if (chunk.startsWith('{"_status"')) {
        try {
          var status = JSON.parse(chunk);
          _statusText = status.text;
          if (thinkingEl && thinkingRow && thinkingRow.style.display !== "none") {
            thinkingEl.textContent = _statusText;
            thinkingEl.classList.add("cc-thinking-text");
          }
        } catch(e) {}
        return;
      }
      if (chunk.startsWith(DEBUG_PREFIX)) {
        try {
          var dbg = JSON.parse(chunk.slice(DEBUG_PREFIX.length));
          if (dbg.mood) {
            _pendingMood = dbg.mood;
            _pendingMoodSource = dbg.mood_source || "unknown";
          }
        } catch(e) { console.error("[CC-DEBUG] _debug parse error:", e); }
        return;
      }
      // 接收后端剥离后的干净回复（不含 FILE 标记块）
      if (chunk.startsWith('{"_cc_clean_response"')) {
        try {
          var cr = JSON.parse(chunk);
          _ccCleanResponse = cr._cc_clean_response;
        } catch(e) { console.error("[CC] _cc_clean_response parse error:", e); }
        return;
      }
      // 安全网：剥离任何残留的 _status JSON（防止 SSE 分拣失效）
      var cleaned = chunk.replace(/\{"_status"\s*:\s*"[^"]*"\s*,\s*"text"\s*:\s*"[^"]*"\s*\}/g, '');
      if (!cleaned) return;
      if (_firstChunk) {
        _firstChunk = false;
        clearTimeout(_statusTimer);
        _statusTimer = null;
        // 移除思考中占位（整行，不仅仅是 bubble）
        if (thinkingRow) { thinkingRow.remove(); thinkingRow = null; }
        thinkingEl = null;
        if (_pendingMood) { setCcMood(_pendingMood, "debug:" + (_pendingMoodSource || "unknown")); _pendingMood = null; _pendingMoodSource = null; }
        aiEl = appendCcMsgEl(container, "assistant", "", undefined, assistantMsgIndex);
        aiEl.classList.add("streaming");
      }
      aiEl.textContent += cleaned;
      container.scrollTop = container.scrollHeight;
      // 同步到角色下方对话框
      var bubble = document.getElementById("cc-speech-bubble");
      var body = document.getElementById("cc-bubble-body");
      if (bubble && body) {
        bubble.style.opacity = "";
        bubble.style.transition = "";
        clearTimeout(bubble._bubbleStayTimer);
        bubble.classList.add("visible");
        body.textContent = "「" + aiEl.textContent + "」";
        // 立绘抖动反馈（每条消息只跳一次）
        var sprite = document.getElementById("cc-sprite");
        var stack = sprite && sprite.parentNode;
        if (stack && !stack._shakenForThisMsg) {
          stack._shakenForThisMsg = true;
          stack.classList.remove("shake");
          void stack.offsetWidth;
          stack.classList.add("shake");
          stack.addEventListener("animationend", function() {
            stack.classList.remove("shake");
          }, { once: true });
        }
      } else {
        if (!bubble || !body) { console.error("[CC-BUBBLE] 流式chunk找不到元素 — bubble:", !!bubble, "body:", !!body); }
      }
    },
    () => {
      if (_ccAbortController && _ccAbortController.signal.aborted) return;
      if (_ccPageGen !== _myGen) { console.warn("[CC] 页面已切换，跳过 onDone"); return; }
      if (!aiEl) return;
      aiEl.classList.remove("streaming");
      // 安全网：剥离残留 _status JSON（兜底）
      aiEl.textContent = aiEl.textContent.replace(/\{"_status"\s*:\s*"[^"]*"\s*,\s*"text"\s*:\s*"[^"]*"\s*\}/g, '');
      // 用后端剥离后的干净回复替换（去除 FILE 标记块等指令）
      if (_ccCleanResponse) {
        aiEl.textContent = _ccCleanResponse;
        var body = document.getElementById("cc-bubble-body");
        if (body) { body.textContent = "「" + _ccCleanResponse + "」"; }
      }
      // 回复完成后停留 bubbleStay ms 再渐隐对话框
      var bubble = document.getElementById("cc-speech-bubble");
      if (bubble) {
        clearTimeout(bubble._bubbleStayTimer);
        bubble._bubbleStayTimer = setTimeout(function() {
          bubble.style.transition = "opacity 0.5s ease";
          bubble.style.opacity = "0";
        }, _ccSettings.bubbleStay);
      }
      // 立绘恢复：与气泡同起点，打字完成后停留 moodReturn ms 再切回 neutral
      var _sprite = document.getElementById("cc-sprite");
      if (_sprite && _sprite.dataset.mood !== "neutral") {
        clearTimeout(_sprite._moodTimer);
        _sprite._moodTimer = setTimeout(function() { setCcMood("neutral"); }, _ccSettings.moodReturn);
      }
      const assistantMsg = { role: "assistant", content: aiEl.textContent, time: Math.floor(Date.now() / 1000) };
      _ccChatHistory.push(assistantMsg);
      _saveCcHistory();
      // CC 通知：页面不可见或不在 CC 页面时弹出系统通知
      if (aiEl && aiEl.textContent) {
        showCcNotif(cleanPreview(aiEl.textContent));
      }
      hideCcStatus();
      // 自动检查记忆整理阈值
      const threshold = aiConfig.cc_trigger_threshold ?? 20;
      if (_ccChatHistory.length >= threshold) {
        console.error("[CC] 达到阈值，自动触发记忆整理 len=", _ccChatHistory.length, "threshold=", threshold);
        consolidateCcMemory();
      }
    },
    (err, errorCode) => {
      if (_ccAbortController && _ccAbortController.signal.aborted) return;
      if (_ccPageGen !== _myGen) { console.warn("[CC] 页面已切换，跳过 onError"); return; }
      if (thinkingRow) { thinkingRow.remove(); thinkingRow = null; }
      thinkingEl = null;
      if (!aiEl) {
        aiEl = appendCcMsgEl(container, "assistant", "", undefined, assistantMsgIndex);
      }
      aiEl.classList.remove("streaming");
      aiEl.classList.add("error");
      var msg = handleAIError(err, errorCode);
      aiEl.textContent = "❌ " + msg;
      // 同步错误到对话框
      var errBubble = document.getElementById("cc-speech-bubble");
      var errBody = document.getElementById("cc-bubble-body");
      if (errBubble && errBody) {
        errBubble.classList.add("visible");
        errBody.textContent = "❌ " + msg;
      }
      _ccChatHistory.push({ role: "assistant", content: "❌ " + msg, time: Math.floor(Date.now() / 1000) });
      _saveCcHistory();
    }
  );
}

let _ccContextMenu = null;
function showCcContextMenu(x, y, text) {
  if (_ccContextMenu) _ccContextMenu.remove();
  _ccContextMenu = document.createElement("div");
  _ccContextMenu.className = "cc-ctx-menu";
  _ccContextMenu.style.cssText = "position:fixed;left:" + x + "px;top:" + y + "px;z-index:10001;";
  _ccContextMenu.innerHTML = '<div class="ctx-item" id="cc-ctx-copy">' + t("copy") + '</div><div class="ctx-item" id="cc-ctx-reply">' + t("reply") + '</div>';
  _ccContextMenu.querySelector("#cc-ctx-copy").onclick = function() {
    navigator.clipboard.writeText(text).then(function() { showToast(t("copied")); });
    _ccContextMenu.remove(); _ccContextMenu = null;
  };
  _ccContextMenu.querySelector("#cc-ctx-reply").onclick = function() {
    var ed = document.getElementById("cc-editor");
    if (ed) { ed.textContent = ""; ed.focus(); }
    _ccContextMenu.remove(); _ccContextMenu = null;
  };
  document.body.appendChild(_ccContextMenu);
  document.addEventListener("click", function _close() {
    if (_ccContextMenu) _ccContextMenu.remove();
    _ccContextMenu = null;
    document.removeEventListener("click", _close);
  }, { once: true });
}

function setCcMood(mood, text) {
  const sprite = document.getElementById("cc-sprite");
  const overlay = document.getElementById("cc-sprite-next");
  const indicator = document.getElementById("cc-mood-text");
  if (!sprite || !overlay) return;
  const validMoods = ["neutral", "happy", "thinking", "confused", "serious", "shy"];
  if (!validMoods.includes(mood)) return;
  if (mood === sprite.dataset.mood) return;
  // 取消进行中的过渡和自动切回定时器
  clearTimeout(overlay._fadeTimer);
  clearTimeout(sprite._moodTimer);
  clearTimeout(overlay._blinkClear);
  // 无叠化：直接切图
  overlay.style.transition = "none";
  sprite.style.transition = "none";
  overlay.style.opacity = "0";
  overlay.removeAttribute("src");
  sprite.dataset.mood = mood;
  sprite.src = "avatars/cc-" + mood + ".png";
}

// 点击角色互动
var _ccLastReactionIdx = -1;
document.addEventListener("click", function(e) {
  if (!e.target.closest("#cc-sprite")) return;
  var now = Date.now();
  if (_ccClickCooldown && now - _ccClickCooldown < 1000) return;
  _ccClickCooldown = now;
  const reactions = [
    { mood: "happy", text: "嗯？怎么啦？" },
    { mood: "shy", text: "诶嘿……" },
    { mood: "happy", text: "我在听哦～" },
    { mood: "thinking", text: "嗯……想说什么呢？" },
    { mood: "neutral", text: "（耳朵动了一下）" },
  ];
  var idx;
  do { idx = Math.floor(Math.random() * reactions.length); } while (idx === _ccLastReactionIdx && reactions.length > 1);
  _ccLastReactionIdx = idx;
  const r = reactions[idx];
  setCcMood(r.mood);
  // 立绘抖动反馈
  var sprite = document.getElementById("cc-sprite");
  var stack = sprite && sprite.parentNode;
  if (stack && stack.classList.contains("cc-sprite-stack")) {
    stack.classList.remove("shake");
    void stack.offsetWidth;
    stack.classList.add("shake");
  }
  // 用对话框逐字显示互动文字
  var bubble = document.getElementById("cc-speech-bubble");
  var body = document.getElementById("cc-bubble-body");
  if (bubble && body) {
    bubble.style.opacity = "";
    bubble.style.transition = "";
    clearTimeout(bubble._bubbleStayTimer);
    bubble.classList.add("visible");
    var fullText = "「" + r.text + "」";
    var idx = 0;
    body.textContent = "";
    clearInterval(body._typeInterval);
    body._typeInterval = setInterval(function() {
      body.textContent += fullText.charAt(idx);
      idx++;
      if (idx >= fullText.length) {
        clearInterval(body._typeInterval);
        bubble._bubbleStayTimer = setTimeout(function() {
          bubble.style.transition = "opacity 0.5s ease";
          bubble.style.opacity = "0";
        }, _ccSettings.bubbleStay);
        var _sprite2 = document.getElementById("cc-sprite");
        if (_sprite2 && _sprite2.dataset.mood !== "neutral") {
          clearTimeout(_sprite2._moodTimer);
          _sprite2._moodTimer = setTimeout(function() {
            setCcMood("neutral");
          }, _ccSettings.moodReturn);
        }
      }
    }, 50);
  }
});

// 撤回 CC 消息：取消当前请求，删除从 index 开始的所有消息，将内容复制到输入框
async function recallCcMessage(index) {
  // 1. 取消当前正在进行的请求
  if (_ccAbortController) {
    _ccAbortController.abort();
  }
  // 递增页面代际，丢弃所有 pending 回调
  _ccPageGen++;

  // 2. 获取被撤回消息的内容
  var recalledText = "";
  if (index >= 0 && index < _ccChatHistory.length) {
    recalledText = _ccChatHistory[index].content || "";
  }

  // 3. 删除从 index 开始的历史记录
  _ccChatHistory.splice(index);
  _saveCcHistory();
  fetch("/api/ai/cc-chat/sync-context", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ history: _ccChatHistory })
  }).catch(function(e) {
    console.warn("同步后端 CC 上下文失败", e);
  });

  // 4. 删除对应 DOM 元素
  var container = document.getElementById("cc-messages");
  if (container) {
    var rows = container.querySelectorAll(".cc-msg-row[data-cc-index]");
    for (var i = rows.length - 1; i >= 0; i--) {
      var idx = parseInt(rows[i].getAttribute("data-cc-index"), 10);
      if (idx >= index) rows[i].remove();
    }
    container.scrollTop = container.scrollHeight;
  }

  // 5. 清除对话框和立绘状态
  var bubble = document.getElementById("cc-speech-bubble");
  if (bubble) {
    clearTimeout(bubble._bubbleStayTimer);
    bubble.style.transition = "opacity 0.3s ease";
    bubble.style.opacity = "0";
  }
  setCcMood("neutral");
  hideCcStatus();

  // 6. 将撤回消息内容复制到输入框
  if (recalledText) {
    var editor = document.getElementById("cc-editor");
    if (editor) {
      editor.textContent = recalledText;
      editor.focus();
      // 光标移到末尾
      var range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }
  showToast("已撤回到消息 #" + (index + 1));
}

function clearCcContext() {
  if (!confirm("确定清除 CC 对话上下文？")) return;
  _ccChatHistory = [];
  _saveCcHistory();
  fetch("/api/ai/cc-chat/clear-context", { method: "POST" }).catch(function(e) {
    console.warn("清空后端 CC 上下文失败", e);
  });
  const container = document.getElementById("cc-messages");
  if (container) container.innerHTML = "";
  showToast("上下文已清除");
}

async function consolidateCcMemory() {
  if (!_ccChatHistory.length) {
    showToast("暂无对话内容可整理");
    return;
  }
  _enqueueAiTask("cc-consolidate", "整理 CC 记忆", async () => {
    try {
      const resp = await fetch("/api/ai/cc-chat/consolidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history: _ccChatHistory }),
      });
      const data = await resp.json();
      showToast(data.data?.triggered ? "记忆已更新" : "整理完成");
      updateTask("cc-consolidate", "completed", "CC 记忆整理完成");
      setTimeout(function() { removeTask("cc-consolidate"); }, 3000);
    } catch (e) {
      showToast("整理失败");
      updateTask("cc-consolidate", "failed", "整理失败");
      setTimeout(function() { removeTask("cc-consolidate"); }, 5000);
    }
  });
}

// ========== AI 任务系统 ==========
var _aiTasks = {};
var _taskPanelVisible = false;
var _taskPanelCloser = null;

function pushTask(id, label, detail) {
  _aiTasks[id] = { id: id, label: label, detail: detail, status: "running", time: Date.now() };
  _updateTaskUI();
}

function updateTask(id, status, detail) {
  if (_aiTasks[id]) {
    _aiTasks[id].status = status;
    _aiTasks[id].detail = detail;
    _updateTaskUI();
  }
}

function removeTask(id) {
  delete _aiTasks[id];
  _updateTaskUI();
}

function _updateTaskUI() {
  var dot = document.getElementById("nav-tasks-dot");
  var panel = document.getElementById("task-panel");
  var active = Object.values(_aiTasks).filter(function(t) { return t.status === "running" || t.status === "queued"; });
  // 小红点
  if (dot) dot.style.display = active.length ? "" : "none";
  // 任务面板
  if (!panel || !_taskPanelVisible) return;
  var list = document.getElementById("task-list");
  if (!list) return;
  var tasks = Object.values(_aiTasks);
  if (!tasks.length) {
    list.innerHTML = '<div class="task-empty">暂无任务</div>';
    return;
  }
  list.innerHTML = tasks.map(function(t) {
    var icon = t.status === "queued" ? "⏸" : t.status === "running" ? "⏳" : t.status === "completed" ? "✓" : t.status === "failed" ? "✕" : "○";
    var cls = "task-item task-" + t.status;
    return '<div class="' + cls + '"><span class="task-icon">' + icon + '</span><span class="task-label">' + t.label + '</span><span class="task-detail">' + t.detail + '</span></div>';
  }).join("");
}

// ========== AI 任务队列 ==========
var _aiTaskQueue = [];
var _aiTaskRunning = false;

function _enqueueAiTask(id, label, executor) {
  pushTask(id, label, "排队中…");
  return new Promise(function(resolve) {
    var task = { id: id, label: label, executor: executor, resolve: resolve };
    if (!_aiTaskRunning) {
      _aiTaskRunning = true;
      _runAiTask(task);
    } else {
      _aiTaskQueue.push(task);
      updateTask(id, "queued", "等待前序任务完成…");
    }
  });
}

async function _runAiTask(task) {
  updateTask(task.id, "running", "执行中…");
  try {
    await task.executor();
  } catch (e) {
    // executor 内部已处理错误
  } finally {
    task.resolve();
    _aiTaskRunning = false;
    if (_aiTaskQueue.length) {
      var next = _aiTaskQueue.shift();
      _aiTaskRunning = true;
      _runAiTask(next);
    }
  }
}

function toggleTaskPanel(e) {
  // 阻止导航栏 click handler 处理此按钮
  if (e) e.stopPropagation();
  var panel = document.getElementById("task-panel");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "task-panel";
    panel.className = "task-panel";
    panel.innerHTML = '<div class="task-panel-header">AI 任务</div><div id="task-list" class="task-list"></div>';
    document.body.appendChild(panel);
  }
  // 如果已显示则关闭
  if (_taskPanelVisible) {
    _taskPanelVisible = false;
    panel.classList.remove("visible");
    return;
  }
  // 打开
  _taskPanelVisible = true;
  _updateTaskUI();
  var btn = document.getElementById("nav-tasks-btn");
  if (btn) {
    var rect = btn.getBoundingClientRect();
    // 面板出现在按钮右侧，底部对齐按钮
    panel.style.top = "auto";
    panel.style.bottom = (window.innerHeight - rect.bottom) + "px";
    panel.style.left = (rect.right + 8) + "px";
    panel.style.right = "auto";
    panel.style.maxHeight = Math.min(360, window.innerHeight - 16) + "px";
  }
  panel.classList.add("visible");
  // 点击外部关闭（延迟绑定，避免当前点击立即触发关闭）
  setTimeout(function() {
    _taskPanelCloser = function(ev) {
      if (!panel.contains(ev.target) && ev.target !== btn && !btn.contains(ev.target)) {
        _taskPanelVisible = false;
        panel.classList.remove("visible");
        document.removeEventListener("click", _taskPanelCloser);
        _taskPanelCloser = null;
      }
    };
    document.addEventListener("click", _taskPanelCloser);
  }, 0);
}

// ========== 轻量状态提示 ==========
var _ccStatusTimer = null;
var _ccParallaxRaf = null;
function showCcStatus(msg) {
  var el = document.getElementById("cc-status-line");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("visible");
  clearTimeout(_ccStatusTimer);
}

function hideCcStatus() {
  var el = document.getElementById("cc-status-line");
  if (!el) return;
  _ccStatusTimer = setTimeout(function() {
    el.classList.remove("visible");
  }, 800);
}

// CC 系统通知：复用会话通知逻辑，CC 页面不可见时弹出
function showCcNotif(preview) {
  if (!notifySettings.popup) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  var ccPage = document.getElementById("page-cc-chat");
  if (document.visibilityState === "visible" && ccPage && ccPage.style.display !== "none") return;
  try {
    const body = preview.length > 60 ? preview.slice(0, 60) + "\u2026" : preview;
    const n = new Notification("CC", { body: body, icon: "avatars/cc.jpg" });
    n.onclick = function(e) {
      e.preventDefault();
      window.focus();
      showAgentChatPage();
      n.close();
    };
  } catch (e) {}
}
