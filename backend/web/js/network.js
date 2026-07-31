async function apiGet(p) {
  const resp = await fetch(p);
  if (!resp.ok) throw new Error(await resp.text());
  return resp.json();
}
async function apiGetText(p) {
  const resp = await fetch(p);
  if (!resp.ok) throw new Error(await resp.text());
  return resp.text();
}
async function apiPut(p, b) {
  const resp = await fetch(p, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const text = await resp.text();
  if (!resp.ok) throw new Error(text || t("save_failed"));
  return text;
}
async function apiPost(p, b) {
  const resp = await fetch(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.detail || data.error || JSON.stringify(data));
  return data;
}
function apiPostWithProgress(path, body, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        const pct = Math.round(e.loaded / e.total * 100);
        onProgress(pct);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          resolve(xhr.responseText);
        }
      } else {
        reject(new Error(`HTTP ${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error(t("network_err")));
    xhr.send(JSON.stringify(body));
  });
}
function connectWS() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}/ws/messages`);
  ws.onopen = () => {
    loadConversations();
    apiGet("/api/status").then((s) => updateConn(s.napcat_connected, s.self_id)).catch(() => {
    });
  };
  ws.onclose = () => {
    setTimeout(connectWS, 3e3);
  };
  ws.onerror = () => {
  };
  ws.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data);
      handleWSEvent(data);
    } catch (err) {
      console.error("WS parse error:", err);
    }
  };
}
function handleWSEvent(data) {
  if (data.type === "status") {
    updateConn(data.napcat_connected, data.self_id);
    return;
  }
  if (data.type === "message") {
    handleNewMsg(data);
    return;
  }
  if (data.type === "notice") {
    handleNotice(data);
    return;
  }
  if (data.post_type === "notice") {
    handleNotice(data);
    return;
  }
}
function updateConn(ok, sid) {
  const wasOff = document.getElementById("conn-status")?.className === "off";
  const connStatus = document.getElementById("conn-status");
  const connBar = document.getElementById("conn-bar");
  if (connStatus) connStatus.className = ok ? "ok" : "off";
  if (connBar) {
    // 只在 chat 页面显示连接提示栏，避免切到其他页面后被 WS 延迟回调覆盖
    const activeNav = document.querySelector(".nav-btn.active");
    const isChatPage = activeNav && activeNav.dataset.page === "chat";
    connBar.style.display = (!ok && isChatPage) ? "block" : "none";
  }
  // 记录全局状态，供其他模块判断
  window._napcatOk = ok;
  const btn = document.getElementById("send-btn");
  if (btn) btn.disabled = !ok;
  // NapCat 重连后自动重试失败图片
  if (ok && wasOff && typeof retryAllFailedImages === "function") {
    retryAllFailedImages();
  }
  if (sid && !selfId) {
    selfId = sid;
    document.getElementById("self-avatar").src = avatarProxyUrl("private", sid, 100);
    saveLocal();
  }
}
function initNotification() {
  try {
    const raw = localStorage.getItem("cc_notify_settings");
    if (raw) notifySettings = { ...notifySettings, ...JSON.parse(raw) };
  } catch (e) {
  }
  if ("Notification" in window) {
    if (Notification.permission === "default") {
      Notification.requestPermission();
    }
  }
}
function saveNotifySettings() {
  localStorage.setItem("cc_notify_settings", JSON.stringify(notifySettings));
}
function playNotifSound() {
  if (!notifySettings.sound) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.1);
  } catch (e) {
  }
}
function showNotif(key, convName, preview, iconUrl) {
  if (!notifySettings.popup) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (document.visibilityState === "visible" && currentPeer && pk(currentPeer.type, currentPeer.id) === key) return;
  try {
    const body = preview.length > 60 ? preview.slice(0, 60) + "\u2026" : preview;
    const title = convName || "Chat Copilot";
    const opts = { body };
    if (iconUrl) opts.icon = iconUrl;
    const n = new Notification(title, opts);
    n.onclick = function(e) {
      e.preventDefault();
      window.focus();
      const [t2, id] = key.split("_");
      const conv = conversations.find((c) => c.type === t2 && String(c.id) === id);
      if (conv) openConversation(conv);
      n.close();
    };
  } catch (e) {
  }
}
function shouldNotify(key, msgType, subType, hasAt, isSelf) {
  if (isSelf) return false;
  const mode = getNotifyMode(key);
  if (mode === "mute") return false;
  if (msgType === "private") return true;
  if (mode === "all") return true;
  return hasAt;
}
function toggleNotifyMode() {
  if (!currentPeer || currentPeer.type !== "group") return;
  const key = pk("group", currentPeer.id);
  const newMode = cycleNotifyMode(key);
  if (newMode === "mute") delete convUnread[key];
  updateNotifyModeBtn();
  const convEl = document.querySelector(`.conv-item[data-key="${key}"]`);
  if (convEl) {
    const bellEl = convEl.querySelector(".conv-notifyall-icon");
    const muteEl = convEl.querySelector(".conv-muted-icon");
    if (bellEl) {
      bellEl.style.display = newMode === "all" ? "" : "none";
    } else if (newMode === "all") {
      const conv = conversations.find((c) => pk(c.type, c.id) === key);
      if (conv) {
        const activeKey = currentPeer ? pk(currentPeer.type, currentPeer.id) : "";
        const isPinned = convPinned.has(key);
        const unread = convUnread[key] || 0;
        convEl.innerHTML = buildConvItemInnerHTML(conv, key, activeKey, isPinned, unread);
      }
    }
    if (muteEl) {
      muteEl.style.display = newMode === "mute" ? "" : "none";
    } else if (newMode === "mute") {
      const conv = conversations.find((c) => pk(c.type, c.id) === key);
      if (conv) {
        const activeKey = currentPeer ? pk(currentPeer.type, currentPeer.id) : "";
        const isPinned = convPinned.has(key);
        const unread = convUnread[key] || 0;
        convEl.innerHTML = buildConvItemInnerHTML(conv, key, activeKey, isPinned, unread);
      }
    }
  }
  saveLocal();
}
function updateNotifyModeBtn() {
  const btn = document.getElementById("btn-notify-all");
  if (!btn) return;
  if (!currentPeer || currentPeer.type !== "group") {
    btn.style.display = "none";
    return;
  }
  btn.style.display = "";
  const key = pk("group", currentPeer.id);
  const mode = getNotifyMode(key);
  btn.classList.remove("mode-all", "mode-mute");
  if (mode === "all") btn.classList.add("mode-all");
  else if (mode === "mute") btn.classList.add("mode-mute");
  btn.title = mode === "all" ? t("notify_all") : mode === "mute" ? t("notify_mute") : t("notify_default");
  const svg = btn.querySelector("svg");
  if (svg) {
    const bellPath = '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>';
    const bellOffPath = bellPath + '<line x1="1" y1="1" x2="23" y2="23"/>';
    svg.innerHTML = mode === "mute" ? bellOffPath : bellPath;
  }
}
function handleNewMsg(msg) {
  const key = pk(msg.message_type === "group" ? "group" : "private", msg.peer_id);
  if (msg.sender) cacheNick(msg.user_id, msg.sender.card || msg.sender.nickname);
  let tempConvCreated = false;
  if (msg.message_type === "private" && msg.sub_type === "group" && msg.group_id) {
    const senderNick = msg.sender?.card || msg.sender?.nickname || String(msg.user_id);
    const tempConv = createTempConv(msg.user_id, msg.group_id, senderNick);
    tempConvCreated = tempConv !== void 0;
  }
  const isMuted = getNotifyMode(key) === "mute";
  const hasAt = (msg.segments || []).some((s) => s.type === "at" && (String(s.qq) === String(selfId) || String(s.qq) === "all")) || (msg.message || []).some((s) => s.type === "at" && (String(s.data?.qq) === String(selfId) || String(s.data?.qq) === "all"));
  if (!isMuted || hasAt) {
    const senderCard = msg.sender ? (msg.sender.card || msg.sender.nickname || getNick(msg.user_id)) : (msg.user_id ? getNick(msg.user_id) : "");
    convLastMsg[key] = { time: msg.time || Math.floor(Date.now() / 1e3), text: msg.raw_message || "", sender_name: senderCard };
  }
  const isCurrentConv = currentPeer && pk(currentPeer.type, currentPeer.id) === key;
  if (!isCurrentConv) {
    if (!isMuted || hasAt) {
      convUnread[key] = (convUnread[key] || 0) + 1;
    }
  }
  saveLocal();
  const notifyMsgType = msg.message_type === "group" ? "group" : "private";
  if (shouldNotify(key, notifyMsgType, msg.sub_type, hasAt, msg.is_self)) {
    const conv = conversations.find((c) => pk(c.type, c.id) === key);
    const convName = conv?.name || "";
    let preview = cleanPreview(msg.raw_message) || (hasAt ? "[@\u4F60]" : "\u65B0\u6D88\u606F");
    if (notifyMsgType === "group" && msg.sender?.nickname) {
      preview = msg.sender.nickname + ": " + preview;
    }
    let iconUrl = conv?.avatar || "";
    if (!iconUrl) {
      const uid = key.split("_")[1];
      iconUrl = avatarProxyUrl("private", uid, 40);
    }
    showNotif(key, convName, preview, iconUrl);
  }
  if (currentPeer && pk(currentPeer.type, currentPeer.id) === key) {
    if (msg.is_self) {
      const allSending = document.querySelectorAll('.msg-wrap.self[data-sending="1"]');
      if (allSending.length > 0) {
        let target = null;
        const msgHasFile = (msg.segments || []).some((s) => s.type === "file");
        const msgHasImage = (msg.segments || []).some((s) => s.type === "image");
        for (const el of allSending) {
          const hasFileCard = el.querySelector(".msg-file-card");
          const hasImageEl = el.querySelector("img.msg-image");
          if (msgHasFile && hasFileCard) {
            target = el;
            break;
          }
          if (!msgHasFile && !hasFileCard) {
            target = el;
            break;
          }
          target = el;
        }
        if (target) {
          const bubble = target.querySelector("[data-msg-id]");
          if (bubble) bubble.dataset.msgId = msg.message_id;
          target.dataset.msgId = msg.message_id;
          target.removeAttribute("data-sending");
          const statusEl = target.querySelector(".msg-status");
          if (statusEl) {
            statusEl.className = "msg-status sent";
            setTimeout(() => statusEl.remove(), 2e3);
          }
          const fileStatus = target.querySelector('.file-status[data-status="uploading"]');
          if (fileStatus) {
            fileStatus.dataset.status = "downloaded";
            fileStatus.innerHTML = '<span class="file-status-icon">\u2B07</span>';
          }
          sortAndRenderConvList();
          return;
        }
      }
      if (msg.message_id && document.querySelector(`[data-msg-id="${msg.message_id}"]`)) {
        return;
      }
    }
    const atBottom = isAtBottom();
    maybeTimeDivider(msg.time);
    renderMessage(msg);
    if (atBottom) scrollToBottom();
    if (multiSelectMode) updateMultiSelectUI();
  }
  if (!tempConvCreated) {
    sortAndRenderConvList();
  }
}
function handleNotice(notice) {
  if (notice.notice_type === "notify" && notice.sub_type === "poke" || notice.notice_type === "poke") {
    let key, convType, convId;
    if (notice.group_id) {
      key = pk("group", notice.group_id);
      convType = "group";
      convId = notice.group_id;
    } else {
      const fromSelf = String(notice.sender_id) === String(selfId);
      const toSelf = String(notice.target_id) === String(selfId);
      let otherId;
      if (fromSelf && toSelf) {
        if (currentPeer && currentPeer.type === "private") {
          otherId = currentPeer.id;
        } else {
          return;
        }
      } else if (fromSelf) {
        otherId = notice.target_id;
      } else {
        otherId = notice.sender_id;
      }
      key = pk("private", otherId);
      convType = "private";
      convId = otherId;
    }
    addPokeRecord(notice.sender_id, notice.target_id, convType, convId, notice.suffix, notice.action);
    const pokeTime = notice.time || Math.floor(Date.now() / 1e3);
    const existing = convLastMsg[key];
    if (!existing || pokeTime >= existing.time) {
      convLastMsg[key] = { time: pokeTime, text: "[\u6233\u4E00\u6233]", isPoke: true };
    }
    saveLocal();
    sortAndRenderConvList();
    if (currentPeer && pk(currentPeer.type, currentPeer.id) === key) {
      showPokeInChat(notice.sender_id, notice.target_id, pokeTime, notice.suffix, notice.action);
      if (isAtBottom()) scrollToBottom();
    }
    const pokeFromSelf = String(notice.sender_id) === String(selfId);
    const pokeToSelf = String(notice.target_id) === String(selfId);
    if (!pokeFromSelf || !pokeToSelf) {
      if (shouldNotify(key, convType, null, false, pokeFromSelf)) {
        const conv = conversations.find((c) => pk(c.type, c.id) === key);
        const convName = conv?.name || "";
        const senderNick = getNick(notice.sender_id) || String(notice.sender_id);
        const action = notice.action || "\u6233\u4E86\u6233";
        const suffix = notice.suffix ? " " + notice.suffix : "";
        let iconUrl = conv?.avatar || "";
        if (!iconUrl) {
          iconUrl = avatarProxyUrl("private", convId, 40);
        }
        showNotif(key, convName, `${senderNick} ${action}\u4F60${suffix}`, iconUrl);
      }
    }
  }
  if (notice.notice_type === "group_recall" || notice.notice_type === "friend_recall") {
    const msgId = notice.message_id;
    if (msgId) {
      const convKey = notice.notice_type === "group_recall" ? pk("group", notice.group_id) : pk("private", notice.user_id);
      if (convKey && !convKey.endsWith("_undefined") && !convKey.endsWith("_null")) {
        apiPost("/api/cache/mark-recalled", { conv_key: convKey, message_id: Number(msgId) }).catch((e) => console.warn("mark recalled cache failed", e));
      }
      let bubble = document.querySelector(`.msg-bubble[data-msg-id="${msgId}"]`);
      const cards = document.querySelector(`.msg-cards[data-msg-id="${msgId}"]`);
      if (cards) cards.style.display = "none";
      if (!bubble) {
        const row = document.querySelector(`.msg-wrap[data-msgid="${msgId}"]`);
        const body = row?.querySelector(".msg-body");
        if (body) {
          bubble = document.createElement("div");
          bubble.className = "msg-bubble";
          bubble.dataset.msgId = msgId;
          bubble.style.display = "none";
          body.appendChild(bubble);
        }
      }
      if (bubble) {
        bubble.style.display = "none";
        const msgBody = bubble.closest(".msg-body");
        if (msgBody && !msgBody.querySelector(".msg-recalled-notice")) {
          const existingReedit = bubble.querySelector(".msg-reedit");
          let reeditHtml = "";
          if (existingReedit) {
            reeditHtml = existingReedit.outerHTML;
          }
          const recallEl = document.createElement("div");
          recallEl.className = "msg-recalled-notice";
          recallEl.innerHTML = `<span class="msg-recalled">${t("msg_recalled")}</span>${reeditHtml}`;
          msgBody.appendChild(recallEl);
        }
      }
    }
  }
}

async function apiDelete(p) {
  const resp = await fetch(p, { method: "DELETE" });
  if (!resp.ok) throw new Error(await resp.text());
  return resp.json();
}
