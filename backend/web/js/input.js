function viewImage(url) {
  var viewer = document.getElementById("img-viewer");
  var img = document.getElementById("img-viewer-img");
  img.src = url;
  viewer.classList.add("active");
  img.style.transform = "";
  img.style.cursor = "zoom-in";
  img._scale = 1;
  img._tx = 0;
  img._ty = 0;
  img._interacting = false;
  img._dragStarted = false;
  img._justDragged = false;
}
function closeImageViewer() {
  var viewer = document.getElementById("img-viewer");
  var img = document.getElementById("img-viewer-img");
  viewer.classList.remove("active");
  img.style.transform = "";
  img._scale = 1;
  img._tx = 0;
  img._ty = 0;
  img._interacting = false;
  img._dragStarted = false;
  img._justDragged = false;
}
(function() {
  var viewer = document.getElementById("img-viewer");
  var img = document.getElementById("img-viewer-img");
  if (!viewer || !img) return;
  var DRAG_THRESHOLD = 4;
  img._scale = 1;
  img._tx = 0;
  img._ty = 0;
  img._interacting = false;
  img._dragStarted = false;
  function applyTransform() {
    img.style.transform = "translate(" + img._tx + "px," + img._ty + "px) scale(" + img._scale + ")";
    img.style.transformOrigin = "0 0";
  }
  viewer.addEventListener("wheel", function(e) {
    if (!viewer.classList.contains("active")) return;
    e.preventDefault();
    var delta = e.deltaY > 0 ? 0.9 : 1.1;
    var newScale = img._scale * delta;
    if (newScale < 0.2) newScale = 0.2;
    if (newScale > 20) newScale = 20;
    var rect = img.getBoundingClientRect();
    var mx = e.clientX - rect.left;
    var my = e.clientY - rect.top;
    var ratio = newScale / img._scale;
    img._tx = mx - ratio * (mx - img._tx);
    img._ty = my - ratio * (my - img._ty);
    img._scale = newScale;
    applyTransform();
    img.style.cursor = img._scale > 1 ? "grab" : "zoom-in";
  }, { passive: false });
  img.addEventListener("mousedown", function(e) {
    if (!viewer.classList.contains("active")) return;
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    img._interacting = true;
    img._dragStarted = false;
    img._startX = e.clientX;
    img._startY = e.clientY;
    img.style.cursor = "grabbing";
  });
  document.addEventListener("mousemove", function(e) {
    if (!viewer.classList.contains("active")) return;
    if (!img._interacting) return;
    var dx = e.clientX - img._startX;
    var dy = e.clientY - img._startY;
    if (!img._dragStarted && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
      img._dragStarted = true;
      img._startX = e.clientX - img._tx;
      img._startY = e.clientY - img._ty;
    }
    if (!img._dragStarted) return;
    img._tx = e.clientX - img._startX;
    img._ty = e.clientY - img._startY;
    applyTransform();
  });
  document.addEventListener("mouseup", function(e) {
    if (e.button !== 0) return;
    if (!img._interacting) return;
    var didDrag = img._dragStarted;
    img._interacting = false;
    img._dragStarted = false;
    img._justDragged = didDrag;
    img.style.cursor = img._scale > 1 ? "grab" : "zoom-in";
    if (!didDrag) {
      closeImageViewer();
    }
  });
  img.addEventListener("click", function(e) {
    if (img._justDragged) {
      e.stopPropagation();
      img._justDragged = false;
    }
  });
  img.addEventListener("dblclick", function(e) {
    if (!viewer.classList.contains("active")) return;
    e.stopPropagation();
    img._interacting = false;
    img._dragStarted = false;
    if (img._scale > 1.01) {
      img._scale = 1;
      img._tx = 0;
      img._ty = 0;
      applyTransform();
      img.style.cursor = "zoom-in";
    } else {
      var rect = img.getBoundingClientRect();
      var mx = e.clientX - rect.left;
      var my = e.clientY - rect.top;
      var newScale = 2;
      var ratio = newScale / img._scale;
      img._tx = mx - ratio * (mx - img._tx);
      img._ty = my - ratio * (my - img._ty);
      img._scale = newScale;
      applyTransform();
      img.style.cursor = "grab";
    }
  });
})();
async function loadForward(id) {
  if (!id) {
    showToast(t("forward_id_missing"));
    return;
  }
  try {
    const result = await apiGet(`/api/forward?id=${encodeURIComponent(id)}`);
    const data = result.data || {};
    const messages = data.messages || [];
    if (data.error) {
      alert(data.error);
      return;
    }
    if (messages.length === 0) {
      alert(t("forward_empty"));
      return;
    }
    let html = "";
    const needFetchIds = /* @__PURE__ */ new Set();
    messages.forEach((m) => {
      var nick = m.sender_nick || "";
      if ((!nick || nick === "QQ\u7528\u6237") && m.sender_id) {
        const cached = nickCache[m.sender_id];
        if (!cached || cached === "QQ\u7528\u6237") {
          let found = false;
          for (const gid in groupMembers) {
            const member = groupMembers[gid].find((mb) => String(mb.user_id) === String(m.sender_id));
            if (member) {
              found = true;
              break;
            }
          }
          if (!found) needFetchIds.add(m.sender_id);
        }
      }
    });
    if (needFetchIds.size > 0) {
      await Promise.all([...needFetchIds].map((uid) => fetchNick(uid).catch(() => {
      })));
    }
    messages.forEach((m) => {
      var nick = m.sender_nick || "";
      if ((!nick || nick === "QQ\u7528\u6237") && m.sender_id) {
        const cached = nickCache[m.sender_id];
        nick = cached && cached !== "QQ\u7528\u6237" ? cached : "";
        if (!nick) {
          for (const gid in groupMembers) {
            const member = groupMembers[gid].find((mb) => String(mb.user_id) === String(m.sender_id));
            if (member) {
              nick = member.card || member.nickname || "";
              break;
            }
          }
        }
        if (!nick) nick = getNick(m.sender_id) || "";
      }
      if (!nick) nick = "\u672A\u77E5\u7528\u6237";
      nick = esc(nick);
      const time = m.time ? formatTime(m.time) : "";
      let content;
      if (m.segments && m.segments.length > 0) {
        content = renderSegs(m.segments, m);
      } else {
        content = esc(m.raw_message || "").slice(0, 200);
      }
      html += `<div class="fwd-msg-item">
        <span class="fwd-msg-nick">${nick}</span>
        <span class="fwd-msg-time">${time}</span>
        <div class="fwd-msg-content">${content}</div>
      </div>`;
    });
    showForwardModal(html);
  } catch (e) {
    alert(t("load_forward_failed"));
  }
}
function showForwardModal(content) {
  const old = document.getElementById("forward-view-modal");
  if (old) old.remove();
  const overlay = document.createElement("div");
  overlay.id = "forward-view-modal";
  overlay.className = "fwd-modal-overlay";
  overlay.onclick = (e) => {
    if (e.target === overlay) overlay.remove();
  };
  const modal = document.createElement("div");
  modal.className = "fwd-modal";
  modal.innerHTML = `
    <div class="fwd-modal-header">
      <span class="fwd-modal-title">${t("merged_forward")}</span>
      <span class="fwd-modal-close" onclick="document.getElementById('forward-view-modal').remove()">\u2715</span>
    </div>
    <div class="fwd-modal-body">${content}</div>`;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}
function setReply(msgId, text) {
  replyTo = { id: msgId, text };
  document.getElementById("reply-bar-text").textContent = `${t("reply_prefix")}${text}`;
  document.getElementById("reply-bar").classList.add("active");
  const editor = document.getElementById("chat-editor");
  editor.querySelectorAll(".editor-reply").forEach((el) => {
    const next = el.nextSibling;
    if (next && next.nodeType === 3 && next.textContent === "\xA0") next.remove();
    el.remove();
  });
  editor.focus();
  setTimeout(() => {
    const range = document.createRange();
    const sel = window.getSelection();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }, 10);
}
function cancelReply() {
  replyTo = null;
  document.getElementById("reply-bar").classList.remove("active");
  const editor = document.getElementById("chat-editor");
  editor.querySelectorAll(".editor-reply").forEach((el) => {
    const next = el.nextSibling;
    if (next && next.nodeType === 3 && next.textContent === "\xA0") next.remove();
    el.remove();
  });
}
function scrollToReply(msgId) {
  const el = document.querySelector(`[data-msg-id="${msgId}"]`);
  if (el) {
    el.style.transition = "background 0.3s";
    el.style.background = "#FFF9C4";
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => {
      el.style.background = "";
    }, 1500);
  }
}
function insertPlainTextIntoEditor(text) {
  const normalized = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const frag = document.createDocumentFragment();
  const parts = normalized.split("\n");
  let lastNode = null;
  parts.forEach((part, idx) => {
    if (part) {
      lastNode = document.createTextNode(part);
      frag.appendChild(lastNode);
    }
    if (idx < parts.length - 1) {
      lastNode = document.createElement("br");
      frag.appendChild(lastNode);
    }
  });
  if (!lastNode) {
    lastNode = document.createTextNode("");
    frag.appendChild(lastNode);
  }
  range.insertNode(frag);
  range.setStartAfter(lastNode);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}
function editorDomToText(root) {
  const clone = root.cloneNode(true);
  clone.querySelectorAll(".editor-at, .editor-reply, .editor-file-chip, img.editor-thumb").forEach((el) => el.remove());
  clone.querySelectorAll("br").forEach((br) => br.replaceWith(document.createTextNode("\n")));
  clone.querySelectorAll("div, p").forEach((block) => {
    if (block.nextSibling) block.appendChild(document.createTextNode("\n"));
  });
  return clone.textContent
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}
function getEditorText() {
  const editor = document.getElementById("chat-editor");
  return editorDomToText(editor);
}
function getEditorHtml() {
  return document.getElementById("chat-editor").innerHTML;
}
let sendingLock = false;
async function sendMessage() {
  if (!currentPeer) return;
  if (sendingLock) return;
  hideFacePanel();
  const text = getEditorText();
  if (!text && pendingFiles.length === 0) return;
  if (typeof clearAssistBarForCurrentConversation === "function") clearAssistBarForCurrentConversation();
  const previewSegs = [];
  const savedReplyTo_preview = replyTo ? { ...replyTo } : null;
  const savedPendingAtList_preview = pendingAtList ? [...pendingAtList] : null;
  const atAllRequested = currentPeer.type === "group" && /@全体成员(?:\u00a0|\s)?/.test(text);
  if (savedReplyTo_preview) {
    previewSegs.push({ type: "reply", data: { id: String(savedReplyTo_preview.id) }, _replyText: savedReplyTo_preview.text });
  }
  if (atAllRequested) {
    previewSegs.push({ type: "at", data: { qq: "all" }, text: "@全体成员" });
  }
  if (savedPendingAtList_preview && savedPendingAtList_preview.length > 0) {
    for (const qq of savedPendingAtList_preview) {
      const nick = String(qq) === "all" ? "全体成员" : getNick(Number(qq));
      previewSegs.push({ type: "at", data: { qq }, text: nick ? `@${nick}` : "" });
    }
  }
  for (const f of pendingFiles) {
    if (f.type === "image") {
      const src = f.thumb || (f.data ? `data:image/png;base64,${f.data}` : "");
      previewSegs.push({ type: "image", data: { file: src }, _preview: true });
    }
  }
  if (text) {
    const hasAtBefore = atAllRequested || (savedPendingAtList_preview && savedPendingAtList_preview.length > 0);
    const previewText = atAllRequested ? text.replace(/@全体成员(?:\u00a0|\s)?/g, "").trim() : text;
    if (previewText) previewSegs.push({ type: "text", text: hasAtBefore ? " " + previewText : previewText });
  }
  const previewMsg = {
    is_self: true,
    self_id: selfId,
    user_id: selfId,
    message_type: currentPeer.type,
    time: Math.floor(Date.now() / 1e3),
    segments: previewSegs,
    _sending: true
    // 标记为发送中
  };
  const hasPreviewContent = previewSegs.some((s) => s.type === "text" || s.type === "image" || s.type === "face" || s.type === "at");
  let previewEl = null;
  if (hasPreviewContent) {
    maybeTimeDivider(previewMsg.time);
    previewEl = createMsgEl(previewMsg);
    const msgContainer = document.getElementById("chat-messages");
    if (msgContainer) msgContainer.appendChild(previewEl);
    scrollToBottom();
  }
  const savedPendingFiles = [...pendingFiles];
  const savedReplyTo = replyTo ? { ...replyTo } : null;
  const savedPendingAtList = pendingAtList ? [...pendingAtList] : null;
  clearEditor();
  sendingLock = true;
  try {
    const msg = [];
    if (savedReplyTo) {
      msg.push({ type: "reply", data: { id: String(savedReplyTo.id) } });
    }
    const urlImages = [];
    const localImages = [];
    const base64Images = [];
    for (const f of savedPendingFiles) {
      if (f.type === "image") {
        if (f.localFile) localImages.push(f);
        else if (f.url) urlImages.push(f);
        else if (f.data) base64Images.push(f);
      }
    }
    for (const f of base64Images) {
      msg.push({ type: "image", data: { file: `base64://${f.data}` } });
    }
    for (const f of urlImages) {
      msg.push({ type: "image", data: { file: f.url } });
    }
    for (const f of localImages) {
      msg.push({ type: "image", data: { file: `local:${f.localFile}` } });
    }
    if (atAllRequested || (text && savedPendingAtList && savedPendingAtList.length > 0)) {
      if (atAllRequested) {
        msg.push({ type: "at", data: { qq: "all" } });
      }
      if (savedPendingAtList && savedPendingAtList.length > 0) {
        for (const qq of savedPendingAtList) {
          msg.push({ type: "at", data: { qq } });
        }
      }
      let cleanText = atAllRequested ? text.replace(/@全体成员(?:\u00a0|\s)?/g, " ") : text;
      const atNames = (savedPendingAtList || []).map((qq) => String(qq) === "all" ? "全体成员" : getNick(Number(qq))).filter((n) => n);
      atNames.sort((a, b) => b.length - a.length);
      for (const name of atNames) {
        cleanText = cleanText.replace("@" + name + "\xA0", " ");
        cleanText = cleanText.replace("@" + name, "");
      }
      cleanText = cleanText.replace(/@[^\s@]+\s?/g, "");
      cleanText = cleanText.trim();
      if (cleanText) {
        msg.push({ type: "text", data: { text: " " + cleanText } });
      }
    } else if (text) {
      msg.push({ type: "text", data: { text } });
    }
    if (msg.length > 0) {
      const sendPayload = { type: currentPeer.type, id: currentPeer.id, message: msg };
      if (currentPeer.isTemp && currentPeer.group_id) {
        sendPayload.group_id = currentPeer.group_id;
      }
      const sendResult = await apiPost("/api/send", sendPayload);
      // 拿到 message_id 立即设到预览 DOM，避免后续事件重复创建
      const realMsgId = sendResult?.data?.message_id;
      if (realMsgId && previewEl) {
        previewEl.dataset.msgId = realMsgId;
        const bubble = previewEl.querySelector("[data-msg-id]");
        if (bubble) bubble.dataset.msgId = realMsgId;
        previewEl.removeAttribute("data-sending");
        const statusEl = previewEl.querySelector(".msg-status");
        if (statusEl) {
          statusEl.className = "msg-status sent";
          setTimeout(() => { if (statusEl.parentNode) statusEl.remove(); }, 2000);
        }
      }
    }
    const filesOnly = savedPendingFiles.filter((f) => f.type === "file");
    for (const f of filesOnly) {
      const tempMsgId = "sending-file-" + f.id;
      const ext = (f.name || "").split(".").pop().toLowerCase();
      const formatIcons = { pdf: { bg: "#ef4444", label: "PDF" }, doc: { bg: "#3b82f6", label: "DOC" }, docx: { bg: "#3b82f6", label: "DOCX" }, xls: { bg: "#22c55e", label: "XLS" }, xlsx: { bg: "#22c55e", label: "XLSX" }, ppt: { bg: "#f97316", label: "PPT" }, pptx: { bg: "#f97316", label: "PPTX" }, zip: { bg: "#8b5cf6", label: "ZIP" }, rar: { bg: "#8b5cf6", label: "RAR" }, "7z": { bg: "#8b5cf6", label: "7Z" }, mp3: { bg: "#ec4899", label: "MP3" }, wav: { bg: "#ec4899", label: "WAV" }, flac: { bg: "#ec4899", label: "FLAC" }, mp4: { bg: "#6366f1", label: "MP4" }, avi: { bg: "#6366f1", label: "AVI" }, mkv: { bg: "#6366f1", label: "MKV" }, png: { bg: "#14b8a6", label: "PNG" }, jpg: { bg: "#14b8a6", label: "JPG" }, jpeg: { bg: "#14b8a6", label: "JPG" }, gif: { bg: "#14b8a6", label: "GIF" }, txt: { bg: "#78716c", label: "TXT" } };
      const icon = formatIcons[ext] || { bg: "#9ca3af", label: ext.toUpperCase().slice(0, 4) || "FILE" };
      const sizeStr = f.size ? formatFileSize(f.size) : "";
      const tempHtml = `<div class="msg-row self"><div class="msg-wrap self" data-sending="1" data-user-id="${selfId}" data-msg-id="${tempMsgId}">
        <img class="msg-avatar" loading="lazy" decoding="async" ${avatarImgAttrs("private", selfId, 100)} onerror="this.style.background='#ddd'" alt="">
        <div class="msg-body">
          <div class="msg-header"><span class="msg-header-time">${formatTime(Math.floor(Date.now() / 1e3))}</span><span class="msg-status sending"></span></div>
          <div class="msg-files" data-msg-id="${tempMsgId}"><div class="msg-file-card" data-file-key="${f.id}">
            <div class="file-icon-badge" style="background:${icon.bg}">${icon.label}</div>
            <div class="file-card-info">
              <div class="file-card-name">${esc(f.name)}</div>
              ${sizeStr ? `<div class="file-card-size">${sizeStr}</div>` : ""}
            </div>
            <div class="file-status" data-status="uploading"><span class="file-status-icon spinning">\u2B06</span></div>
          </div></div>
        </div>
      </div></div>`;
      const msgContainer = document.getElementById("chat-messages");
      msgContainer.insertAdjacentHTML("beforeend", tempHtml);
      bindCachedAvatars(msgContainer.lastElementChild);
      scrollToBottom();
      const tempCard = document.querySelector(`[data-file-key="${f.id}"]`);
      const statusDiv = tempCard ? tempCard.querySelector(".file-status") : null;
      const filePayload = { type: currentPeer.type, id: currentPeer.id, message: [{ type: "file", data: { file: `base64://${f.data}`, name: f.name } }] };
      if (currentPeer.isTemp && currentPeer.group_id) {
        filePayload.group_id = currentPeer.group_id;
      }
      try {
        await apiPostWithProgress("/api/send", filePayload, (pct) => {
          if (statusDiv) {
            statusDiv.innerHTML = `<span class="file-status-icon file-status-percent">${pct}%</span>`;
          }
        });
        if (statusDiv) {
          statusDiv.dataset.status = "uploaded";
          statusDiv.innerHTML = '<span class="file-status-icon file-status-done">\u2713</span>';
        }
      } catch (e) {
        const wrap = tempCard?.closest(".msg-row");
        if (wrap) wrap.remove();
        showToast(t("file_send_failed") + ": " + f.name);
        console.error("[send-file] \u5931\u8D25:", e);
      }
    }
    if (previewEl) {
      const statusEl = previewEl.querySelector(".msg-status");
      if (statusEl) {
        statusEl.className = "msg-status sent";
      }
      setTimeout(() => {
        const s = previewEl.querySelector(".msg-status");
        if (s) s.remove();
      }, 2e3);
    }
    // 发送成功后，若自动记忆整理开启则同步缓存
    if (typeof syncConversationMemory === "function" && currentPeer && typeof aiListenConvs !== 'undefined') {
      const convKey = pk(currentPeer.type, currentPeer.id);
      if (aiListenConvs[convKey]) {
        syncConversationMemory();
      }
    }
  } catch (e) {
    if (previewEl) {
      const statusEl = previewEl.querySelector(".msg-status");
      if (statusEl) {
        statusEl.className = "msg-status failed";
        statusEl.title = t("send_failed_retry");
      }
    }
    console.error("[send] \u53D1\u9001\u5931\u8D25:", e);
  } finally {
    sendingLock = false;
  }
}
function clearEditor() {
  document.getElementById("chat-editor").innerHTML = "";
  pendingFiles = [];
  pendingAtList = null;
  cancelReply();
  updateSendPreview();
}
function saveDraft() {
  if (!currentPeer) return;
  const key = pk(currentPeer.type, currentPeer.id);
  const editor = document.getElementById("chat-editor");
  const text = editor.innerText.trim();
  if (!text && pendingFiles.length === 0 && !replyTo) {
    delete drafts[key];
    return;
  }
  drafts[key] = {
    html: editor.innerHTML,
    pendingFiles: pendingFiles.map((f) => f.url ? { type: f.type, url: f.url, name: f.name, thumb: f.thumb, id: f.id } : { type: f.type, data: f.data, name: f.name, thumb: f.thumb, id: f.id }),
    pendingAtList: pendingAtList ? [...pendingAtList] : null,
    replyTo: replyTo ? { ...replyTo } : null
  };
}
function restoreDraft() {
  if (!currentPeer) return;
  const key = pk(currentPeer.type, currentPeer.id);
  const draft = drafts[key];
  const editor = document.getElementById("chat-editor");
  if (draft) {
    editor.innerHTML = draft.html;
    pendingFiles = draft.pendingFiles || [];
    pendingAtList = draft.pendingAtList;
    replyTo = draft.replyTo;
    if (replyTo) {
      document.getElementById("reply-bar-text").textContent = `${t("reply_prefix")}${replyTo.text}`;
      document.getElementById("reply-bar").classList.add("active");
    } else {
      document.getElementById("reply-bar").classList.remove("active");
    }
    updateSendPreview();
  } else {
    editor.innerHTML = "";
    pendingFiles = [];
    pendingAtList = null;
    replyTo = null;
    document.getElementById("reply-bar").classList.remove("active");
    updateSendPreview();
  }
}
function handleEditorKey(e) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (atPanelVisible) {
      const firstMember = document.querySelector(".at-member");
      if (firstMember) {
        firstMember.click();
        return;
      }
    }
    sendMessage();
  } else if (e.key === "Enter" && e.shiftKey) {
    e.preventDefault();
    insertPlainTextIntoEditor("\n");
    updateSendPreview();
  }
}
async function sendPoke(targetUserId) {
  if (!currentPeer) return;
  if (currentPeer.isTemp) {
    showToast(t("poke_temp_not_support"));
    return;
  }
  try {
    let result;
    if (currentPeer.type === "private") {
      const pokeTarget = targetUserId ? Number(targetUserId) : currentPeer.id;
      result = await apiPost("/api/poke", { user_id: pokeTarget });
    } else if (targetUserId) {
      result = await apiPost("/api/poke", { user_id: Number(targetUserId), group_id: currentPeer.id });
      closePokePanel();
    } else {
      togglePokePanel();
      return;
    }
    if (result.data === "ok") {
      const nowTs = Math.floor(Date.now() / 1e3);
      const key = pk(currentPeer.type, currentPeer.id);
      convLastMsg[key] = { time: nowTs, text: "[\u6233\u4E00\u6233]", isPoke: true };
      saveLocal();
      sortAndRenderConvList();
      // WS notice 回调几乎实时，不再本地重复显示戳一戳
      const targetId = currentPeer.type === "private" ? (targetUserId ? Number(targetUserId) : currentPeer.id) : Number(targetUserId);
      if (isAtBottom()) scrollToBottom();
    } else {
      showToast(t("poke_failed") + ": " + (result.error || "\u672A\u77E5\u9519\u8BEF"));
    }
  } catch (e) {
    console.error("\u6233\u4E00\u6233\u53D1\u9001\u5931\u8D25:", e);
    showToast(t("poke_failed_napcat"));
  }
}
function addPokeRecord(fromId, toId, convType, convId, suffix, action) {
  const key = pk(convType, convId);
  if (!convPokeRecords[key]) convPokeRecords[key] = [];
  const records = convPokeRecords[key];
  const now = Math.floor(Date.now() / 1e3);
  const isDuplicate = records.length > 0 && (() => {
    const last = records[records.length - 1];
    return String(last.from_id) === String(fromId) && String(last.to_id) === String(toId) && last.suffix === (suffix || "") && now - last.time < 5;
  })();
  if (isDuplicate) return;
  records.push({
    from_id: fromId,
    to_id: toId,
    time: now,
    suffix: suffix || "",
    action: action || ""
  });
  if (convPokeRecords[key].length > 50) convPokeRecords[key] = convPokeRecords[key].slice(-50);
  saveLocal();
}
function showPokeInChat(fromId, toId, timestamp, suffix, action) {
  const dedupeKey = `${fromId}_${toId}_${timestamp}_${suffix}_${action}`;
  if (showPokeInChat._lastKey === dedupeKey) return;
  showPokeInChat._lastKey = dedupeKey;
  const container = document.getElementById("chat-messages");
  const div = document.createElement("div");
  div.className = "msg-notice";
  div.dataset.pokeTime = timestamp;
  const timeStr = timestamp ? formatTime(timestamp) : "";
  const timeHtml = timeStr ? ` <span class="poke-time">${timeStr}</span>` : "";
  const suffixText = suffix || "";
  const act = action || "\u6233\u4E86\u6233";
  const fromSelf = String(fromId) === String(selfId);
  const toSelf = String(toId) === String(selfId);
  if (fromSelf && toSelf) {
    div.innerHTML = `\u4F60${esc(act)}\u81EA\u5DF1${esc(suffixText)}${timeHtml}`;
  } else if (fromSelf) {
    const toNick = getNick(toId);
    div.innerHTML = `\u4F60${esc(act)} ${esc(toNick)}${esc(suffixText)}${timeHtml}`;
    if (!nickCache[String(toId)]) fetchNick(toId).then((nick) => {
      if (nick) div.innerHTML = `\u4F60${esc(act)} ${esc(nick)}${esc(suffixText)}${timeHtml}`;
    });
  } else if (toSelf) {
    const fromNick = getNick(fromId);
    div.innerHTML = `${esc(fromNick)} ${esc(act)}\u4F60${esc(suffixText)}${timeHtml}`;
    if (!nickCache[String(fromId)]) fetchNick(fromId).then((nick) => {
      if (nick) div.innerHTML = `${esc(nick)} ${esc(act)}\u4F60${esc(suffixText)}${timeHtml}`;
    });
  } else {
    const fromNick = getNick(fromId);
    const toNick = getNick(toId);
    div.innerHTML = `${esc(fromNick)} ${esc(act)} ${esc(toNick)}${esc(suffixText)}${timeHtml}`;
    const needFrom = !nickCache[String(fromId)];
    const needTo = !nickCache[String(toId)];
    if (needFrom || needTo) {
      Promise.all([
        needFrom ? fetchNick(fromId) : Promise.resolve(null),
        needTo ? fetchNick(toId) : Promise.resolve(null)
      ]).then(([fn, tn]) => {
        const f = fn || fromNick, t2 = tn || toNick;
        div.innerHTML = `${esc(f)} ${esc(act)} ${esc(t2)}${esc(suffixText)}${timeHtml}`;
      });
    }
  }
  let inserted = false;
  const allChildren = container.children;
  for (let i = allChildren.length - 1; i >= 0; i--) {
    const child = allChildren[i];
    const wrap = child.querySelector?.(".msg-wrap");
    const childTime = child.dataset?.pokeTime ? parseInt(child.dataset.pokeTime) : parseInt((wrap?.dataset?.msgTime || child.dataset?.msgTime) || "0");
    if (childTime > 0 && childTime <= timestamp) {
      container.insertBefore(div, child.nextSibling);
      inserted = true;
      break;
    }
  }
  if (!inserted) {
    container.appendChild(div);
  }
}
function replayPokeRecords(convType, convId) {
  const key = pk(convType, convId);
  const records = convPokeRecords[key] || [];
  const now = Math.floor(Date.now() / 1e3);
  const recent = records.filter((r) => now - r.time < 300);
  if (recent.length === 0) return;
  const container = document.getElementById("chat-messages");
  const act = (action) => action || "\u6233\u4E86\u6233";
  recent.forEach((r) => {
    const div = document.createElement("div");
    div.className = "msg-notice";
    div.dataset.pokeTime = r.time;
    const suffixText = r.suffix || "";
    const a = act(r.action);
    const timeStr = formatTime(r.time);
    const timeHtml = ` <span class="poke-time">${timeStr}</span>`;
    const fromSelf = String(r.from_id) === String(selfId);
    const toSelf = String(r.to_id) === String(selfId);
    if (fromSelf) {
      div.innerHTML = `\u4F60${esc(a)} ${esc(getNick(r.to_id))}${esc(suffixText)}${timeHtml}`;
    } else if (toSelf) {
      div.innerHTML = `${esc(getNick(r.from_id))} ${esc(a)}\u4F60${esc(suffixText)}${timeHtml}`;
    } else {
      div.innerHTML = `${esc(getNick(r.from_id))} ${esc(a)} ${esc(getNick(r.to_id))}${esc(suffixText)}${timeHtml}`;
    }
    let inserted = false;
    const allChildren = container.children;
    for (let i = 0; i < allChildren.length; i++) {
      const child = allChildren[i];
      const wrap = child.querySelector?.(".msg-wrap");
      const childTime = child.dataset?.pokeTime ? parseInt(child.dataset.pokeTime) : parseInt((wrap?.dataset?.msgTime || child.dataset?.msgTime) || "0");
      if (childTime > 0 && childTime > r.time) {
        container.insertBefore(div, child);
        inserted = true;
        break;
      }
    }
    if (!inserted) {
      container.appendChild(div);
    }
  });
}
async function fetchNick(userId) {
  try {
    const result = await apiGet(`/api/user/${userId}`);
    const nick = result.data?.nickname || "";
    if (nick) {
      cacheNick(userId, nick);
      saveLocal();
    }
    return nick;
  } catch (e) {
    return null;
  }
}
function showToast(msg) {
  let toast = document.getElementById("app-toast");
  const chatArea = document.getElementById("chat-content");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "app-toast";
    toast.style.cssText = "position:absolute;bottom:60px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.75);color:#fff;padding:8px 20px;border-radius:8px;font-size:13px;z-index:9999;transition:opacity 0.3s;pointer-events:none;";
    (chatArea || document.body).appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.opacity = "1";
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.style.opacity = "0";
  }, 2500);
}
function togglePokePanel() {
  const panel = document.getElementById("poke-panel");
  if (panel.classList.contains("active")) {
    closePokePanel();
    return;
  }
  hideFacePanel();
  hideAtPanel();
  const list = document.getElementById("poke-panel-list");
  if (currentPeer.type === "private") {
    list.innerHTML = `
      <div class="poke-user-item" data-uid="${currentPeer.id}">
        <img loading="lazy" decoding="async" src="${avatarProxyUrl("private", currentPeer.id, 100)}" onerror="this.style.background='#ddd'" alt="">
        <span>${esc(getNick(currentPeer.id))}</span>
      </div>`;
  } else {
    const members = groupMembers[currentPeer.id] || [];
    const sorted = [...members].sort((a, b) => {
      const roleOrder = { owner: 0, admin: 1 };
      const ra = roleOrder[a.role] ?? 2, rb = roleOrder[b.role] ?? 2;
      if (ra !== rb) return ra - rb;
      return (a.card || a.nickname || "").localeCompare(b.card || b.nickname || "");
    });
    if (sorted.length === 0) {
      list.innerHTML = '<div class="empty-hint-sm">' + t("loading") + "</div>";
      loadGroupMembers(currentPeer.id).then(() => togglePokePanel());
      return;
    }
    list.innerHTML = sorted.map((m) => {
      const uid = m.user_id;
      const name = m.card || m.nickname || getNick(uid);
      return `<div class="poke-user-item" data-uid="${uid}">
        <img loading="lazy" decoding="async" src="${avatarProxyUrl("private", uid, 100)}" onerror="this.style.background='#ddd'" alt="">
        <span>${esc(name)}</span>
      </div>`;
    }).join("");
  }
  list.querySelectorAll(".poke-user-item").forEach((item) => {
    item.addEventListener("mousedown", (e) => {
      e.stopPropagation();
    });
    item.addEventListener("click", (e) => {
      e.stopPropagation();
      const uid = item.dataset.uid;
      if (uid) sendPoke(uid);
    });
  });
  panel.classList.add("active");
  setTimeout(() => document.addEventListener("mousedown", closePokePanelOnOutside), 50);
}
function closePokePanel() {
  document.getElementById("poke-panel").classList.remove("active");
  document.removeEventListener("mousedown", closePokePanelOnOutside);
}
function closePokePanelOnOutside(e) {
  const panel = document.getElementById("poke-panel");
  const pokeBtn = document.querySelector('[title="' + t("poke") + '"]');
  if (!panel.contains(e.target) && !pokeBtn?.contains(e.target)) {
    closePokePanel();
  }
}
function pickFile() {
  document.getElementById("file-picker").click();
}
function pickImage() {
  document.getElementById("image-picker").click();
}
async function handleFilePick(e) {
  const file = e.target.files[0];
  if (!file || !currentPeer) return;
  const b64 = await fileToBase64(file);
  pendingFiles.push({ id: ++fileIdCounter, type: "file", name: file.name, data: b64 });
  updateSendPreview();
  e.target.value = "";
}
async function handleImagePick(e) {
  const file = e.target.files[0];
  if (!file || !currentPeer) return;
  const b64 = await fileToBase64(file);
  pendingFiles.push({ id: ++fileIdCounter, type: "image", name: file.name, data: b64, thumb: `data:${file.type};base64,${b64}` });
  updateSendPreview();
  e.target.value = "";
}
function removePendingFile(id) {
  pendingFiles = pendingFiles.filter((f) => f.id !== id);
  updateSendPreview();
}
function updateSendPreview() {
  const container = document.getElementById("send-preview");
  if (pendingFiles.length === 0) {
    container.classList.remove("active");
    container.innerHTML = "";
    return;
  }
  container.classList.add("active");
  container.innerHTML = pendingFiles.map((f) => {
    if (f.type === "image") {
      const thumbSrc = f.thumb || (f.url ? `/api/image-proxy?url=${encodeURIComponent(f.url)}` : f.data ? `data:image/png;base64,${f.data}` : "");
      return `<div class="preview-thumb-wrap">
        <img src="${thumbSrc}" alt="" onclick="viewImage('${thumbSrc}')" style="cursor:pointer" title="${t("click_to_preview")}">
        <button class="preview-remove" onclick="event.stopPropagation();removePendingFile(${f.id})">\u2715</button>
      </div>`;
    } else {
      return `<div class="preview-file-chip">
        \u{1F4C4} ${esc(f.name)}
        <span class="preview-remove" onclick="removePendingFile(${f.id})">\u2715</span>
      </div>`;
    }
  }).join("");
}
function fileToBase64(file) {
  return new Promise((r, j) => {
    const fr = new FileReader();
    fr.onload = () => r(fr.result.split(",")[1]);
    fr.onerror = j;
    fr.readAsDataURL(file);
  });
}
function setupEditorDragDrop() {
  const editor = document.getElementById("chat-editor");
  if (!editor) return;
  editor.addEventListener("dragover", (e) => {
    e.preventDefault();
    editor.classList.add("drag-over");
  });
  editor.addEventListener("dragleave", () => {
    editor.classList.remove("drag-over");
  });
  editor.addEventListener("drop", async (e) => {
    e.preventDefault();
    editor.classList.remove("drag-over");
    if (!currentPeer) return;
    const dragData = e.dataTransfer.getData("application/x-chat-file");
    if (dragData) {
      try {
        const { type, name, proxyUrl } = JSON.parse(dragData);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3e3);
        const probe = await fetch(proxyUrl, { method: "GET", signal: ctrl.signal });
        clearTimeout(timer);
        if (!probe.ok) throw new Error(`\u6682\u4E0D\u53EF\u7528(${probe.status})\uFF0C\u8BF7\u5148\u4E0B\u8F7D\u518D\u62D6\u5165`);
        const blob = await probe.blob();
        const b64 = await fileToBase64(blob);
        if (type === "image") {
          pendingFiles.push({ id: ++fileIdCounter, type: "image", name, data: b64, thumb: `data:image/png;base64,${b64}` });
        } else {
          pendingFiles.push({ id: ++fileIdCounter, type: "file", name, data: b64 });
        }
        updateSendPreview();
        showToast(t("added_to_queue"));
      } catch (err) {
        const msg = err.name === "AbortError" ? "\u83B7\u53D6\u8D85\u65F6\uFF0C\u8BF7\u5148\u4E0B\u8F7D\u518D\u62D6\u5165" : "\u62D6\u5165\u5931\u8D25: " + err.message;
        showToast(msg);
      }
      return;
    }
    const files = e.dataTransfer.files;
    for (const file of files) {
      const b64 = await fileToBase64(file);
      if (file.type.startsWith("image/")) {
        pendingFiles.push({ id: ++fileIdCounter, type: "image", name: file.name, data: b64, thumb: `data:${file.type};base64,${b64}` });
      } else {
        pendingFiles.push({ id: ++fileIdCounter, type: "file", name: file.name, data: b64 });
      }
    }
    updateSendPreview();
  });
  editor.addEventListener("paste", (e) => {
    if (clipboardItem && clipboardItem.blob) {
      e.preventDefault();
      const item = clipboardItem;
      clipboardItem = null;
      fileToBase64(item.blob).then((b64) => {
        if (item.type === "image") {
          pendingFiles.push({ id: ++fileIdCounter, type: "image", name: item.name, data: b64, thumb: `data:image/png;base64,${b64}` });
        } else {
          pendingFiles.push({ id: ++fileIdCounter, type: "file", name: item.name, data: b64 });
        }
        updateSendPreview();
        showToast(t("added_to_queue"));
      });
      return;
    }
    const items = e.clipboardData?.items;
    if (!items) return;
    let hasImage = false;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        hasImage = true;
        const file = item.getAsFile();
        if (!file) continue;
        fileToBase64(file).then((b64) => {
          pendingFiles.push({ id: ++fileIdCounter, type: "image", name: file.name || "paste.png", data: b64, thumb: `data:${file.type};base64,${b64}` });
          updateSendPreview();
        });
      }
    }
    // 粘贴纯文本：阻止浏览器将 URL 渲染成超链接（带网页标题）
    if (!hasImage) {
      e.preventDefault();
      const text = e.clipboardData.getData("text/plain");
      if (text) {
        insertPlainTextIntoEditor(text);
        updateSendPreview();
      }
    }
  });
}
function showNapcatHelp() {
  alert("NapCat\u8FDE\u63A5\u6559\u7A0B\uFF1A\n1. \u542F\u52A8NapCat Desktop\n2. \u5F00\u542FWebSocket\u670D\u52A1\uFF08\u7AEF\u53E33001\uFF09\n3. \u5F00\u542FHTTP API\uFF08\u7AEF\u53E33000\uFF09");
}
