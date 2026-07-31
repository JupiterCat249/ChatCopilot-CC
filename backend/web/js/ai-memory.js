// ai-memory.js — split from ai.js

const TIMEZONE_OPTIONS = [
  ["Pacific/Kwajalein", "UTC-12 国际日期变更线西"],
  ["Pacific/Midway", "UTC-11 中途岛"],
  ["Pacific/Honolulu", "UTC-10 夏威夷"],
  ["America/Anchorage", "UTC-9 阿拉斯加"],
  ["America/Los_Angeles", "UTC-8 太平洋时间（洛杉矶）"],
  ["America/Denver", "UTC-7 山地时间（丹佛）"],
  ["America/Chicago", "UTC-6 中部时间（芝加哥）"],
  ["America/New_York", "UTC-5 东部时间（纽约）"],
  ["America/Halifax", "UTC-4 大西洋时间"],
  ["America/Sao_Paulo", "UTC-3 巴西时间"],
  ["Atlantic/South_Georgia", "UTC-2 南乔治亚"],
  ["Atlantic/Azores", "UTC-1 亚速尔"],
  ["Europe/London", "UTC+0 伦敦"],
  ["Europe/Paris", "UTC+1 巴黎/柏林"],
  ["Europe/Athens", "UTC+2 开罗/雅典"],
  ["Europe/Moscow", "UTC+3 莫斯科"],
  ["Asia/Dubai", "UTC+4 迪拜"],
  ["Asia/Karachi", "UTC+5 伊斯兰堡"],
  ["Asia/Kolkata", "UTC+5:30 印度"],
  ["Asia/Dhaka", "UTC+6 达卡"],
  ["Asia/Bangkok", "UTC+7 曼谷/雅加达"],
  ["Asia/Shanghai", "UTC+8 北京/上海/香港"],
  ["Asia/Tokyo", "UTC+9 东京/首尔"],
  ["Australia/Sydney", "UTC+10 悉尼"],
  ["Pacific/Guadalcanal", "UTC+11 所罗门"],
  ["Pacific/Auckland", "UTC+12 奥克兰"],
  ["Pacific/Apia", "UTC+13 萨摩亚"],
];

function timezoneSelectHtml(selected, inputId) {
  const opts = TIMEZONE_OPTIONS.map(([val, label]) =>
    `<option value="${val}"${val === selected ? " selected" : ""}>${label}</option>`
  ).join("");
  return `<select id="${inputId}" onchange="autoSaveUserMemory()">${opts}</select>`;
}

function timezoneContactSelectHtml(selected, inputId, convKey) {
  const opts = TIMEZONE_OPTIONS.map(([val, label]) =>
    `<option value="${val}"${val === selected ? " selected" : ""}>${label}</option>`
  ).join("");
  return `<select id="${inputId}" onchange="autoSaveContactPerm('${convKey}')">${opts}</select>`;
}

function showMemoryPage() {
  console.log("[Memory] showMemoryPage: start");
  hideAllPages();
  const pageContent = document.getElementById("page-content");
  pageContent.style.display = "flex";

  let container = document.getElementById("page-memory");
  if (container) {
      console.log("[Memory] showMemoryPage: container already exists, showing sub page.");
      container.style.display = "";
      return;
  }
  
  console.log("[Memory] showMemoryPage: creating container.");
  container = document.createElement("div");
  container.id = "page-memory";
  container.setAttribute("data-page", "memory");
  container.innerHTML = `
    <div class="memory-page">
      <div class="memory-inner">
        <div class="memory-header-row">
          <h2>${t("ai_memory")}</h2>
        </div>
        <div class="memory-tabs">
          <button class="memory-tab active" data-tab="user" onclick="switchMemoryTab('user')">${t("user_memory")}</button>
          <button class="memory-tab" data-tab="contact" onclick="switchMemoryTab('contact')">${t("contact_memory")}</button>
          <button class="memory-tab" data-tab="knowledge" onclick="switchMemoryTab('knowledge')">知识卡片</button>
        </div>
        <div class="memory-dual-panel">
          <div class="memory-sidebar" id="memory-sidebar"></div>
          <div class="memory-divider"></div>
          <div class="memory-main" id="memory-main"></div>
        </div>
      </div>
    </div>`;
  pageContent.appendChild(container);
  console.log("[Memory] showMemoryPage: container created, calling loadMemoryTab('user').");
  loadMemoryTab("user");
}

function switchMemoryTab(tab) {
  document.querySelectorAll(".memory-tab").forEach((t2) => t2.classList.toggle("active", t2.dataset.tab === tab));
  loadMemoryTab(tab);
}

async function loadMemoryTab(tab) {
  console.log(`[Memory] loadMemoryTab: start for tab '${tab}'`);
  console.log("[Memory] loadMemoryTab: searching for #memory-sidebar and #memory-main.");
  const sidebar = document.getElementById("memory-sidebar");
  const main = document.getElementById("memory-main");
  if (!sidebar || !main) {
    console.error("[Memory] loadMemoryTab: CRITICAL - #memory-sidebar or #memory-main not found in DOM.");
    return;
  }
  sidebar.classList.add('is-loading-content');
  sidebar.innerHTML = '<div class="loading-spinner loading-sm"></div>';
  main.classList.add('is-loading-content');
  main.innerHTML = '<div class="loading-spinner loading-sm"></div>';
  if (tab === "user") return loadUserMemoryTab(sidebar, main);
  else if (tab === "contact") return loadContactMemoryTab(sidebar, main);
  else if (tab === "knowledge") return loadKnowledgeTab(sidebar, main);
}

async function loadUserMemoryTab(sidebar, main) {
  // 保存当前滚动位置
  const scrollTop = main.scrollTop;
  try {
    const resp = await apiGet("/api/ai/user-memory");
    const u = resp.data || {};
    const perm = u.permanent || {};
    const speechSamples = u.speech_samples || (u.dynamic && u.dynamic.speech_samples) || [];

    // 左栏：用户标识 + 说明
    sidebar.innerHTML = `
      <div class="memory-sidebar-section">
        <div class="memory-sidebar-header">${t("you")}</div>
        <div class="memory-sidebar-desc">${t("user_memory_global")}</div>
      </div>
    `;

    // 右栏：始终显示编辑表单（基础信息 + 语言样本）
    const sampleLimit = (window.aiConfig && Number(window.aiConfig.speech_samples_limit)) || 20;
    main.innerHTML = `
      <div class="memory-card">
        <div class="memory-subsection">
          <div class="memory-sub-title">${t("perm_memory")}</div>
          <div class="memory-edit-form compact">
            <label>常用称呼</label>
            <input id="ue-nicknames" value="${esc(perm.nicknames || perm.name || "")}" placeholder="逗号分隔" onblur="autoSaveUserMemory()">
            <label>${t("background")}</label>
            <textarea id="ue-bg" rows="2" placeholder="${t("bg_hint")}" onblur="autoSaveUserMemory()">${esc(perm.background || "")}</textarea>
            <label>${t("goals")}</label>
            <textarea id="ue-goals" rows="2" placeholder="${t("goals_hint")}" onblur="autoSaveUserMemory()">${esc((perm.goals || []).join("; "))}</textarea>
            <label>${t("preferences")}</label>
            <textarea id="ue-prefs" rows="2" placeholder="${t("prefs_hint")}" onblur="autoSaveUserMemory()">${esc((perm.preferences || []).join("; "))}</textarea>
            <label>时区</label>
            ${timezoneSelectHtml(perm.timezone || 'Asia/Shanghai', 'ue-timezone')}
          </div>
        </div>
      </div>
      <!-- 个人知识卡片区域 -->
      <div class="memory-card">
        <div class="memory-card-header">
          <span class="memory-name">知识卡片</span>
          <button class="memory-edit-btn" onclick="knowledgeShowUserCreateForm(document.getElementById('user-knowledge-cards'))">+ 新建</button>
        </div>
        <div id="user-knowledge-cards"></div>
      </div>
      <!-- 语言样本区域 -->
      <div class="memory-card">
        <div class="memory-card-header">
          <span class="memory-name">语言样本</span>
          <span class="memory-sub-desc">— 你的真实说话原文，AI 用来模仿语气；最多保留 ${sampleLimit} 条，超出后会自动淘汰较早样本</span>
          <button class="memory-edit-btn" onclick="addSpeechSample()">+ 添加</button>
        </div>
        <div id="speech-samples-container">
          ${renderSpeechSamplesHtml(speechSamples)}
        </div>
      </div>
    `;
    sidebar.classList.remove('is-loading-content');
    main.classList.remove('is-loading-content');
    main.scrollTop = scrollTop;
    // 异步加载知识卡片
    knowledgeRenderUserCards(document.getElementById("user-knowledge-cards"));
  } catch (e) {
    main.innerHTML = '<div class="memory-empty">' + t("load_failed") + "</div>";
    sidebar.classList.remove('is-loading-content');
    main.classList.remove('is-loading-content');
  }
}

async function autoSaveUserMemory() {
  try {
    const nickEl = document.getElementById("ue-nicknames");
    const bgEl = document.getElementById("ue-bg");
    const goalsEl = document.getElementById("ue-goals");
    const prefsEl = document.getElementById("ue-prefs");
    const tzEl = document.getElementById("ue-timezone");
    if (!nickEl || !bgEl || !goalsEl || !prefsEl) {
      console.warn("[autoSaveUserMemory] 表单元素未找到，跳过保存");
      return;
    }
    const goals = goalsEl.value.split(";").map((s) => s.trim()).filter(Boolean);
    const prefs = prefsEl.value.split(";").map((s) => s.trim()).filter(Boolean);
    // 收集语言样本
    const samplesContainer = document.getElementById("speech-samples-container");
    const samples = [];
    if (samplesContainer) {
      const items = samplesContainer.querySelectorAll(".speech-sample-item");
      items.forEach((item) => {
        const textEl = item.querySelector(".ss-text");
        const tagsEl = item.querySelector(".ss-tags");
        const text = textEl ? (textEl.value?.trim() || "") : (item.dataset.text || "").trim();
        const rawTags = tagsEl ? (tagsEl.value || "") : (item.dataset.tags || "");
        if (text) {
          samples.push({
            text,
            tags: rawTags.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
          });
        }
      });
    }
    const payload = {
      permanent: {
        nicknames: nickEl.value.trim(),
        background: bgEl.value.trim(),
        goals,
        preferences: prefs,
        timezone: tzEl?.value.trim() || "Asia/Shanghai"
      },
      speech_samples: samples
    };
    await apiPost("/api/ai/user-memory", payload);
  } catch (e) {
    console.error("[autoSaveUserMemory] 保存失败:", e);
  }
}
function renderSpeechSamplesHtml(samples) {
  if (!samples || !samples.length) {
    return `<div class="memory-empty-sm">暂无语言样本，AI 整理记忆时会自动提取</div>`;
  }
  return samples.map((s, i) => renderSpeechSampleItem(s, i)).join("");
}
function speechSampleTags(sample) {
  return sample.tags || sample.context_tags || [];
}
function renderSpeechSampleItem(s, i) {
  const tags = speechSampleTags(s);
  const tagText = tags.join(", ");
  const t = typeof _renderTagsHtml === "function"
    ? _renderTagsHtml({ tags }, false)
    : { system: "", user: tags.map((tag) => `<span class="memory-tag">${esc(tag)}</span>`).join(" ") };
  const hasTags = t.system || t.user;
  return `
    <div class="speech-sample-item topic-item" data-text="${esc(s.text || "")}" data-tags="${esc(tagText)}">
      <div class="topic-content">
        <div class="topic-item-name speech-sample-text">${esc(s.text || "")}</div>
        ${hasTags ? `<div class="memory-points">${t.system}${t.system && t.user ? ' ' : ''}${t.user}</div>` : ""}
      </div>
      <div class="topic-actions">
        <button class="topic-icon-btn" onclick="deleteSpeechSample(this, ${i})" title="删除"><i class="icon icon-trash"></i></button>
        <button class="topic-icon-btn" onclick="editSpeechSample(this)" title="编辑"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg></button>
      </div>
    </div>`;
}
function addSpeechSample() {
  const container = document.getElementById("speech-samples-container");
  if (!container) return;
  const div = document.createElement("div");
  div.className = "speech-sample-item topic-item is-editing";
  div.innerHTML = `
    <div class="topic-content">
    <div class="speech-sample-meta-row">
      <input class="ss-tags" placeholder="标签，逗号分隔：点醒、短句、低压力" onblur="autoSaveUserMemory()">
    </div>
    <textarea class="ss-text" rows="2" placeholder="你的原话（5-120字，短语也可）" onblur="autoSaveUserMemory()"></textarea>
    </div>
    <div class="topic-actions">
      <button class="topic-icon-btn" onclick="finishSpeechSampleEdit(this)" title="完成"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
      <button class="topic-icon-btn" onclick="deleteSpeechSample(this)" title="删除"><i class="icon icon-trash"></i></button>
    </div>
  `;
  // 移除空状态提示
  const empty = container.querySelector(".memory-empty-sm");
  if (empty) empty.remove();
  container.insertBefore(div, container.firstChild);
  const textEl = div.querySelector(".ss-text");
  if (textEl) textEl.focus();
}
function editSpeechSample(btn) {
  const item = btn.closest(".speech-sample-item");
  if (!item || item.classList.contains("is-editing")) return;
  const text = item.dataset.text || "";
  const tags = item.dataset.tags || "";
  item.classList.add("is-editing");
  item.innerHTML = `
    <div class="topic-content">
      <div class="speech-sample-meta-row">
        <input class="ss-tags" value="${esc(tags)}" placeholder="标签，逗号分隔：点醒、短句、低压力" onblur="autoSaveUserMemory()">
      </div>
      <textarea class="ss-text" rows="2" placeholder="你的原话（5-120字，短语也可）" onblur="autoSaveUserMemory()">${esc(text)}</textarea>
    </div>
    <div class="topic-actions">
      <button class="topic-icon-btn" onclick="finishSpeechSampleEdit(this)" title="完成"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
      <button class="topic-icon-btn" onclick="cancelSpeechSampleEdit(this)" title="取消"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>`;
  const textEl = item.querySelector(".ss-text");
  if (textEl) textEl.focus();
}
function finishSpeechSampleEdit(btn) {
  const item = btn.closest(".speech-sample-item");
  if (!item) return;
  const text = item.querySelector(".ss-text")?.value.trim() || "";
  const tags = (item.querySelector(".ss-tags")?.value || "").split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  if (!text) {
    deleteSpeechSample(btn);
    return;
  }
  item.outerHTML = renderSpeechSampleItem({ text, tags }, 0);
  autoSaveUserMemory();
}
function cancelSpeechSampleEdit(btn) {
  const item = btn.closest(".speech-sample-item");
  if (!item) return;
  const text = item.dataset.text || "";
  const tags = (item.dataset.tags || "").split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  item.outerHTML = renderSpeechSampleItem({ text, tags }, 0);
}
function deleteSpeechSample(btn, idx) {
  const item = btn.closest(".speech-sample-item");
  if (item) item.remove();
  autoSaveUserMemory();
}
async function loadContactMemoryTab(sidebar, main) {
  try {
    const convList = conversations || [];
    if (!convList.length) {
      main.innerHTML = `<div class="memory-empty">${t("no_memory")}</div>`;
      return;
    }
    // 左栏：搜索 + 分组联系人列表
    const sortByTime = (a, b) => {
      const aLast = convLastMsg[pk(a.type, a.id)];
      const bLast = convLastMsg[pk(b.type, b.id)];
      return (bLast ? bLast.time : 0) - (aLast ? aLast.time : 0);
    };
    const arrowDown = '<i class="collapse-arrow icon-chevron-down"></i>';
    const arrowRight = '<i class="collapse-arrow collapsed icon-chevron-right"></i>';
    const friends = convList.filter((c) => c.type === "private").sort(sortByTime);
    const groups = convList.filter((c) => c.type === "group").sort(sortByTime);
    let listHtml = '';
    if (friends.length) {
      const collapsed = memoryContactCollapseState.friends;
      listHtml += `<div class="contact-group-label" onclick="toggleMemoryContactCollapse('friends')">${t("friends")} <span class="contact-count">${friends.length}</span>${collapsed ? arrowRight : arrowDown}</div>`;
      if (!collapsed) {
        for (const c of friends) {
          const convKey = pk(c.type, c.id);
          const name = c.remark || c.name || c.id;
          const avatar = c.avatar || "";
          listHtml += `<div class="contact-memory-item" data-key="${convKey}" data-name="${esc(name.toLowerCase())}" onclick="selectContactMemory('${convKey.replace(/'/g, "\\'")}')">
            ${avatar ? `<img class="memory-avatar" src="${avatar}">` : `<div class="memory-avatar-placeholder">${esc(name[0] || "?")}</div>`}
            <span class="contact-memory-name">${esc(name)}</span>
          </div>`;
        }
      }
    }
    if (groups.length) {
      const collapsed = memoryContactCollapseState.groups;
      listHtml += `<div class="contact-group-label" onclick="toggleMemoryContactCollapse('groups')">${t("groups")} <span class="contact-count">${groups.length}</span>${collapsed ? arrowRight : arrowDown}</div>`;
      if (!collapsed) {
        for (const c of groups) {
          const convKey = pk(c.type, c.id);
          const name = c.name || c.id;
          const avatar = c.avatar || "";
          listHtml += `<div class="contact-memory-item" data-key="${convKey}" data-name="${esc(name.toLowerCase())}" onclick="selectContactMemory('${convKey.replace(/'/g, "\\'")}')">
            ${avatar ? `<img class="memory-avatar" src="${avatar}">` : `<div class="memory-avatar-placeholder" style="background:#F3E5F5;color:#9C27B0">${esc(name[0] || "G")}</div>`}
            <span class="contact-memory-name">${esc(name)}</span>
          </div>`;
        }
      }
    }
    sidebar.innerHTML = `
      <div class="contact-memory-search">
        <input type="text" id="contact-mem-search" placeholder="${t("search_contact")}" oninput="filterMemoryContactList()" class="memory-search-input">
      </div>
      <div class="contact-memory-list" id="contact-memory-list">
        ${listHtml}
      </div>
    `;
    // 右栏：初始提示
    main.innerHTML = `<div class="memory-empty">${t("select_contact_hint")}</div>`;
    sidebar.classList.remove('is-loading-content');
    main.classList.remove('is-loading-content');
  } catch (e) {
    main.innerHTML = '<div class="memory-empty">' + t("load_failed") + "</div>";
    sidebar.classList.remove('is-loading-content');
    main.classList.remove('is-loading-content');
  }
}
async function loadContextMessagesHtml(convKey) {
  try {
    const resp = await apiGet("/api/ai/message-cache?conv_key=" + encodeURIComponent(convKey));
    const msgs = resp.data || [];
    if (!msgs.length) return '<div class="memory-empty-sm">' + t("no_cached_msgs") + "</div>";
    const sorted = [...msgs].reverse();
    let html = '<div class="memory-cache-stats">' + t("cached_msgs_count").replace("{n}", msgs.length) + "</div>";
    html += sorted.map((m) => {
      const sn = m.sender_id === "me" ? "我" : (m.sender_name || m.sender_id || "?");
      const txt = esc(m.text || "");
      const ts = parseInt(m.time, 10) || 0;
      const t_ = ts ? new Date(ts > 1e12 ? ts : ts * 1e3).toLocaleString("zh-CN") : "";
      const isMe = m.sender_id === "me";
      // 只有显式 true 才算已整理，undefined/false 都算待整理
      const consolidated = m.consolidated === true;
      return `<div class="cache-msg-item ${isMe ? "self" : ""}">
        <div class="cache-msg-header">
          <span class="cache-msg-sender">${esc(sn)}${m.sender_id && m.sender_id !== "me" ? ` <span class="cache-msg-qq">(${esc(m.sender_id)})</span>` : ""}</span>
          <span class="cache-msg-time">${t_}</span>
        </div>
        <div class="cache-msg-body-row">
          <div class="cache-msg-text">${txt}</div>
          ${consolidated ? '<span class="cache-msg-badge consolidated" title="\u5df2\u6574\u7406">\u2713</span>' : '<span class="cache-msg-badge pending" title="\u5f85\u6574\u7406">\u2022</span>'}
        </div>
      </div>`;
    }).join("");
    return html;
  } catch (e) {
    return '<div class="memory-empty-sm">' + t("load_failed") + "</div>";
  }
}
async function clearContextMemory(convKey) {
  if (!confirm("确定清除「" + (conversations.find(c => pk(c.type, c.id) === convKey)?.remark || conversations.find(c => pk(c.type, c.id) === convKey)?.name || convKey) + "」的记忆和缓存？此操作不可撤销。")) return;
  apiPost("/api/ai/clear-context-memory", { conv_key: convKey }).then(resp => {
    if (resp.data?.ok) {
      showToast("记忆已清除");
      refreshContextMessages(convKey);
    } else {
      showToast("清除失败");
    }
  }).catch(() => showToast("清除失败"));
}
async function manualTriggerMemory(convKey) {
  const key = convKey || (currentPeer ? pk(currentPeer.type, currentPeer.id) : "");
  if (!key) {
    showToast(t("no_conv_selected"));
    return;
  }
  // 更新按钮状态
  const detailLabel = "正在整理 " + (key.length > 20 ? key.slice(0,17)+"…" : key) + " 的记忆…";
  const btns = document.querySelectorAll(`.memory-refresh-btn`);
  btns.forEach(b => { b.disabled = true; b.title = t("refreshing_memory"); });
  _enqueueAiTask("mem-trigger", "整理联系人记忆", async () => {
    try {
      // 保存当前滚动位置（入口即保存，防止中间任何操作重置滚动）
      const modal = document.getElementById("memory-modal");
      const main2 = document.getElementById("memory-main");
      const scrollTarget = (modal && modal.classList.contains("open")) ? document.getElementById("memory-modal-content") : main2;
      const savedScroll = scrollTarget ? (_getScrollParent(scrollTarget) || scrollTarget).scrollTop : null;

      showToast(t("refreshing_memory"));
      const resp = await apiPost("/api/ai/trigger-memory", {
        conv_key: key,
        messages: []
      });
      const d = resp.data;
      if (d.triggered) {
        showToast(t("memory_updated"));
        updateTask("mem-trigger", "completed", "记忆整理完成");
        setTimeout(function() { removeTask("mem-trigger"); }, 3000);
        // 不创建实时 debug 条目，由 showDebugPage 从 memory-debug-logs 加载
        // 刷新当前打开的卡片
        const modal2 = document.getElementById("memory-modal");
        if (modal2 && modal2.classList.contains("open")) {
          const content = document.getElementById("memory-modal-content");
          if (content) renderConvMemoryDetail(content, key, savedScroll);
        }
        const main3 = document.getElementById("memory-main");
        if (main3) renderConvMemoryDetail(main3, key, savedScroll);
      } else {
        showToast(d.reason || t("memory_not_enough"));
      }
      refreshContextMessages(key);
    } catch (e) {
      showToast(t("save_failed"));
      updateTask("mem-trigger", "failed", "整理失败");
      setTimeout(function() { removeTask("mem-trigger"); }, 5000);
    } finally {
      const btns = document.querySelectorAll(`.memory-refresh-btn`);
      btns.forEach(b => { b.disabled = false; b.title = t("refresh_contact_memory"); });
    }
  });
}
function _getScrollParent(el) {
  // 如果 el 本身可滚动，用它；否则找最近的可滚动父级
  if (!el) return null;
  const style = window.getComputedStyle(el);
  const overflowY = style.overflowY;
  if (overflowY === 'auto' || overflowY === 'scroll') return el;
  // 向上查找可滚动父级（如 #memory-modal-content → .profile-card-inner）
  let p = el.parentElement;
  while (p) {
    const ps = window.getComputedStyle(p);
    if (ps.overflowY === 'auto' || ps.overflowY === 'scroll') return p;
    p = p.parentElement;
  }
  return el; // 兜底
}
function _getMemoryContainer() {
  let c = document.getElementById("memory-main");
  if (!c) {
    const modal = document.getElementById("memory-modal");
    if (modal && modal.classList.contains("open")) {
      c = document.getElementById("memory-modal-content");
    }
  }
  return c;
}

async function renderConvMemoryDetail(container, convKey, savedScrollTop) {
  const scroller = _getScrollParent(container);
  const scrollTop = savedScrollTop !== undefined ? savedScrollTop : (scroller ? scroller.scrollTop : 0);
  container.innerHTML = '<div class="loading-spinner loading-sm"></div>';
  try {
    const [memResp, ctxHtml] = await Promise.all([
      apiGet("/api/ai/memory/" + convKey),
      loadContextMessagesHtml(convKey)
    ]);
    const mem = memResp.data || memResp || {};
    const conv = conversations.find((c) => pk(c.type, c.id) === convKey);
    const isGroup = conv && conv.type === "group";
    const name = conv ? conv.remark || conv.name : convKey;
    const perm = mem.permanent || {};
    // 缓存联系人显示名（供知识卡片标签使用），私聊走 nickCache，群聊走群名
    var displayName = conv ? (conv.type === "group" ? conv.name : getNick(conv.id)) : "";
    if (displayName) {
      window._contactDisplayNames = window._contactDisplayNames || {}, window._contactDisplayNames[convKey] = displayName;
    }
    const busy = isMemoryBusy(convKey);
    const _savedScrollTop = scrollTop;
    container.innerHTML = `
      <div class="memory-detail-content${busy ? ' memory-busy' : ''}">
        ${busy ? `<div class="memory-consolidating-banner">AI 正在整理记忆...</div>` : ""}
        <div class="memory-subsection">
          <div class="memory-sub-title">${t("perm_memory")} — ${esc(name)}</div>
          <div class="memory-edit-form compact">
            ${isGroup ? `
            <label>常用称呼</label>
            <input id="cperm-nicknames-${convKey}" value="${esc(perm.nicknames || "")}" placeholder="逗号分隔" onblur="autoSaveContactPerm('${convKey}')">
            <label>${t("group_about")}</label>
            <textarea id="cperm-about-${convKey}" rows="2" placeholder="${t("group_about_hint")}" onblur="autoSaveContactPerm('${convKey}')">${esc(perm.group_about || "")}</textarea>
            <label>${t("group_role_label")}</label>
            <textarea id="cperm-role-${convKey}" rows="2" placeholder="${t("group_role_hint")}" onblur="autoSaveContactPerm('${convKey}')">${esc(perm.group_role || "")}</textarea>
            <label>${t("group_intention_label")}</label>
            <textarea id="cperm-intent-${convKey}" rows="2" placeholder="${t("group_intention_hint")}" onblur="autoSaveContactPerm('${convKey}')">${esc(perm.group_intention || "")}</textarea>
            <label>时区</label>
            ${timezoneContactSelectHtml(perm.timezone || 'Asia/Shanghai', 'cperm-timezone-' + convKey, convKey)}
            ` : `
            <label>常用称呼</label>
            <input id="cperm-nicknames-${convKey}" value="${esc(perm.nicknames || "")}" placeholder="逗号分隔" onblur="autoSaveContactPerm('${convKey}')">
            <label>${t("relationship")}</label>
            <input id="cperm-rel-${convKey}" value="${esc(perm.relationship || "")}" placeholder="${t("rel_hint")}" onblur="autoSaveContactPerm('${convKey}')">
            <label>${t("impression_label")}</label>
            <textarea id="cperm-impression-${convKey}" rows="2" placeholder="${t("impression_hint")}" onblur="autoSaveContactPerm('${convKey}')">${esc(perm.impression || "")}</textarea>
            <label>${t("desired_relation_label")}</label>
            <textarea id="cperm-desired-${convKey}" rows="2" placeholder="${t("desired_relation_hint")}" onblur="autoSaveContactPerm('${convKey}')">${esc(perm.desired_relation || "")}</textarea>
            <label>时区</label>
            ${timezoneContactSelectHtml(perm.timezone || 'Asia/Shanghai', 'cperm-timezone-' + convKey, convKey)}
            `}
          </div>
        </div>
        <div class="memory-subsection" id="contact-knowledge-cards-section">
          <div class="memory-card-header">
            <span class="memory-name">知识卡片</span>
            <button class="memory-edit-btn" onclick="knowledgeShowContactCreateForm(document.getElementById('contact-knowledge-cards'), '${esc(convKey.replace(/'/g, "\\'"))}')">+ 新建</button>
          </div>
          <div id="contact-knowledge-cards"></div>
        </div>
        <div class="memory-subsection">
          <div class="memory-sub-title memory-sub-title-row">
            ${t("context_memory")}
            <div class="memory-header-actions">
              <button class="memory-clear-btn" onclick="clearContextMemory('${convKey.replace(/'/g, "\\'")}')" title="${t("clear_context_memory")}"><i class="icon icon-trash"></i></button>
              <button class="memory-refresh-btn" onclick="manualTriggerMemory('${convKey.replace(/'/g, "\\'")}')" title="${t("refresh_contact_memory")}"><i class="icon icon-memory-consolidate"></i></button>
            </div>
          </div>
          <div id="ctx-${convKey}">${ctxHtml}</div>
        </div>
      </div>
    `;
    // 异步加载知识卡片
    knowledgeRenderContactCards(document.getElementById("contact-knowledge-cards"), convKey);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const target = scroller || container;
        target.scrollTop = _savedScrollTop;
      });
    });
  } catch (e) {
    console.error("[renderConvMemoryDetail] 加载失败:", e);
    container.innerHTML = '<div class="memory-empty-sm">' + t("load_failed") + "</div>";
  }
}
async function refreshContextMessages(convKey) {
  const ctxDiv = document.getElementById("ctx-" + convKey);
  if (!ctxDiv) return;
  ctxDiv.innerHTML = '<div class="loading-spinner loading-sm"></div>';
  ctxDiv.innerHTML = await loadContextMessagesHtml(convKey);
}
function selectContactMemory(convKey) {
  document.querySelectorAll(".contact-memory-item").forEach((el) => el.classList.remove("selected"));
  const item = document.querySelector(`.contact-memory-item[data-key="${convKey}"]`);
  if (item) item.classList.add("selected");
  // 先渲染卡片
  const main = document.getElementById("memory-main");
  if (main) {
    renderConvMemoryDetail(main, convKey);
  } else {
    // 兜底：弹窗（聊天内走 showConvMemory，不会到这里）
    openMemoryModal(convKey);
  }
  // 后台触发整理，完成后刷新
  const savedScroll = main ? main.scrollTop : null;
  triggerConsolidateMemory(convKey).then((result) => {
    var main2 = document.getElementById("memory-main");
    if (!main2) return;
    if (result && result._skipped) return; // 已在整理中，不重复渲染
    if (result && result.triggered) {
      renderConvMemoryDetail(main2, convKey, savedScroll);
      refreshContextMessages(convKey);
    } else {
      renderConvMemoryDetail(main2, convKey, savedScroll);
    }
  });
}
function openMemoryModal(convKey) {
  // 记忆整理已由后端自动检测触发，此处不再手动触发

  const modal = document.getElementById("memory-modal");
  const content = document.getElementById("memory-modal-content");
  content.innerHTML = '<div class="loading-spinner loading-lg"></div>';
  modal.classList.add("open");
  renderConvMemoryDetail(content, convKey);
}
function closeMemoryModal() {
  const modal = document.getElementById("memory-modal");
  modal.classList.remove("open");
}
let memoryContactCollapseState = { friends: false, groups: false };
function toggleMemoryContactCollapse(section) {
  memoryContactCollapseState[section] = !memoryContactCollapseState[section];
  const activeTab = document.querySelector(".memory-tab.active");
  if (activeTab && activeTab.dataset.tab === "contact") loadMemoryTab("contact");
}
function filterMemoryContactList() {
  const q = document.getElementById("contact-mem-search");
  if (!q) return;
  const val = q.value.toLowerCase();
  document.querySelectorAll(".contact-memory-item").forEach((el) => {
    el.style.display = el.dataset.name.includes(val) ? "" : "none";
  });
}

// ========== 标签筛选漏斗（通用） ==========
var _activeTagFilters = {};

// 生成搜索框 + 漏斗按钮 + 标签面板的 HTML
// cards: 卡片数组（需含 tags 字段）; scope: 如 "user"/"project"/"contact"
function _renderTagFilterHtml(cards, scope) {
  var tagCount = {};
  cards.forEach(function(c) { (c.tags || []).forEach(function(t) { tagCount[t] = (tagCount[t] || 0) + 1; }); });
  var tags = Object.entries(tagCount).sort(function(a, b) { return b[1] - a[1]; });
  var pillsHtml = tags.map(function(e) {
    return '<span class="knowledge-tag-pill" data-tag="' + esc(e[0]) + '" onclick="filterByTag(\'' + scope + '\',\'' + esc(e[0].replace(/'/g, "\\'")) + '\')">' + esc(e[0]) + ' (' + e[1] + ')</span>';
  }).join("");
  return '<div class="contact-memory-search" style="margin-bottom:8px;">' +
    '<div class="memory-search-wrap">' +
    '<input type="text" id="' + scope + '-card-search" placeholder="搜索卡片..." oninput="filterSectionCards(\'' + scope + '\')" class="memory-search-input">' +
    '<span class="knowledge-filter-btn" id="' + scope + '-filter-btn" onclick="toggleTagFilter(\'' + scope + '\')" title="标签筛选">' +
    '<i class="icon icon-filter"></i>' +
    '</span>' +
    '</div>' +
    '<div class="knowledge-tag-filters" id="' + scope + '-tag-filters" style="display:none;">' + (pillsHtml || '<span style="color:#999;font-size:12px;">暂无标签</span>') + '</div>' +
    '</div>';
}

function toggleTagFilter(scope) {
  var panel = document.getElementById(scope + "-tag-filters");
  if (!panel) return;
  panel.style.display = (panel.style.display === "none") ? "" : "none";
}

function filterByTag(scope, tag) {
  var pills = document.querySelectorAll("#" + scope + "-tag-filters .knowledge-tag-pill");
  var target = document.querySelector("#" + scope + "-tag-filters .knowledge-tag-pill[data-tag=\"" + tag + "\"]");
  var isActive = target && target.classList.contains("active");
  pills.forEach(function(p) { p.classList.remove("active"); });
  if (isActive) {
    _activeTagFilters[scope] = null;
    _updateFilterBtn(scope);
    _applyFilters(scope);
    return;
  }
  if (target) target.classList.add("active");
  _activeTagFilters[scope] = tag;
  _updateFilterBtn(scope);
  _applyFilters(scope);
}

function _updateFilterBtn(scope) {
  var btn = document.getElementById(scope + "-filter-btn");
  if (!btn) return;
  if (_activeTagFilters[scope]) { btn.classList.add("active"); }
  else { btn.classList.remove("active"); }
}

function _applyFilters(scope) {
  var q = (document.getElementById(scope + "-card-search")?.value || "").trim().toLowerCase();
  var tagFilter = _activeTagFilters[scope];
  var container = document.getElementById(scope + "-card-search")?.closest(".memory-card, #memory-modal-content, .memory-detail-content");
  if (!container) return;
  container.querySelectorAll(".topic-item").forEach(function(el) {
    var title = (el.getAttribute("data-card-title") || "").toLowerCase();
    var tags = (el.getAttribute("data-card-tags") || "").toLowerCase();
    var textMatch = !q || title.includes(q) || tags.includes(q);
    var tagMatch = !tagFilter || tags.includes(tagFilter.toLowerCase());
    el.style.display = (textMatch && tagMatch) ? "" : "none";
  });
  container.querySelectorAll(".knowledge-section").forEach(function(sec) {
    var hasVisible = sec.querySelector(".topic-item:not([style*='display: none'])");
    sec.style.display = hasVisible ? "" : "none";
  });
}

// 通用卡片搜索（委托给 _applyFilters）
function filterSectionCards(scope) {
  _applyFilters(scope);
}

async function autoSaveContactPerm(convKey) {
  const conv = conversations.find((c) => pk(c.type, c.id) === convKey);
  const isGroup = conv && conv.type === "group";
  try {
    if (isGroup) {
      const nicknames = document.getElementById("cperm-nicknames-" + convKey)?.value.trim() || "";
      const about = document.getElementById("cperm-about-" + convKey)?.value.trim() || "";
      const role = document.getElementById("cperm-role-" + convKey)?.value.trim() || "";
      const intent = document.getElementById("cperm-intent-" + convKey)?.value.trim() || "";
      const tz = document.getElementById("cperm-timezone-" + convKey)?.value.trim() || "Asia/Shanghai";
      await apiPost("/api/ai/memory/permanent/" + convKey, { permanent: { nicknames, group_about: about, group_role: role, group_intention: intent, timezone: tz } });
    } else {
      const nicknames = document.getElementById("cperm-nicknames-" + convKey)?.value.trim() || "";
      const rel = document.getElementById("cperm-rel-" + convKey)?.value.trim() || "";
      const impression = document.getElementById("cperm-impression-" + convKey)?.value.trim() || "";
      const desired = document.getElementById("cperm-desired-" + convKey)?.value.trim() || "";
      const tz = document.getElementById("cperm-timezone-" + convKey)?.value.trim() || "Asia/Shanghai";
      await apiPost("/api/ai/memory/permanent/" + convKey, { permanent: { nicknames, relationship: rel, impression, desired_relation: desired, timezone: tz } });
    }
  } catch (e) {
  }
}
async function deleteMemory(key) {
  try {
    await fetch("/api/ai/memory/" + key, { method: "DELETE" });
    const activeTab = document.querySelector(".memory-tab.active");
    if (activeTab && activeTab.dataset.tab === "contact") loadMemoryTab("contact");
  } catch (e) {
  }
}
function closeAllMemoryDetails() {
  document.querySelectorAll(".memory-detail").forEach((el) => {
    el.style.display = "none";
  });
  document.querySelectorAll(".memory-preview").forEach((el) => {
    el.style.display = "";
  });
}
function switchToConv(convKey) {
  closeAllMemoryDetails();
  const conv = conversations.find((c) => pk(c.type, c.id) === convKey);
  if (conv) openConversation(conv);
}
// ========== 自动记忆整理控制（按会话）==========
let aiListenConvs = {};  // {conv_key: bool} 是否允许自动整理

function loadListenState() {
  if (!currentPeer) return;
  const convKey = pk(currentPeer.type, currentPeer.id);
  const enabled = aiListenConvs[convKey] ?? false;
  const btn = document.getElementById("btn-ai-listen");
  if (btn) {
    btn.classList.toggle("active", enabled);
  }
}

function loadAllListenStates() {
  try {
    const saved = localStorage.getItem("ai_listen_convs");
    aiListenConvs = saved ? JSON.parse(saved) : {};
  } catch (e) {
    aiListenConvs = {};
  }
}

function toggleAIListen() {
  if (!currentPeer) return;
  const convKey = pk(currentPeer.type, currentPeer.id);
  const newState = !(aiListenConvs[convKey] ?? false);
  aiListenConvs[convKey] = newState;
  localStorage.setItem("ai_listen_convs", JSON.stringify(aiListenConvs));
  const btn = document.getElementById("btn-ai-listen");
  if (btn) btn.classList.toggle("active", newState);
  // 立即刷新会话列表以显示/隐藏自动整理标记
  if (typeof sortAndRenderConvList === "function") sortAndRenderConvList();
  if (newState) {
    syncConversationMemory();
  }
}
async function syncConversationMemory() {
  if (!currentPeer) return;
  const convKey = pk(currentPeer.type, currentPeer.id);
  const container = document.getElementById("chat-messages");
  if (!container) return;
  const msgs = container.querySelectorAll(".msg-wrap");
  const parsed = Array.from(msgs).map((m) => {
    const isSelf = m.classList.contains("self");
    const senderId = isSelf ? "me" : m.dataset.userId || "";
    const senderName = isSelf ? "\u6211" : m.dataset.senderName || m.querySelector(".msg-sender")?.textContent?.trim() || senderId;
    const text = m.dataset.preview || m.querySelector(".msg-bubble")?.textContent?.trim() || "";
    const time = parseInt(m.dataset.msgTime || "0", 10);
    const messageId = m.dataset.msgId || null;
    return { sender_id: senderId, sender_name: senderName, text, time, message_id: messageId };
  }).filter((m) => m.text);
  if (parsed.length === 0) return;
  try {
    const resp = await apiPost("/api/ai/sync-messages", {
      conv_key: convKey,
      messages: parsed
    });
    const d = resp.data;
    // 记忆整理已由后端新消息事件自动触发，此处不再重复检查
  } catch (e) {
    console.error("[sync] \u540C\u6B65\u5931\u8D25:", e);
  }
}
let _assistBarStates = {};

function getAssistConvKey() {
  return currentPeer ? pk(currentPeer.type, currentPeer.id) : "";
}

function isAssistKeyActive(key) {
  return !!key && key === getAssistConvKey();
}

function renderAssistResultHtml(interpretation, suggestions) {
  return `
      <div class="assist-bar-interpret">${renderMarkdown(interpretation)}</div>
      ${suggestions.length > 0 ? `
        <div class="assist-bar-suggestions-toggle" onclick="toggleAssistSuggestions(this)">
          <span class="assist-bar-suggestions-label">回复建议 (${suggestions.length})</span>
          <svg class="assist-suggestions-arrow" aria-hidden="true" width="10" height="10" viewBox="0 0 10 10"><path d="M3 1.6L7.2 5 3 8.4Z" fill="currentColor"></path></svg>
        </div>
        <div class="assist-bar-suggestions" id="assist-suggestions">
          ${suggestions.map((s) => `<div class="assist-bar-suggestion" onclick="useAssistSuggestion(this)">${esc(s)}</div>`).join("")}
        </div>
      ` : ""}
    `;
}

function setAssistBarContentForKey(key, html, show) {
  if (!key) return;
  _assistBarStates[key] = { html: html };
  if (!isAssistKeyActive(key)) return;
  const bar = document.getElementById("assist-bar");
  const body = document.getElementById("assist-bar-body");
  if (!bar || !body) return;
  body.innerHTML = html;
  if (show) bar.classList.add("show");
}

function hideAssistBarOnly() {
  const bar = document.getElementById("assist-bar");
  if (bar) bar.classList.remove("show");
}

function restoreAssistBarForCurrentConversation() {
  const key = getAssistConvKey();
  const state = key ? _assistBarStates[key] : null;
  if (!state || !state.html) {
    hideAssistBarOnly();
    return;
  }
  const bar = document.getElementById("assist-bar");
  const body = document.getElementById("assist-bar-body");
  if (!bar || !body) return;
  body.innerHTML = state.html;
  bar.classList.add("show");
}

function clearAssistBarForCurrentConversation() {
  const key = getAssistConvKey();
  if (key) delete _assistBarStates[key];
  hideAssistBarOnly();
}

function showAssist() {
  if (!currentPeer) return showToast(t("no_conv_selected"));
  const assistKey = getAssistConvKey();
  const bar = document.getElementById("assist-bar");
  const body = document.getElementById("assist-bar-body");
  bar.classList.add("show");
  setAssistBarContentForKey(assistKey, '<div class="assist-bar-loading">分析中...</div>', true);
  if (!aiConfig || aiConfig.priv_upload_count == null) { console.error('[AssistBar] aiConfig.priv_upload_count 未加载，无法分析'); showToast('AI配置未加载，请刷新页面'); return; }
  const context = getRecentContext(aiConfig.priv_upload_count);
  if (!context.trim()) {
    setAssistBarContentForKey(assistKey, '<div class="assist-bar-loading">暂无消息</div>', true);
    return;
  }
  const editor = document.getElementById("chat-editor");
  const inputText = editor ? editor.textContent.trim() : "";
  const payload = {
    input_text: inputText,
    context: context,
    conv_key: currentPeer ? pk(currentPeer.type, currentPeer.id) : "",
  };
  _enqueueAiTask("assist", "沟通辅助", async () => {
    try {
      updateTask("assist", "running", "分析对话中…");
      const data = await apiPost("/api/ai/assist", payload);
    const interpretation = data.analysis || data.interpretation || "";
    let suggestions = data.suggestions || [];
    if (typeof suggestions === "string") {
      suggestions = splitAssistSuggestions(suggestions);
    }
    if (Array.isArray(suggestions) && suggestions.length === 1 && /^\s*\d+[\.、]/m.test(suggestions[0])) {
      suggestions = splitAssistSuggestions(suggestions[0]);
    }
    if (suggestions.length === 0 && data.suggestion) {
      suggestions = [data.suggestion];
      if (/^\s*\d+[\.、]/m.test(data.suggestion)) suggestions = splitAssistSuggestions(data.suggestion);
    }

    if (!interpretation && !suggestions.length) {
      setAssistBarContentForKey(assistKey, '<div class="assist-bar-loading">AI未能提供有效建议。</div>', true);
      updateTask("assist", "failed", "AI未能提供有效建议");
      setTimeout(function() { removeTask("assist"); }, 5000);
      return;
    }

    setAssistBarContentForKey(assistKey, renderAssistResultHtml(interpretation, suggestions), true);
    if (isAssistKeyActive(assistKey)) logAssistSuggestionsDom();
      updateTask("assist", "completed", "沟通辅助完成");
      setTimeout(function() { removeTask("assist"); }, 3000);
    } catch (err) {
      setAssistBarContentForKey(assistKey, `<div class="assist-bar-loading">❌ ${esc(err.message || err)}</div>`, true);
      updateTask("assist", "failed", "调用失败");
      setTimeout(function() { removeTask("assist"); }, 5000);
    }
  });
}

function splitAssistSuggestions(text) {
  return String(text || "")
    .split(/(?:^|\n)\s*\d+[\.、]\s*/)
    .map(s => s.trim())
    .filter(Boolean);
}
function closeAssistBar() {
  clearAssistBarForCurrentConversation();
}
function toggleAssistSuggestions(el) {
  el.classList.toggle("open");
  const suggestions = document.getElementById("assist-suggestions");
  if (suggestions) suggestions.classList.toggle("open");
}
function logAssistSuggestionsDom() {
  const toggle = document.querySelector(".assist-bar-suggestions-toggle");
  if (!toggle) return;
  const label = toggle.querySelector(".assist-bar-suggestions-label");
  const arrow = toggle.querySelector(".assist-suggestions-arrow");
  const lr = label ? label.getBoundingClientRect() : null;
  const ar = arrow ? arrow.getBoundingClientRect() : null;
  const cs = arrow ? getComputedStyle(arrow) : null;
  console.log("[AssistBar] suggestions toggle", {
    html: toggle.outerHTML,
    labelRect: lr ? { x: lr.x, y: lr.y, w: lr.width, h: lr.height } : null,
    arrowRect: ar ? { x: ar.x, y: ar.y, w: ar.width, h: ar.height } : null,
    arrowRightOfLabel: !!(lr && ar && ar.left >= lr.right),
    arrowStyle: cs ? { display: cs.display, color: cs.color, stroke: cs.stroke, opacity: cs.opacity, visibility: cs.visibility, transform: cs.transform } : null,
  });
}
function useAssistSuggestion(el) {
  const text = el.innerText;
  const editor = document.getElementById("chat-editor");
  editor.textContent = text;
  editor.focus();
}
async function showConvMemory() {
  if (!currentPeer) return;
  const key = pk(currentPeer.type, currentPeer.id);
  // 先同步当前 DOM 消息到缓存，再触发整理检测
  const container = document.getElementById("chat-messages");
  if (container) {
    const msgs = container.querySelectorAll(".msg-wrap");
    const parsed = Array.from(msgs).map((m) => {
      const isSelf = m.classList.contains("self");
      return {
        sender_id: isSelf ? "me" : m.dataset.userId || "",
        sender_name: isSelf ? "我" : m.dataset.senderName || m.querySelector(".msg-sender")?.textContent?.trim() || "",
        text: m.dataset.preview || m.querySelector(".msg-bubble")?.textContent?.trim() || "",
        time: parseInt(m.dataset.msgTime || "0", 10),
        message_id: m.dataset.msgId || null
      };
    }).filter((m) => m.text);
    await fetch("/api/ai/sync-messages", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({conv_key: key, messages: parsed})
    });
  }
  // 先打开卡片
  openMemoryModal(key);
  // 后台触发整理，完成后刷新卡片清除 banner
  triggerConsolidateMemory(key).then((result) => {
    var content = document.getElementById("memory-modal-content");
    if (!content) return;
    if (result && result._skipped) return; // 已在整理中，不重复渲染
    if (result && result.triggered) {
      renderConvMemoryDetail(content, key);
      refreshContextMessages(key);
    } else {
      renderConvMemoryDetail(content, key);
    }
  });
}
const _consolidatingConvKeys = new Set(); // Set<convKey>，正在整理的会话
const _consolidatingTimers = new Map(); // Map<convKey, timeoutId>，30s 超时强制清理

function isMemoryBusy(convKey) {
  return _consolidatingConvKeys.has(convKey);
}

function _clearConsolidating(convKey) {
  _consolidatingConvKeys.delete(convKey);
  var tid = _consolidatingTimers.get(convKey);
  if (tid) { clearTimeout(tid); _consolidatingTimers.delete(convKey); }
  var btns = document.querySelectorAll(".memory-refresh-btn");
  btns.forEach(function(b) { b.disabled = false; b.title = t("refresh_contact_memory"); });
}

async function triggerConsolidateMemory(convKey) {
  /* 防抖：同一 convKey 正在整理时跳过 */
  if (_consolidatingConvKeys.has(convKey)) {
    return { triggered: false, _skipped: true };
  }
  _consolidatingConvKeys.add(convKey);
  // 30 秒超时强制清理，防止 Promise 永远不 resolve 导致 banner 残留
  _consolidatingTimers.set(convKey, setTimeout(function() {
    _clearConsolidating(convKey);
  }, 30000));

  var btns = document.querySelectorAll(".memory-refresh-btn");
  btns.forEach(function(b) { b.disabled = true; b.title = t("refreshing_memory"); });

  // 直接发起请求，不再通过 _enqueueAiTask 包裹（避免返回值被吞掉）
  updateTask("auto-consolidate", "running", "自动整理记忆…");
  var result;
  try {
    var resp = await fetch("/api/ai/consolidate-memory", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({conv_key: convKey, messages: []})
    });
    var data = await resp.json();
    if (!data.data || !data.data.triggered) {
      updateTask("auto-consolidate", "completed", "未触发（未达阈值）");
      setTimeout(function() { removeTask("auto-consolidate"); }, 3000);
      result = { triggered: false };
    } else {
      updateTask("auto-consolidate", "completed", "自动整理完成");
      setTimeout(function() { removeTask("auto-consolidate"); }, 3000);
      result = data.data;
    }
  } catch (e) {
    updateTask("auto-consolidate", "failed", "整理失败: " + (e.message || e));
    setTimeout(function() { removeTask("auto-consolidate"); }, 5000);
    result = null;
  } finally {
    _clearConsolidating(convKey);
  }
  return result;
}

// ===== 时间格式化 =====
function formatTimeAgo(unixTs) {
  if (!unixTs) return "";
  const d = new Date(unixTs * 1000);
  return `[${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}]`;
}
