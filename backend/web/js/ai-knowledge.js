// ai-knowledge.js — 知识卡片系统
// 提供：记忆管理子页面 + 会话记忆详情嵌入

// ========== 工具函数 ==========

// 联系人显示名缓存（convKey → 昵称）
window._contactDisplayNames = window._contactDisplayNames || {};

function _getContactDisplayName(convKey) {
  if (!convKey || convKey === "user") return "用户";
  // 缓存命中
  if (window._contactDisplayNames && window._contactDisplayNames[convKey]) return window._contactDisplayNames[convKey];
  var conv = (window.conversations || []).find(function(c) {
    return _knowledgeConvKey(c) === convKey;
  });
  var name;
  if (conv) {
    if (conv.type === "group") {
      name = conv.name;
    } else {
      name = getNick(conv.id);
      // 如果 nickCache miss（返回的是 QQ 号），异步获取并刷新
      if (name === String(conv.id)) {
        _fetchAndCacheNick(conv.id);
      }
    }
  } else {
    var parts = convKey.split("_");
    if (parts.length > 1) {
      name = getNick(parts[1]);
      if (name === parts[1]) {
        _fetchAndCacheNick(parts[1]);
      }
    } else {
      name = convKey;
    }
  }
  if (name) {
    window._contactDisplayNames = window._contactDisplayNames || {};
    window._contactDisplayNames[convKey] = name;
  }
  return name;
}

function _knowledgeConvKey(conv) {
  if (!conv) return "";
  return `${conv.type === "group" ? "group" : "private"}_${conv.id}`;
}

function _getKnowledgeContactValue(root) {
  const input = (root || document).querySelector("#knew-contact");
  if (!input) return "";
  const display = input.value.trim();
  if (!display) return "";
  if (display === "用户") return "user";
  return input.dataset.contactKey || display;
}

// 异步从后端获取用户昵称并更新缓存
function _fetchAndCacheNick(userId) {
  var id = String(userId);
  if (_fetchAndCacheNick._pending && _fetchAndCacheNick._pending[id]) return;
  (_fetchAndCacheNick._pending = _fetchAndCacheNick._pending || {})[id] = true;
  fetch("/api/user/" + id)
    .then(function(r) { return r.json(); })
    .then(function(data) {
      var nick = (data && data.data && data.data.nickname) || (data && data.nickname);
      if (nick) {
        cacheNick(id, nick);
        // 清除 _contactDisplayNames 中相关缓存，下次渲染时重新获取
        Object.keys(window._contactDisplayNames).forEach(function(k) {
          if (k.endsWith("_" + id)) delete window._contactDisplayNames[k];
        });
      }
    })
    .catch(function() {})
    .finally(function() {
      delete (_fetchAndCacheNick._pending || {})[id];
    });
}

// _renderTagsHtml(card, clickable) — card 含 tags（用户标签）和 contact（联系人归属，系统维护）
function _renderTagsHtml(card, clickable = true) {
  const tags = card.tags || [];
  const contact = card.contact;

  const systemHtml = contact
    ? `<span class="memory-tag-system">${esc(_getContactDisplayName(contact))}</span>`
    : '';

  const userHtml = tags.map(t => {
    const cls = 'memory-tag';
    const onclick = clickable ? `onclick="knowledgeFilterByTagSidebar('${esc(t.replace(/'/g, "\\\\'"))}')"` : '';
    const style = clickable ? 'style="cursor:pointer;"' : '';
    return `<span class="${cls}" ${style} ${onclick}>${esc(t)}</span>`;
  }).join(' ');

  return { system: systemHtml, user: userHtml };
}

// 渲染联系人选择器（头像下拉，模仿转发选择 UI，分用户/好友/群聊三类）
function _renderContactSelector(currentContact) {
  const displayContact = currentContact === "user" ? "用户" : _getContactDisplayName(currentContact);
  const contactKey = currentContact && currentContact !== "user" ? currentContact : "";
  const hasVal = displayContact && displayContact.trim();
  return `
    <label>身份归属</label>
    <div class="contact-selector-wrap">
      <div class="contact-input-wrap">
        <input id="knew-contact" value="${esc(displayContact)}" data-contact-key="${esc(contactKey)}" placeholder="留空或选择联系人..." autocomplete="off"
               onfocus="knowledgeContactDropdown(this)" oninput="knowledgeContactFilter(this)">
        <button class="contact-clear-btn${hasVal ? '' : ' hidden'}" onclick="knowledgeContactClear(this)" title="清除" tabindex="-1">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="contact-dropdown" style="display:none;"></div>
    </div>`;
}

let _contactDropdownCleanup = null;
let contactCollapseState = { user: false, friends: false, groups: false };

function toggleContactCollapse(section) {
  contactCollapseState[section] = !contactCollapseState[section];
  // 重新渲染下拉
  const wrap = document.querySelector(".contact-selector-wrap");
  if (!wrap) return;
  const input = wrap.querySelector("#knew-contact");
  const dropdown = wrap.querySelector(".contact-dropdown");
  if (!dropdown) return;
  dropdown.innerHTML = _renderContactDropdownHtml(input ? input.value : "");
  // 重新绑定事件（stopPropagation 防止点击箭头触发关闭）
  dropdown.querySelectorAll(".contact-group-label").forEach(lbl => {
    lbl.addEventListener("click", e => { e.stopPropagation(); });
  });
}

function _renderContactDropdownHtml(filter) {
  const q = (filter || "").toLowerCase();
  const arrowDown = '<svg class="collapse-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  const arrowRight = '<svg class="collapse-arrow collapsed" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  let html = "";

  // 用户
  if (!q || "用户".includes(q)) {
    const collapsed = contactCollapseState.user;
    html += `<div class="contact-group-label" onclick="toggleContactCollapse('user')">用户${collapsed ? arrowRight : arrowDown}</div>`;
    if (!collapsed) {
      html += `<div class="forward-item" data-contact-value="用户" data-contact-key="user" onclick="knowledgeContactSelect(this)">
        <span class="contact-avatar-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-7 8-7s8 3 8 7"/></svg></span>
        <span class="fi-name">用户</span>
      </div>`;
    }
  }

  if (typeof conversations !== "undefined" && Array.isArray(conversations)) {
    // 好友
    const friends = conversations.filter(c => c.type === "private");
    const filteredFriends = friends.filter(c => {
      const name = c.remark || c.name || String(c.id);
      return !q || name.toLowerCase().includes(q);
    });
    if (filteredFriends.length) {
      const collapsed = contactCollapseState.friends;
      html += `<div class="contact-group-label" onclick="toggleContactCollapse('friends')">好友 <span class="contact-count">${filteredFriends.length}</span>${collapsed ? arrowRight : arrowDown}</div>`;
      if (!collapsed) {
        for (const c of filteredFriends) {
          const name = c.remark || c.name || String(c.id);
          const avatar = c.avatar || avatarProxyUrl("private", c.id, 40);
          html += `<div class="forward-item" data-contact-value="${esc(name)}" data-contact-key="${esc(_knowledgeConvKey(c))}" onclick="knowledgeContactSelect(this)">
            <img src="${avatar}" alt="">
            <span class="fi-name">${esc(name)}</span>
          </div>`;
        }
      }
    }

    // 群聊
    const groups = conversations.filter(c => c.type === "group");
    const filteredGroups = groups.filter(c => {
      const name = c.name || String(c.id);
      return !q || name.toLowerCase().includes(q);
    });
    if (filteredGroups.length) {
      const collapsed = contactCollapseState.groups;
      html += `<div class="contact-group-label" onclick="toggleContactCollapse('groups')">群聊 <span class="contact-count">${filteredGroups.length}</span>${collapsed ? arrowRight : arrowDown}</div>`;
      if (!collapsed) {
        for (const c of filteredGroups) {
          const name = c.name || String(c.id);
          const avatar = c.avatar || avatarProxyUrl("group", c.id, 40);
          html += `<div class="forward-item" data-contact-value="${esc(name)}" data-contact-key="${esc(_knowledgeConvKey(c))}" onclick="knowledgeContactSelect(this)">
            <img src="${avatar}" alt="">
            <span class="fi-name">${esc(name)}</span>
          </div>`;
        }
      }
    }
  }

  return html || '<div class="empty-hint-lg">无匹配联系人</div>';
}

function knowledgeContactDropdown(input) {
  if (_contactDropdownCleanup) { _contactDropdownCleanup(); _contactDropdownCleanup = null; }
  const wrap = input.closest(".contact-selector-wrap");
  if (!wrap) return;
  const dropdown = wrap.querySelector(".contact-dropdown");
  if (!dropdown) return;
  dropdown.innerHTML = _renderContactDropdownHtml(input.value);
  dropdown.style.display = "block";
  // 绑定折叠箭头事件（stopPropagation 防止触发关闭）
  dropdown.querySelectorAll(".contact-group-label").forEach(lbl => {
    lbl.addEventListener("click", e => { e.stopPropagation(); });
  });

  const closeHandler = (e) => {
    if (!wrap.contains(e.target)) {
      dropdown.style.display = "none";
      document.removeEventListener("click", closeHandler);
      _contactDropdownCleanup = null;
    }
  };
  _contactDropdownCleanup = () => {
    document.removeEventListener("click", closeHandler);
    dropdown.style.display = "none";
  };
  setTimeout(() => document.addEventListener("click", closeHandler), 0);
}

function knowledgeContactFilter(input) {
  if (input) input.dataset.contactKey = "";
  const wrap = input.closest(".contact-selector-wrap");
  if (!wrap) return;
  const dropdown = wrap.querySelector(".contact-dropdown");
  if (!dropdown) return;
  // 输入过滤时自动展开所有分类
  const q = (input.value || "").toLowerCase();
  if (q) { contactCollapseState = { user: false, friends: false, groups: false }; }
  dropdown.innerHTML = _renderContactDropdownHtml(input.value);
  dropdown.style.display = "block";
  dropdown.querySelectorAll(".contact-group-label").forEach(lbl => {
    lbl.addEventListener("click", e => { e.stopPropagation(); });
  });
  // 切换清除按钮可见性
  const clearBtn = wrap.querySelector(".contact-clear-btn");
  if (clearBtn) clearBtn.classList.toggle("hidden", !input.value.trim());
}

function knowledgeContactSelect(item) {
  const value = item.dataset.contactValue;
  const key = item.dataset.contactKey || "";
  const wrap = item.closest(".contact-selector-wrap");
  if (!wrap) return;
  const input = wrap.querySelector("#knew-contact");
  const dropdown = wrap.querySelector(".contact-dropdown");
  if (input) {
    input.value = value;
    input.dataset.contactKey = key;
  }
  if (dropdown) dropdown.style.display = "none";
  if (_contactDropdownCleanup) { _contactDropdownCleanup(); _contactDropdownCleanup = null; }
  // 显示清除按钮
  const clearBtn = wrap.querySelector(".contact-clear-btn");
  if (clearBtn) clearBtn.classList.remove("hidden");
}

function knowledgeContactClear(btn) {
  const wrap = btn.closest(".contact-selector-wrap");
  if (!wrap) return;
  const input = wrap.querySelector("#knew-contact");
  const dropdown = wrap.querySelector(".contact-dropdown");
  if (input) { input.value = ""; input.dataset.contactKey = ""; input.focus(); }
  if (_contactDropdownCleanup) { _contactDropdownCleanup(); _contactDropdownCleanup = null; }
  btn.classList.add("hidden");
  // 清空后重新展开完整列表
  if (input) knowledgeContactDropdown(input);
}

// ========== 记忆管理子页面 ==========

function toggleKnowledgeSection(section) {
  document.getElementById(`ks-${section}`)?.classList.toggle("collapsed");
}

function _knowledgeCardItemHtml(card, clickHandler) {
  const t = _renderTagsHtml(card, false);
  return `
    <div class="topic-list-item" data-kid="${card.id}" onclick="${clickHandler}('${card.id}')">
      <div class="topic-list-name">${esc(card.title)}</div>
      <div class="topic-list-meta">${t.system}${t.system && t.user ? ' ' : ''}${t.user}</div>
    </div>`;
}

function _knowledgeSidebarListHtml(cards, clickHandler, pendingItems) {
  const arrow = '<svg class="collapse-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  const permanent = cards.filter(c => c.permanent);
  const temporary = cards.filter(c => !c.permanent);
  let html = "";
  html += `<div class="knowledge-section" id="ks-permanent">
    <div class="knowledge-section-header" onclick="toggleKnowledgeSection('permanent')">${arrow}<span>永久保留</span><span class="contact-count">${permanent.length}</span></div>
    <div class="knowledge-section-body">${permanent.length ? permanent.map(c => _knowledgeCardItemHtml(c, clickHandler)).join("") : '<div class="memory-empty-sm">暂无</div>'}</div>
  </div>`;
  // 待确认区
  if (pendingItems && pendingItems.length) {
    html += `<div class="knowledge-section" id="ks-pending">
      <div class="knowledge-section-header" onclick="toggleKnowledgeSection('pending')" style="color:#e67e22;">${arrow}<span>待确认</span><span class="contact-count" style="background:#e67e22;color:#fff;">${pendingItems.length}</span></div>
      <div class="knowledge-section-body">${pendingItems.map(a => _pendingActionItemHtml(a)).join("")}</div>
    </div>`;
  }
  html += `<div class="knowledge-section" id="ks-temporary">
    <div class="knowledge-section-header" onclick="toggleKnowledgeSection('temporary')">${arrow}<span>临时卡片</span><span class="contact-count">${temporary.length}</span></div>
    <div class="knowledge-section-body">${temporary.length ? temporary.map(c => _knowledgeCardItemHtml(c, clickHandler)).join("") : '<div class="memory-empty-sm">暂无</div>'}</div>
  </div>`;
  return html;
}

function _pendingActionItemHtml(action) {
  var typeLabel = action.type === "degrade" ? "降级" : action.type === "delete" ? "删除" : (action.type || "待处理");
  return '<div class="topic-list-item pending-item" data-aid="' + esc(action.id) + '">' +
    '<div class="topic-list-name">' + esc(action.card_title || action.id) + '</div>' +
    '<div class="topic-list-meta"><span class="pending-type">' + esc(typeLabel) + '</span></div>' +
    '<div class="pending-actions">' +
    '<button class="pending-btn confirm" onclick="event.stopPropagation();confirmPendingAction(\'' + esc(action.id) + '\')">✓</button>' +
    '<button class="pending-btn reject" onclick="event.stopPropagation();rejectPendingAction(\'' + esc(action.id) + '\')">✕</button>' +
    '</div></div>';
}

async function loadKnowledgeTab(sidebar, main) {
  try {
    const [cardsResp, pendingResp] = await Promise.all([
      apiGet("/api/knowledge/cards"),
      fetch("/api/knowledge/pending").then(r => r.ok ? r.json() : { data: { actions: [] } }).catch(() => ({ data: { actions: [] } }))
    ]);
    const cards = cardsResp.data?.cards || [];
    const pendingItems = pendingResp.data?.actions || [];

    // 收集标签（仅用户标签）
    const tagCount = {};
    cards.forEach(c => (c.tags || []).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; }));
    const tags = Object.entries(tagCount).sort((a, b) => b[1] - a[1]);

    const allTagPillsHtml = tags.map(([tag, count]) =>
      `<span class="knowledge-tag-pill" data-tag="${esc(tag)}" onclick="knowledgeFilterByTagSidebar('${esc(tag.replace(/'/g, "\\'"))}')">${esc(tag)} (${count})</span>`
    ).join("");

    sidebar.innerHTML = `
      <div class="contact-memory-search">
        <div class="memory-search-wrap">
          <input type="text" id="knowledge-search" placeholder="搜索卡片..." oninput="knowledgeFilterList()" class="memory-search-input">
          <span class="knowledge-filter-btn" id="knowledge-filter-btn" onclick="knowledgeToggleFilter(event)" title="标签筛选">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
          </span>
        </div>
        <div class="knowledge-tag-filters" id="knowledge-tag-filters" style="display:none;">${allTagPillsHtml}</div>
      </div>
      <div class="topic-list" id="knowledge-sidebar-list">
        ${cards.length ? _knowledgeSidebarListHtml(cards, "knowledgeSelectCard", pendingItems) : '<div class="memory-empty-sm">暂无卡片</div>'}
      </div>
    `;

    sidebar.classList.remove('is-loading-content');
    if (cards.length > 0) {
      knowledgeRenderEmptyDetail(main, "请选择左侧知识卡片");
    } else {
      main.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:12px;">
          <div class="memory-empty">暂无知识卡片</div>
          <button class="settings-btn" onclick="knowledgeShowCreateForm()">+ 新建卡片</button>
        </div>`;
      main.classList.remove('is-loading-content');
    }
  } catch (e) {
    main.innerHTML = '<div class="memory-empty">加载失败</div>';
    sidebar.classList.remove('is-loading-content');
    main.classList.remove('is-loading-content');
  }
}

function knowledgeRenderEmptyDetail(container, text) {
  if (!container) return;
  container.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:10px;text-align:center;color:var(--text-light);">
      <div class="memory-empty">${esc(text || "请选择知识卡片")}</div>
      <div style="font-size:12px;max-width:320px;line-height:1.6;">从左侧选择一张知识卡片查看、编辑或删除，也可以通过左侧列表上方的搜索和标签筛选快速定位。</div>
    </div>`;
  container.classList.remove('is-loading-content');
}

function knowledgeFilterList() {
  const q = document.getElementById("knowledge-search")?.value?.trim().toLowerCase() || "";
  const list = document.getElementById("knowledge-sidebar-list");
  if (!list) return;
  list.querySelectorAll(".topic-list-item").forEach(el => {
    const name = el.querySelector(".topic-list-name")?.textContent?.toLowerCase() || "";
    const tags = el.querySelector(".topic-list-meta")?.textContent?.toLowerCase() || "";
    el.style.display = (name.includes(q) || tags.includes(q)) ? "" : "none";
  });
  list.querySelectorAll(".knowledge-section").forEach(sec => {
    const hasVisible = sec.querySelector(".topic-list-item:not([style*='display: none'])");
    sec.style.display = hasVisible ? "" : "none";
  });
}

function knowledgeToggleFilter(e) {
  e.stopPropagation();
  var panel = document.getElementById("knowledge-tag-filters");
  var btn = document.getElementById("knowledge-filter-btn");
  if (!panel || !btn) return;
  if (panel.style.display === "none") {
    panel.style.display = "";
  } else {
    panel.style.display = "none";
  }
}

function _knowledgeUpdateFilterBtn() {
  var btn = document.getElementById("knowledge-filter-btn");
  if (!btn) return;
  var active = document.querySelector(".knowledge-tag-pill.active");
  if (active) { btn.classList.add("active"); }
  else { btn.classList.remove("active"); }
}

async function knowledgeFilterByTagSidebar(tag) {
  const pills = document.querySelectorAll(".knowledge-tag-pill");
  const target = document.querySelector(`.knowledge-tag-pill[data-tag="${tag}"]`);
  const isActive = target?.classList.contains("active");
  pills.forEach(p => p.classList.remove("active"));

  const sidebar = document.getElementById("memory-sidebar");
  const main = document.getElementById("memory-main");
  if (!sidebar || !main) return;

  if (isActive) {
    // 取消筛选：只清空状态+重新加载全部卡片，不重建 sidebar（避免折叠 tag 面板）
    _knowledgeUpdateFilterBtn();
    document.getElementById("knowledge-search").value = "";
    try {
      const resp = await apiGet("/api/knowledge/cards");
      const cards = resp.data?.cards || [];
      const list = document.getElementById("knowledge-sidebar-list");
      if (list) {
        list.innerHTML = cards.length ? _knowledgeSidebarListHtml(cards, "knowledgeSelectCard") : '<div class="memory-empty-sm">暂无卡片</div>';
      }
      knowledgeRenderEmptyDetail(main, cards.length > 0 ? "请选择左侧知识卡片" : "暂无卡片");
    } catch (e) { /* ignore */ }
    return;
  }

  target?.classList.add("active");
  _knowledgeUpdateFilterBtn();
  document.getElementById("knowledge-search").value = "";

  try {
    const resp = await apiGet(`/api/knowledge/cards?tag=${encodeURIComponent(tag)}`);
    const cards = resp.data?.cards || [];
    const list = document.getElementById("knowledge-sidebar-list");
    if (list) {
      list.innerHTML = cards.length ? _knowledgeSidebarListHtml(cards, "knowledgeSelectCard") : '<div class="memory-empty-sm">暂无匹配卡片</div>';
    }
    knowledgeRenderEmptyDetail(main, cards.length > 0 ? "请选择左侧知识卡片" : "暂无匹配卡片");
  } catch (e) { /* ignore */ }
}

function knowledgeShowCreateForm() {
  const main = document.getElementById("memory-main");
  if (!main) return;
  main.innerHTML = knowledgeCreateFormHtml();
}

function knowledgeCreateFormHtml(title, tags, content, permanent, contact) {
  const permChecked = permanent ? "checked" : "";
  const displayTags = tags || '';
  return `
    <div class="memory-card">
      <div class="memory-edit-form">
        <label>标题</label>
        <input id="knew-title" value="${esc(title || "")}" placeholder="卡片标题">
        <label>标签（逗号分隔）</label>
        <input id="knew-tags" value="${esc(displayTags)}" placeholder="e.g. 工具经验, NapCat, API限制">
        ${_renderContactSelector(contact)}
        <label>正文（支持 Markdown）</label>
        <textarea id="knew-content" rows="8" placeholder="卡片内容...">${esc(content || "")}</textarea>
        <label>永久保留</label>
        <div class="memory-edit-actions">
          <label class="toggle-switch" style="margin-right:auto;" title="开启后此卡片不受过期策略影响">
            <input type="checkbox" id="knew-permanent" ${permChecked}>
            <span class="toggle-slider"></span>
          </label>
          <button class="settings-btn" onclick="knowledgeCancelEdit()">取消</button>
          <button class="settings-btn-primary" onclick="knowledgeSaveCreate()">保存</button>
        </div>
      </div>
    </div>`;
}

async function knowledgeSaveCreate() {
  const title = document.getElementById("knew-title")?.value?.trim();
  const tagsStr = document.getElementById("knew-tags")?.value?.trim();
  const content = document.getElementById("knew-content")?.value?.trim();
  const permanent = document.getElementById("knew-permanent")?.checked || false;
  if (!title || !content) { alert("标题和正文不能为空"); return; }

  const tags = tagsStr ? tagsStr.split(/[,，]/).map(t => t.trim()).filter(Boolean) : [];
  const contact = _getKnowledgeContactValue(document);

  try {
    const resp = await apiPost("/api/knowledge/cards", { title, content, tags, permanent, contact });
    const newId = resp.data?.id;
    const sidebar = document.getElementById("memory-sidebar");
    const main = document.getElementById("memory-main");
    if (sidebar && main) {
      await loadKnowledgeTab(sidebar, main);
      if (newId) knowledgeSelectCard(newId);
    }
  } catch (e) {
    alert("创建失败：" + (e.message || "未知错误"));
  }
}

function knowledgeCancelEdit() {
  const sidebar = document.getElementById("memory-sidebar");
  const main = document.getElementById("memory-main");
  const selected = document.querySelector(".topic-list-item.selected");
  if (selected && sidebar && main) {
    knowledgeSelectCard(selected.dataset.kid);
  }
}

async function knowledgeSelectCard(cardId) {
  const list = document.getElementById("knowledge-sidebar-list");
  const main = document.getElementById("memory-main");
  if (!main) return;

  list?.querySelectorAll(".topic-list-item").forEach(el => el.classList.remove("selected"));
  const item = list?.querySelector(`[data-kid="${cardId}"]`);
  if (item) item.classList.add("selected");

  main.innerHTML = '<div class="loading-spinner loading-lg"></div>';
  try {
    const resp = await apiGet(`/api/knowledge/cards/${cardId}`);
    const card = resp.data;
    if (!card) { 
        main.innerHTML = '<div class="memory-empty">卡片不存在</div>'; 
        main.classList.remove('is-loading-content');
        return; 
    }
    knowledgeRenderDetail(main, card);
  } catch (e) {
    main.innerHTML = '<div class="memory-empty">加载失败</div>';
    main.classList.remove('is-loading-content');
  }
}

function knowledgeRenderDetail(container, card) {
  const t = _renderTagsHtml(card);
  const date = card.updated_at ? new Date(card.updated_at * 1e3).toLocaleString("zh-CN") : "";
  const bodyHtml = card.content ? simpleMarkdown(card.content) : "";
  container.innerHTML = `
    <div class="topic-card">
      <div class="topic-content" style="flex:1;min-width:0;">
        <div class="topic-card-header">
          <div class="topic-card-name">${esc(card.title)}</div>
          <span style="font-size:10px;color:var(--text-light);margin-left:auto;margin-right:8px;flex-shrink:0;">${date}</span>
          <div class="topic-actions">
            <button class="topic-icon-btn" onclick="knowledgeEditCard('${card.id}')" title="编辑"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg></button>
            <button class="topic-icon-btn" onclick="knowledgeDeleteCard('${card.id}')" title="删除"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
          </div>
        </div>
        ${(t.system || t.user) ? `<div class="topic-card-meta"><span>${t.system}${t.system && t.user ? ' ' : ''}${t.user}</span></div>` : ''}
        <div class="knowledge-card-body">${bodyHtml}</div>
      </div>
    </div>`;
    container.classList.remove('is-loading-content');
}

// ========== CRUD 操作 ==========

async function knowledgeEditCard(cardId) {
  const main = document.getElementById("memory-main");
  if (!main) return;
  try {
    const resp = await apiGet(`/api/knowledge/cards/${cardId}`);
    const card = resp.data;
    if (!card) return;
    main.innerHTML = knowledgeCreateFormHtml(card.title, (card.tags || []).join(", "), card.content, card.permanent, card.contact);
    const saveBtn = main.querySelector(".memory-edit-actions .settings-btn-primary");
    if (saveBtn) {
      saveBtn.setAttribute("onclick", `knowledgeSaveUpdate('${cardId}')`);
    }
  } catch (e) { alert("加载失败"); }
}

async function knowledgeSaveUpdate(cardId) {
  const title = document.getElementById("knew-title")?.value?.trim();
  const tagsStr = document.getElementById("knew-tags")?.value?.trim();
  const content = document.getElementById("knew-content")?.value?.trim();
  const permanent = document.getElementById("knew-permanent")?.checked || false;
  const contact = _getKnowledgeContactValue(document);
  if (!title || !content) { alert("标题和正文不能为空"); return; }

  const tags = tagsStr ? tagsStr.split(/[,，]/).map(t => t.trim()).filter(Boolean) : [];

  try {
    await apiPut(`/api/knowledge/cards/${cardId}`, { title, content, tags, permanent, contact });
    await knowledgeReloadSidebar(cardId);
    knowledgeSelectCard(cardId);
  } catch (e) {
    alert("保存失败：" + (e.message || "未知错误"));
  }
}

// 仅刷新侧边栏列表（保留 tag 筛选 / 搜索状态），不触发自动选中首张卡片
async function knowledgeReloadSidebar(cardId) {
  const sidebar = document.getElementById("memory-sidebar");
  if (!sidebar) return;
  try {
    const activePill = document.querySelector(".knowledge-tag-pill.active");
    const tag = activePill?.dataset.tag;
    const url = tag ? `/api/knowledge/cards?tag=${encodeURIComponent(tag)}` : "/api/knowledge/cards";
    const resp = await apiGet(url);
    const cards = resp.data?.cards || [];
    const list = sidebar.querySelector("#knowledge-sidebar-list");
    if (list) {
      list.innerHTML = cards.length ? _knowledgeSidebarListHtml(cards, "knowledgeSelectCard") : '<div class="memory-empty-sm">暂无卡片</div>';
    }
    if (cardId) {
      const item = list?.querySelector(`[data-kid="${cardId}"]`);
      if (item) item.classList.add("selected");
    }
  } catch (e) { /* ignore */ }
}

async function knowledgeDeleteCard(cardId) {
  if (!confirm("确定要删除这张卡片吗？")) return;
  try {
    await apiDelete(`/api/knowledge/cards/${cardId}?force=true`);
    const sidebar = document.getElementById("memory-sidebar");
    const main = document.getElementById("memory-main");
    if (sidebar && main) loadKnowledgeTab(sidebar, main);
  } catch (e) {
    if (e.message.startsWith("[404]")) {
      showToast("卡片已不存在，列表已刷新");
      const sidebar = document.getElementById("memory-sidebar");
      const main = document.getElementById("memory-main");
      if (sidebar && main) loadKnowledgeTab(sidebar, main);
    } else {
      alert("删除失败: " + e.message);
    }
  }
}


// ========== 嵌入记忆管理（供 ai-memory.js 调用）==========

// 在用户记忆 tab 中渲染知识卡片
async function knowledgeRenderUserCards(container) {
  try {
    const resp = await apiGet("/api/knowledge/cards?contact=user");
    const cards = resp.data?.cards || [];
    if (!cards.length) {
      container.innerHTML = '<div class="memory-empty-sm">暂无知识卡片</div>';
      return;
    }
    const cardItemHtml = (c) => {
      const t = _renderTagsHtml(c, false);
      const hasTags = t.system || t.user;
      return `
      <div class="topic-item" data-card-title="${esc(c.title.toLowerCase())}" data-card-tags="${esc((c.tags || []).join(' ').toLowerCase())}">
        <div class="topic-content">
          <div class="topic-item-name">${esc(c.title)}</div>
          ${hasTags ? `<div class="memory-points">${t.system}${t.system && t.user ? ' ' : ''}${t.user}</div>` : ""}
          <div class="topic-item-summary">${esc(truncateText(c.content || "", 80))}</div>
        </div>
        <div class="topic-actions">
          <button class="topic-icon-btn" onclick="knowledgeDeleteInline('${c.id}', knowledgeRenderUserCards, document.getElementById('user-knowledge-cards'))" title="删除"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
          <button class="topic-icon-btn" onclick="knowledgeEditInline('${c.id}', this)" title="编辑"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg></button>
        </div>
      </div>`; };
    const arrow = '<svg class="collapse-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
    const permanent = cards.filter(c => c.permanent);
    const temporary = cards.filter(c => !c.permanent);
    container.innerHTML = `
      ${_renderTagFilterHtml(cards, 'user')}
      <div class="knowledge-section" id="ks-permanent">
        <div class="knowledge-section-header" onclick="toggleKnowledgeSection('permanent')">${arrow}<span>永久保留</span><span class="contact-count">${permanent.length}</span></div>
        <div class="knowledge-section-body">${permanent.length ? permanent.map(cardItemHtml).join("") : '<div class="memory-empty-sm">暂无</div>'}</div>
      </div>
      <div class="knowledge-section" id="ks-temporary">
        <div class="knowledge-section-header" onclick="toggleKnowledgeSection('temporary')">${arrow}<span>临时卡片</span><span class="contact-count">${temporary.length}</span></div>
        <div class="knowledge-section-body">${temporary.length ? temporary.map(cardItemHtml).join("") : '<div class="memory-empty-sm">暂无</div>'}</div>
      </div>`;
  } catch (e) {
    container.innerHTML = '<div class="memory-empty-sm">加载失败</div>';
  }
}

// 在联系人记忆 tab 中渲染知识卡片
async function knowledgeRenderContactCards(container, contactName) {
  try {
    const resp = await apiGet(`/api/knowledge/cards?contact=${encodeURIComponent(contactName)}`);
    const cards = resp.data?.cards || [];
    if (!cards.length) {
      container.innerHTML = '<div class="memory-empty-sm">暂无知识卡片</div>';
      return;
    }
    const cardItemHtml = (c) => {
      const t = _renderTagsHtml(c, false);
      const hasTags = t.system || t.user;
      return `
      <div class="topic-item" data-card-title="${esc(c.title.toLowerCase())}" data-card-tags="${esc((c.tags || []).join(' ').toLowerCase())}">
        <div class="topic-content">
          <div class="topic-item-name">${esc(c.title)}</div>
          ${hasTags ? `<div class="memory-points">${t.system}${t.system && t.user ? ' ' : ''}${t.user}</div>` : ""}
          <div class="topic-item-summary">${esc(truncateText(c.content || "", 80))}</div>
        </div>
        <div class="topic-actions">
          <button class="topic-icon-btn" onclick="knowledgeDeleteInline('${c.id}', knowledgeRenderContactCards, document.getElementById('contact-knowledge-cards'), '${esc(contactName.replace(/'/g, "\\'"))}')" title="删除"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
          <button class="topic-icon-btn" onclick="knowledgeEditInline('${c.id}', this)" title="编辑"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg></button>
        </div>
      </div>`; };
    const arrow = '<svg class="collapse-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
    const permanent = cards.filter(c => c.permanent);
    const temporary = cards.filter(c => !c.permanent);
    container.innerHTML = `
      ${_renderTagFilterHtml(cards, 'contact')}
      <div class="knowledge-section" id="ks-permanent">
        <div class="knowledge-section-header" onclick="toggleKnowledgeSection('permanent')">${arrow}<span>永久保留</span><span class="contact-count">${permanent.length}</span></div>
        <div class="knowledge-section-body">${permanent.length ? permanent.map(cardItemHtml).join("") : '<div class="memory-empty-sm">暂无</div>'}</div>
      </div>
      <div class="knowledge-section" id="ks-temporary">
        <div class="knowledge-section-header" onclick="toggleKnowledgeSection('temporary')">${arrow}<span>临时卡片</span><span class="contact-count">${temporary.length}</span></div>
        <div class="knowledge-section-body">${temporary.length ? temporary.map(cardItemHtml).join("") : '<div class="memory-empty-sm">暂无</div>'}</div>
      </div>`;
  } catch (e) {
    container.innerHTML = '<div class="memory-empty-sm">加载失败</div>';
  }
}

// ========== 内联操作 ==========

async function knowledgeDeleteInline(cardId, renderFn, container, ...extraArgs) {
  if (!confirm("确定要删除这张卡片吗？")) return;
  try {
    await apiDelete(`/api/knowledge/cards/${cardId}?force=true`);
    if (renderFn && container) renderFn(container, ...extraArgs);
  } catch (e) {
    if (e.message.startsWith("[404]")) {
      showToast("卡片已不存在，列表已刷新");
      if (renderFn && container) renderFn(container, ...extraArgs);
    } else {
      alert("删除失败: " + e.message);
    }
  }
}

async function knowledgeTogglePermanent(cardId) {
  try {
    const resp = await apiGet(`/api/knowledge/cards/${cardId}`);
    const card = resp.data;
    if (!card) return;
    const newState = !card.permanent;
    await apiPut(`/api/knowledge/cards/${cardId}`, { permanent: newState });

    const pageContent = document.getElementById("page-content");
    const main = document.getElementById("memory-main");
    const sidebar = document.getElementById("memory-sidebar");
    const isKnowledgePage = pageContent?.querySelector(".knowledge-page");
    const isMemoryPage = pageContent?.querySelector(".memory-page");

    if ((isKnowledgePage || isMemoryPage) && sidebar && main) {
      const activeTab = document.querySelector(".memory-tab.active");
      const isKnowledgeTab = isKnowledgePage || activeTab?.dataset.tab === "knowledge";
      if (isKnowledgeTab) {
        const activePill = document.querySelector(".knowledge-tag-pill.active");
        const tag = activePill?.dataset.tag;
        const url = tag ? `/api/knowledge/cards?tag=${encodeURIComponent(tag)}` : "/api/knowledge/cards";
        const resp2 = await apiGet(url);
        const cards = resp2.data?.cards || [];
        const list = document.getElementById("knowledge-sidebar-list");
        if (list) {
          list.innerHTML = cards.length ? _knowledgeSidebarListHtml(cards, "knowledgeSelectCard") : '<div class="memory-empty-sm">暂无卡片</div>';
        }
        const item = sidebar.querySelector(`.topic-list-item[data-kid="${cardId}"]`);
        if (item) {
          item.classList.add("selected");
          item.scrollIntoView({ block: "nearest" });
        }
      } else if (activeTab && typeof loadMemoryTab === "function") {
        await loadMemoryTab(activeTab.dataset.tab);
        const item = sidebar.querySelector(`.topic-list-item[data-kid="${cardId}"]`);
        if (item) item.scrollIntoView({ block: "nearest" });
      }
    }
  } catch (e) { alert("切换失败"); }
}

async function knowledgeEditInline(cardId, btn) {
  const item = btn.closest(".topic-item") || btn.closest(".topic-card");
  if (!item) return;
  const origHtml = item.innerHTML;
  try {
    const resp = await apiGet(`/api/knowledge/cards/${cardId}`);
    const card = resp.data;
    if (!card) return;
    const permChecked = card.permanent ? "checked" : "";
    // tags 只存用户标签，无需过滤
    const formHtml = `
      <div class="memory-edit-form compact" style="flex:1;min-width:0;">
        <label>标题</label>
        <input class="ke-name" value="${esc(card.title)}">
        <label>标签（逗号分隔）</label>
        <input class="ke-tags" value="${esc((card.tags || []).join(', '))}">
        ${_renderContactSelector(card.contact)}
        <label>正文</label>
        <textarea class="ke-content" rows="4">${esc(card.content || "")}</textarea>
        <label>永久保留</label>
        <div class="memory-edit-actions">
          <label class="toggle-switch" style="margin-right:auto;" title="开启后此卡片不受过期策略影响">
            <input type="checkbox" class="ke-permanent" ${permChecked}>
            <span class="toggle-slider"></span>
          </label>
          <button class="settings-btn" id="ke-cancel-btn">取消</button>
          <button class="settings-btn-primary" onclick="knowledgeSaveInlineEdit('${cardId}', this)">保存</button>
        </div>
      </div>`;
    item.innerHTML = formHtml;
    document.getElementById("ke-cancel-btn").onclick = function() { item.innerHTML = origHtml; };
  } catch (e) { alert("加载失败"); }
}

async function knowledgeSaveInlineEdit(cardId, btn) {
  const form = btn.closest(".memory-edit-form");
  if (!form) return;
  const title = form.querySelector(".ke-name")?.value?.trim();
  const tagsStr = form.querySelector(".ke-tags")?.value?.trim();
  const content = form.querySelector(".ke-content")?.value?.trim();
  const permanent = form.querySelector(".ke-permanent")?.checked || false;
  const contact = _getKnowledgeContactValue(form);
  if (!title || !content) { alert("标题和正文不能为空"); return; }

  const tags = tagsStr ? tagsStr.split(/[,，]/).map(t => t.trim()).filter(Boolean) : [];

  try {
    await apiPut(`/api/knowledge/cards/${cardId}`, { title, content, tags, permanent, contact });
    const pageContent = document.getElementById("page-content");
    if (pageContent?.querySelector(".knowledge-page")) {
      knowledgeSelectCard(cardId);
      loadKnowledgeList();
    } else {
      const activeTab = document.querySelector(".memory-tab.active");
      if (activeTab) loadMemoryTab(activeTab.dataset.tab);
    }
  } catch (e) {
    alert("保存失败：" + (e.message || "未知错误"));
  }
}

// ========== 用户知识卡片创建表单 ==========

function knowledgeShowUserCreateForm(container) {
  if (container.querySelector(".memory-edit-form")) return;
  const form = document.createElement("div");
  form.className = "memory-edit-form compact";
  form.innerHTML = `
    <label>标题</label>
    <input class="ke-name" placeholder="卡片标题">
    <label>标签（逗号分隔）</label>
    <input class="ke-tags" placeholder="e.g. 工具经验, NapCat">
    <label>正文</label>
    <textarea class="ke-content" rows="4" placeholder="卡片内容..."></textarea>
    <label>永久保留</label>
    <div class="memory-edit-actions">
      <label class="toggle-switch" style="margin-right:auto;" title="开启后此卡片不受过期策略影响">
        <input type="checkbox" class="ke-permanent">
        <span class="toggle-slider"></span>
      </label>
      <button class="settings-btn" onclick="this.closest('.memory-edit-form').remove()">取消</button>
      <button class="settings-btn-primary" onclick="knowledgeSaveUserNewCard(this)">保存</button>
    </div>`;
  container.appendChild(form);
}

async function knowledgeSaveUserNewCard(btn) {
  const form = btn.closest(".memory-edit-form");
  if (!form) return;
  const title = form.querySelector(".ke-name")?.value?.trim();
  const tagsStr = form.querySelector(".ke-tags")?.value?.trim();
  const content = form.querySelector(".ke-content")?.value?.trim();
  const permanent = form.querySelector(".ke-permanent")?.checked || false;
  if (!title || !content) { alert("标题和正文不能为空"); return; }

  const tags = tagsStr ? tagsStr.split(/[,，]/).map(t => t.trim()).filter(Boolean) : [];

  try {
    await apiPost("/api/knowledge/cards", { title, content, tags, permanent, contact: "user" });
    const container = document.getElementById("user-knowledge-cards");
    if (container) knowledgeRenderUserCards(container);
  } catch (e) {
    alert("创建失败：" + (e.message || "未知错误"));
  }
}

function knowledgeShowContactCreateForm(container, contactName) {
  if (container.querySelector(".memory-edit-form")) return;
  const form = document.createElement("div");
  form.className = "memory-edit-form compact";
  form.innerHTML = `
    <label>标题</label>
    <input class="ke-name" placeholder="卡片标题">
    <label>标签（逗号分隔）</label>
    <input class="ke-tags" placeholder="e.g. 工具经验, NapCat">
    <label>正文</label>
    <textarea class="ke-content" rows="4" placeholder="卡片内容..."></textarea>
    <label>永久保留</label>
    <div class="memory-edit-actions">
      <label class="toggle-switch" style="margin-right:auto;" title="开启后此卡片不受过期策略影响">
        <input type="checkbox" class="ke-permanent">
        <span class="toggle-slider"></span>
      </label>
      <button class="settings-btn" onclick="this.closest('.memory-edit-form').remove()">取消</button>
      <button class="settings-btn-primary" onclick="knowledgeSaveContactNewCard(this, '${esc(contactName.replace(/'/g, "\\'"))}')">保存</button>
    </div>`;
  container.appendChild(form);
}

async function knowledgeSaveContactNewCard(btn, contactName) {
  const form = btn.closest(".memory-edit-form");
  if (!form) return;
  const title = form.querySelector(".ke-name")?.value?.trim();
  const tagsStr = form.querySelector(".ke-tags")?.value?.trim();
  const content = form.querySelector(".ke-content")?.value?.trim();
  const permanent = form.querySelector(".ke-permanent")?.checked || false;
  if (!title || !content) { alert("标题和正文不能为空"); return; }

  const tags = tagsStr ? tagsStr.split(/[,，]/).map(t => t.trim()).filter(Boolean) : [];

  try {
    await apiPost("/api/knowledge/cards", { title, content, tags, permanent, contact: contactName });
    const container = document.getElementById("contact-knowledge-cards");
    if (container) knowledgeRenderContactCards(container, contactName);
  } catch (e) {
    alert("创建失败：" + (e.message || "未知错误"));
  }
}

// ========== 简单 Markdown 渲染 ==========

function simpleMarkdown(text) {
  if (!text) return "";
  let html = esc(text);

  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    code = code.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<pre><code>${code.trim()}</code></pre>`;
  });

  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  html = html.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h2>$1</h2>');

  html = html.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  html = html.replace(/^---$/gm, '<hr>');
  html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');
  html = html.replace(/<\/blockquote>\n<blockquote>/g, '\n');

  html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');
  html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
  html = html.replace(/<\/li>\n<li>/g, '</li><li>');
  html = html.replace(/((?:<li>.*?<\/li>)+)/g, '<ul>$1</ul>');

  html = html.replace(/\n\n+/g, '</p><p>');
  html = html.replace(/\n/g, '<br>');
  html = '<p>' + html + '</p>';

  return html;
}

// ========== 工具函数 ==========

function truncateText(text, maxLen) {
  if (!text) return "";
  const plain = text.replace(/\n/g, " ").trim();
  return plain.length > maxLen ? plain.slice(0, maxLen) + "…" : plain;
}

async function apiPut(url, body) {
  const resp = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.detail || resp.statusText);
  }
  return resp.json();
}

async function apiDelete(url) {
  const resp = await fetch(url, { method: "DELETE" });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error("[" + resp.status + "] " + (err.detail || resp.statusText));
  }
    return resp.json();
}

// ========== 待确认操作 ==========

async function confirmPendingAction(actionId) {
  try {
    var resp = await fetch("/api/knowledge/pending/" + encodeURIComponent(actionId) + "/confirm", { method: "POST" });
    if (!resp.ok) {
      var err = await resp.json().catch(() => ({}));
      showToast("确认失败: " + (err.detail || "未知错误"));
      return;
    }
    showToast("已确认");
    // 刷新知识卡片 tab
    var sidebar = document.getElementById("memory-sidebar");
    var main = document.getElementById("memory-main");
    if (sidebar && main) loadKnowledgeTab(sidebar, main);
    _updateNavBadge();
  } catch(e) {
    showToast("确认失败: " + (e.message || "网络错误"));
  }
}

async function rejectPendingAction(actionId) {
  try {
    var resp = await fetch("/api/knowledge/pending/" + encodeURIComponent(actionId) + "/reject", { method: "POST" });
    if (!resp.ok) {
      var err = await resp.json().catch(() => ({}));
      showToast("拒绝失败: " + (err.detail || "未知错误"));
      return;
    }
    showToast("已拒绝");
    var sidebar = document.getElementById("memory-sidebar");
    var main = document.getElementById("memory-main");
    if (sidebar && main) loadKnowledgeTab(sidebar, main);
    _updateNavBadge();
  } catch(e) {
    showToast("拒绝失败: " + (e.message || "网络错误"));
  }
}

// ========== 导航栏小红点 ==========

async function _updateNavBadge() {
  var btn = document.querySelector('.nav-btn[data-page="memory"]');
  if (!btn) return;
  var existing = btn.querySelector(".nav-badge");
  try {
    var resp = await fetch("/api/knowledge/pending-count");
    var data = await resp.json();
    var count = data.data?.count || 0;
    if (count > 0) {
      if (!existing) {
        existing = document.createElement("span");
        existing.className = "nav-badge";
        btn.appendChild(existing);
      }
      existing.textContent = count > 99 ? "99+" : count;
      existing.style.display = "";
    } else {
      if (existing) existing.style.display = "none";
    }
  } catch(e) {
    if (existing) existing.style.display = "none";
  }
}

// 页面加载后初始化红点
(function() {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function() { setTimeout(_updateNavBadge, 1000); });
  } else {
    setTimeout(_updateNavBadge, 1000);
  }
  // 每 60 秒轮询一次
  setInterval(_updateNavBadge, 60000);
})();
