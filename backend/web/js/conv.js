async function loadConversations() {
  const result = await apiGet("/api/conversations");
  const apiConvs = result.data || [];
  const tempConvs = conversations.filter((c) => c.isTemp);
  // NapCat 断连时 API 返回空列表，保留已有会话（避免只剩临时对话）
  if (apiConvs.length === 0 && window._napcatOk === false && conversations.length > 0) {
    // 不替换，保持现有列表
  } else {
    conversations = apiConvs;
  }
  tempConvs.forEach((tc) => {
    if (!conversations.find((c) => pk(c.type, c.id) === pk(tc.type, tc.id))) {
      conversations.push(tc);
    }
  });
  conversations.forEach((c) => {
    if (c.type === "private") {
      const n = c.remark || c.name;
      if (n) cacheNick(c.id, n);
    }
  });
  saveLocal();
  sortAndRenderConvList();
  fetchUserStatuses();
  startStatusPolling();
}
let convFilter = "all";
let searchKeyword = "";
function buildConvItemInnerHTML(conv, key, activeKey, isPinned, unread) {
  const last = convLastMsg[key];
  const displayName = getTempConvDisplayName(conv);
  const notifyMode = getNotifyMode(key);
  
  return `
      <div class="conv-avatar-wrap">
        <img class="conv-avatar" loading="lazy" decoding="async" ${avatarImgAttrs(conv.type, conv.id, 100)} onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2238%22 height=%2238%22><rect width=%2238%22 height=%2238%22 fill=%22%23ddd%22 rx=%226%22/></svg>'" alt="">
        ${unread > 0 ? `<span class="conv-badge">${unread > 99 ? "99+" : unread}</span>` : ""}
      </div>
      <div class="conv-info">
        <span class="conv-name">${esc(displayName)}${conv.type === "group" ? ` <span class="conv-member-count">(${conv.member_count || "?"})</span>` : ""}</span>
        ${(() => {
    const aiOn = typeof aiListenConvs !== 'undefined' && (aiListenConvs[key] ?? false);
    const aiMark = aiOn ? '<span class="conv-ai-mark" title="自动记忆整理已开启"><i class="conv-ai-icon"></i></span>' : "";
    let notifyHtml = "";
    if (conv.type === "group") {
      if (notifyMode === "all") notifyHtml = `<i class="conv-notifyall-icon"></i>`;
      else if (notifyMode === "mute") notifyHtml = `<i class="conv-muted-icon"></i>`;
    }
    const combined = aiMark + notifyHtml;
    return combined ? `<span class="conv-top-right">${combined}</span>` : "";
  })()}
        <span class="conv-preview">${last && last.isPoke ? "\u{1F449} " : ""}${esc(last ? (conv.type === "group" && last.sender_name && !last.sender_name.includes("我") ? last.sender_name + ": " : "") + cleanPreview(last.text).slice(0, 25) : "")}</span>
        <span class="conv-time">${last ? formatTime(last.time) : ""}</span>
      </div>`;
}
function sortAndRenderConvList() {
  let list = [...conversations];
  if (convFilter === "private") list = list.filter((c) => c.type === "private");
  else if (convFilter === "group") list = list.filter((c) => c.type === "group");
  if (searchKeyword) {
    const k = searchKeyword.toLowerCase();
    list = list.filter((c) => (c.name || "").toLowerCase().includes(k) || (c.remark || "").toLowerCase().includes(k));
  }
  list.sort((a, b) => {
    const aKey = pk(a.type, a.id);
    const bKey = pk(b.type, b.id);
    const aPinned = convPinned.has(aKey) ? 1 : 0;
    const bPinned = convPinned.has(bKey) ? 1 : 0;
    if (aPinned !== bPinned) return bPinned - aPinned;
    const aLast = convLastMsg[aKey];
    const bLast = convLastMsg[bKey];
    return (bLast ? bLast.time : 0) - (aLast ? aLast.time : 0);
  });
  const container = document.getElementById("conv-list");
  const existing = new Map();
  Array.from(container.children).forEach((el) => {
    if (el.dataset && el.dataset.key) existing.set(el.dataset.key, el);
  });
  const liveKeys = new Set();
  list.forEach((conv) => {
    const key = pk(conv.type, conv.id);
    liveKeys.add(key);
    const activeKey = currentPeer ? pk(currentPeer.type, currentPeer.id) : "";
    const isPinned = convPinned.has(key);
    const unread = convUnread[key] || 0;
    let div = existing.get(key);
    if (!div) div = document.createElement("div");
    div.className = "conv-item" + (key === activeKey ? " active" : "") + (isPinned ? " pinned" : "");
    div.dataset.key = key;
    div.dataset.convType = conv.type;
    div.dataset.convId = conv.id;
    if (conv.type === "private") div.dataset.uid = conv.id;
    else delete div.dataset.uid;
    div.onclick = (e) => {
      if (e.target.closest(".conv-avatar")) {
        openProfileModal(conv.type, conv.id, e.target.closest(".conv-avatar"));
        return;
      }
      openConversation(conv);
    };
    div.oncontextmenu = (e) => showConvContextMenu(e, conv, key);
    const html = buildConvItemInnerHTML(conv, key, activeKey, isPinned, unread);
    if (div.dataset.renderSig !== html) {
      const oldAvatar = div.querySelector(".conv-avatar");
      const oldAvatarSrc = oldAvatar ? oldAvatar.getAttribute("src") : "";
      div.innerHTML = html;
      const newAvatar = div.querySelector(".conv-avatar");
      if (oldAvatar && newAvatar && oldAvatarSrc === newAvatar.getAttribute("src")) {
        newAvatar.replaceWith(oldAvatar);
      }
      observeCachedAvatars(div);
      div.dataset.renderSig = html;
    }
    container.appendChild(div);
  });
  existing.forEach((el, key) => {
    if (!liveKeys.has(key)) el.remove();
  });
}
async function openConversation(conv) {
  // 从子页面切回聊天视图
  document.getElementById("chat-view").style.display = "";
  document.getElementById("conv-panel").style.display = "";
  document.getElementById("page-content").style.display = "none";
  // 切换时只临时隐藏，避免旧会话辅助串到新会话；状态按会话保留。
  if (typeof hideAssistBarOnly === "function") hideAssistBarOnly();
  // 退出旧会话前触发记忆整理（自动记忆整理开启时）
  if (currentPeer && typeof aiListenConvs !== 'undefined') {
    const oldKey = pk(currentPeer.type, currentPeer.id);
    if (aiListenConvs[oldKey] ?? false) {
      // 先同步DOM消息到缓存，再触发整理（真正触发AI时才记debug日志）
      const container = document.getElementById("chat-messages");
      if (container) {
        const msgs = container.querySelectorAll(".msg-wrap");
        const parsed = Array.from(msgs).map((m) => {
          const isSelf = m.classList.contains("self");
          return {
            sender_id: isSelf ? "me" : m.dataset.userId || "",
            sender_name: isSelf ? "\u6211" : m.dataset.senderName || m.querySelector(".msg-sender")?.textContent?.trim() || "",
            text: m.dataset.preview || m.querySelector(".msg-bubble")?.textContent?.trim() || "",
            time: parseInt(m.dataset.msgTime || "0", 10),
            message_id: m.dataset.msgId || null
          };
        }).filter((m) => m.text);
        // 同步消息缓存（记忆整理由后端新消息事件自动触发）
        fetch("/api/ai/sync-messages", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({conv_key: oldKey, messages: parsed})
        }).catch(() => {});
      }
    }
  }

  if (_promptsEditing) {
    if (_promptsSavePromise) {
      _promptsSavePromise.catch(function(){});
    } else {
      var content = document.getElementById("prompts-editor")?.value;
      if (content) autoSavePrompt(content).catch(function(){});
    }
    _promptsEditing = null;
  }
  saveDraft();
  hideFacePanel();
  const profileModal = document.getElementById("profile-modal");
  if (profileModal) {
    profileModal.style.display = "none";
    profileModal.classList.remove("open");
  }
  if (typeof closeAllMemoryDetails === "function") closeAllMemoryDetails();
  const subCard = document.getElementById("profile-card-sub");
  if (subCard) subCard.style.display = "none";
  profileSubOpen = false;
  if (multiSelectMode) cancelMultiSelect();
  const key = pk(conv.type, conv.id);
  if (convUnread[key]) {
    delete convUnread[key];
    saveLocal();
  }
  currentPeer = { type: conv.type, id: conv.id, name: getTempConvDisplayName(conv), avatar: conv.avatar, group_id: conv.group_id, isTemp: conv.isTemp };
  if (typeof restoreAssistBarForCurrentConversation === "function") restoreAssistBarForCurrentConversation();
  document.getElementById("chat-empty").style.display = "none";
  document.getElementById("chat-content").style.display = "flex";
  const mainRow = document.getElementById("chat-main-row");
  if (mainRow) mainRow.style.display = "flex";
  document.getElementById("chat-header-name").textContent = currentPeer.name;
  const hStatus = document.getElementById("chat-header-status");
  if (conv.type === "private" && !conv.isTemp) {
    const cached = userStatusCache[conv.id];
    const s = getUserStatusLabel(cached ? cached.status : 0);
    hStatus.innerHTML = `<span class="conv-status-dot ${s.cls}"></span>${s.label}`;
    hStatus.style.display = "";
    fetchSingleStatus(conv.id);
  } else {
    hStatus.style.display = "none";
  }
  updateNotifyModeBtn();
  if (typeof loadListenState === "function") {
    if (typeof loadAllListenStates === "function") loadAllListenStates();
    loadListenState();
  }
  earliestSeq = null;
  earliestMsgId = null;
  loadedCount = 20;
  noMoreHistory = false;
  sortAndRenderConvList();
  await loadMessages(conv.type, conv.id);
  if (conv.type === "group") loadGroupMembers(conv.id);
  restoreDraft();
  if (typeof syncConversationMemory === "function" && (aiListenConvs[pk(conv.type, conv.id)] ?? false)) {
    setTimeout(() => syncConversationMemory(), 500);
  }
}
async function loadMessages(type, id) {
  initialLoading = true;
  const loadKey = pk(type, id);
  const container = document.getElementById("chat-messages");
  container.innerHTML = "";
  lastTimeDivider = 0;
  let cachedMsgs = [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MSGS);
    if (raw) {
      const allCache = JSON.parse(raw);
      cachedMsgs = allCache[loadKey] || [];
    }
  } catch (e) {
  }
  if (cachedMsgs.length > 0) {
    cachedMsgs.forEach((m) => {
      if (m.sender) cacheNick(m.user_id, m.sender.card || m.sender.nickname);
    });
    const first = cachedMsgs[0];
    earliestMsgId = first.message_id || null;
    if (!noMoreHistory) {
      const more = document.createElement("div");
      more.id = "load-more";
      more.textContent = "\u52A0\u8F7D\u66F4\u65E9\u7684\u6D88\u606F";
      more.onclick = loadOlderMessages;
      container.appendChild(more);
    }
    cachedMsgs.forEach((msg) => {
      maybeTimeDivider(msg.time);
      renderMessage(msg);
    });
    replayPokeRecords(type, id);
    scrollToBottom();
  } else {
    container.innerHTML = '<div class="loading-indicator"><div class="loading-spinner"></div><span>' + t("loading") + "</span></div>";
  }
  const path = type === "private" ? `/api/messages/private/${id}?count=${loadedCount}` : `/api/messages/group/${id}?count=${loadedCount}`;
  const result = await apiGet(path);
  if (!currentPeer || pk(currentPeer.type, currentPeer.id) !== loadKey) return;
  const messages = result.data || [];
  if (messages.length > 0) {
    const cachedSig = cachedMsgs.map((m) => m.message_id || `${m.time}:${m.raw_message || ""}`).join("|");
    const messageSig = messages.map((m) => m.message_id || `${m.time}:${m.raw_message || ""}`).join("|");
    const last = messages[messages.length - 1];
    convLastMsg[pk(type, id)] = { time: last.time, text: last.raw_message || "", sender_name: last.sender ? (last.sender.card || last.sender.nickname || "") : "" };
    messages.forEach((m) => {
      if (m.sender) cacheNick(m.user_id, m.sender.card || m.sender.nickname);
    });
    earliestMsgId = messages[0].message_id || null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY_MSGS);
      const allCache = raw ? JSON.parse(raw) : {};
      allCache[loadKey] = messages;
      localStorage.setItem(STORAGE_KEY_MSGS, JSON.stringify(allCache));
    } catch (e) {
    }
    if (cachedMsgs.length > 0 && cachedSig === messageSig) {
      setTimeout(() => {
        initialLoading = false;
      }, 500);
      checkFileCacheStatus();
      return;
    }
    container.innerHTML = "";
    lastTimeDivider = 0;
    if (!noMoreHistory) {
      const more = document.createElement("div");
      more.id = "load-more";
      more.textContent = "\u52A0\u8F7D\u66F4\u65E9\u7684\u6D88\u606F";
      more.onclick = loadOlderMessages;
      container.appendChild(more);
    }
    messages.forEach((msg) => {
      maybeTimeDivider(msg.time);
      renderMessage(msg);
    });
    replayPokeRecords(type, id);
    scrollToBottom();
  }
  setTimeout(() => {
    initialLoading = false;
  }, 500);
  checkFileCacheStatus();
}
