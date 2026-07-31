let ctxMenuMsgId = null;
let ctxMenuIsSelf = false;
document.addEventListener("contextmenu", (e) => {
  const bubble = e.target.closest(".msg-bubble") || e.target.closest(".msg-cards") || e.target.closest(".msg-forward-wrap") || e.target.closest(".msg-files");
  if (!bubble) return;
  e.preventDefault();
  const row = bubble.closest(".msg-wrap");
  if (!row) return;
  ctxMenuMsgId = bubble.dataset.msgId || row.dataset.msgId;
  ctxMenuIsSelf = row.classList.contains("self");
  const menu = document.getElementById("msg-context-menu");
  const recallItem = document.getElementById("ctx-recall");
  if (recallItem) {
    const msgTime = row ? parseInt(row.dataset.msgTime) : 0;
    const canRecall = ctxMenuIsSelf && msgTime && Date.now() / 1e3 - msgTime <= 120;
    recallItem.style.display = canRecall ? "" : "none";
  }
  const pokeItem = document.getElementById("ctx-poke");
  if (pokeItem) {
    const userId = row.dataset.userId;
    pokeItem.style.display = userId && String(userId) !== String(selfId) ? "" : "none";
  }
  const addFaceItem = document.getElementById("ctx-add-face");
  if (addFaceItem) {
    const hasImage = bubble.querySelector("img.msg-image");
    addFaceItem.style.display = hasImage ? "" : "none";
  }
  menu.style.display = "block";
  menu.style.left = Math.min(e.clientX, window.innerWidth - 140) + "px";
  menu.style.top = Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 8) + "px";
});
document.addEventListener("click", () => {
  document.getElementById("msg-context-menu").style.display = "none";
});
function ctxReply() {
  if (!ctxMenuMsgId) return;
  const el = document.querySelector(`[data-msg-id="${ctxMenuMsgId}"]`);
  const wrap = el ? el.closest(".msg-wrap") : null;
  const senderName = wrap?.dataset.senderName || "";
  const preview = wrap?.dataset.preview || "";
  const replyText = senderName ? senderName + ": " + preview : preview;
  setReply(ctxMenuMsgId, replyText);
  if (currentPeer && currentPeer.type === "group") {
    if (wrap && wrap.dataset.userId) {
      const uid = wrap.dataset.userId;
      const name = getNick(Number(uid));
      if (name && !pendingAtList) pendingAtList = [];
      if (name && !pendingAtList.includes(String(uid))) {
        pendingAtList.push(String(uid));
        const editor = document.getElementById("chat-editor");
        const atSpan = `<span class="editor-at" contenteditable="false" data-qq="${uid}">@${esc(name)}</span>&nbsp;`;
        editor.insertAdjacentHTML("afterbegin", atSpan);
      }
    }
  }
}
async function ctxRecall() {
  if (!ctxMenuMsgId) return;
  const row = document.querySelector(`[data-msg-id="${ctxMenuMsgId}"]`)?.closest(".msg-wrap");
  if (row) {
    const msgTime = parseInt(row.dataset.msgTime);
    if (msgTime && Date.now() / 1e3 - msgTime > 120) {
      showToast(t("recall_timeout"));
      return;
    }
  }
  try {
    const result = await apiPost("/api/recall", { message_id: Number(ctxMenuMsgId) });
    if (result.data === "ok") {
      if (currentPeer) {
        apiPost("/api/cache/mark-recalled", { conv_key: pk(currentPeer.type, currentPeer.id), message_id: Number(ctxMenuMsgId) }).catch((e) => console.warn("mark recalled cache failed", e));
      }
      const bubble = document.querySelector(`.msg-bubble[data-msg-id="${ctxMenuMsgId}"]`);
      if (bubble) {
        const originalText = bubble.innerText.trim();
        const imgs = bubble.querySelectorAll("img.msg-image");
        const imgUrls = Array.from(imgs).map((img) => {
          let src = img.src;
          if (src.includes("/api/image-proxy?url=")) {
            src = decodeURIComponent(src.split("/api/image-proxy?url=")[1]);
          }
          return src;
        }).filter((u) => u && !u.startsWith("data:"));
        bubble.style.display = "none";
        const msgBody = bubble.closest(".msg-body");
        // 检查是否有回复引用，撤回后重新编辑时自动继承回复状态
        let replyTargetId = "", replyTargetText = "";
        const replyBar = msgBody?.querySelector(".msg-reply-bar");
        if (replyBar) {
          const onclick = replyBar.getAttribute("onclick") || "";
          const m = onclick.match(/scrollToReply\((\d+)\)/);
          if (m) replyTargetId = m[1];
          replyTargetText = replyBar.textContent.trim();
        }
        if (msgBody) {
          const cards = msgBody.querySelector(`.msg-cards[data-msg-id="${ctxMenuMsgId}"]`);
          if (cards) cards.style.display = "none";
          const recallEl = document.createElement("div");
          recallEl.className = "msg-recalled-notice";
          let html = '<span class="msg-recalled">\u6D88\u606F\u5DF2\u64A4\u56DE</span>';
          html += `<span class="msg-reedit" onclick="reeditMsg(this)" data-text="${esc(originalText)}" data-images="${esc(JSON.stringify(imgUrls))}" data-reply-id="${esc(replyTargetId)}" data-reply-text="${esc(replyTargetText)}">${t("reedit_btn")}</span>`;
          recallEl.innerHTML = html;
          msgBody.appendChild(recallEl);
        }
      }
      showToast(t("recalled"));
    } else {
      showToast(t("recall_failed") + ": " + (result.message || "\u8D85\u65F6\u6216\u65E0\u6743\u9650"));
    }
  } catch (e) {
    showToast(t("recall_failed"));
  }
}
function reeditMsg(el) {
  const text = el.dataset.text || "";
  const imgUrls = JSON.parse(el.dataset.images || "[]");
  const editor = document.getElementById("chat-editor");
  editor.focus();
  const cleanText = text.replace(/消息已撤回|重新编辑/g, "").trim();
  if (cleanText) editor.innerText = cleanText;
  // 继承原消息的回复状态
  const replyId = el.dataset.replyId;
  const replyText = el.dataset.replyText;
  if (replyId && replyText) {
    replyTo = { id: Number(replyId), text: replyText };
    document.getElementById("reply-bar-text").textContent = `${t("reply_prefix")}${replyText}`;
    document.getElementById("reply-bar").classList.add("active");
  }
  setTimeout(() => {
    const range = document.createRange();
    const sel = window.getSelection();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }, 10);
  if (imgUrls.length > 0) {
    pendingFiles = imgUrls.map((url, i) => ({
      id: ++fileIdCounter,
      type: "image",
      name: url.split("/").pop() || "image.png",
      url,
      thumb: `/api/image-proxy?url=${encodeURIComponent(url)}`
    }));
    updateSendPreview();
  }
}
async function ctxAddFace() {
  if (!ctxMenuMsgId) return;
  const bubble = document.querySelector(`[data-msg-id="${ctxMenuMsgId}"]`);
  if (!bubble) return;
  const img = bubble.querySelector("img.msg-image");
  if (!img) {
    showToast(t("image_not_found"));
    return;
  }
  let imgUrl = img.src;
  if (imgUrl.includes("/api/image-proxy?url=")) {
    imgUrl = decodeURIComponent(imgUrl.split("/api/image-proxy?url=")[1]);
  }
  if (!imgUrl || imgUrl.startsWith("data:")) {
    showToast(t("image_url_not_found"));
    return;
  }
  try {
    const result = await apiPost("/api/add-face", { url: imgUrl });
    if (result.data === "ok") {
      showToast(t("added_to_favorites"));
      customFaces = [];
    } else {
      showToast(t("add_failed") + ": " + (result.message || "\u672A\u77E5\u9519\u8BEF"));
    }
  } catch (e) {
    showToast(t("add_failed"));
  }
}
function ctxCopy() {
  if (!ctxMenuMsgId) return;
  const bubble = document.querySelector(`[data-msg-id="${ctxMenuMsgId}"]`);
  if (!bubble) return;
  const imgs = bubble.querySelectorAll("img.msg-image");
  const clone = bubble.cloneNode(true);
  clone.querySelectorAll(".msg-reply-bar, .msg-reedit, .msg-header-time, .msg-header, .msg-time, .msg-time-divider").forEach((el) => el.remove());
  clone.querySelectorAll("img.mface-img").forEach((img) => {
    const s = document.createElement("span");
    s.textContent = "[\u8868\u60C5]";
    img.replaceWith(s);
  });
  const text = clone.innerText.trim();
  const hasImage = imgs.length > 0;
  if (hasImage && !text) {
    copyImageToClipboard(imgs[0]);
    fetch(imgs[0].src).then((r) => r.blob()).then((blob) => {
      clipboardItem = { type: "image", name: "image.png", blob };
    }).catch(() => {
    });
    return;
  }
  const fileEl = bubble.querySelector(".msg-file-card");
  if (fileEl) {
    if (!isFileCached(fileEl)) {
      showToast(t("download_before_copy"));
      return;
    }
    const fileId = fileEl.dataset.fileId || "";
    const fileUrl = fileEl.dataset.fileUrl || "";
    const fileName = fileEl.dataset.fileName || "download";
    const proxyUrl = `/api/file-proxy?${fileUrl ? `url=${encodeURIComponent(fileUrl)}&` : ""}${fileId ? `file_id=${encodeURIComponent(fileId)}&` : ""}name=${encodeURIComponent(fileName)}`;
    fetch(proxyUrl).then((r) => {
      if (!r.ok) throw new Error(`\u6587\u4EF6\u6682\u4E0D\u53EF\u7528(${r.status})`);
      return r.blob();
    }).then((blob) => {
      clipboardItem = { type: "file", name: fileName, blob };
      showToast(t("file_copied_paste"));
    }).catch((e) => {
      showToast(t("copy_failed") + ": " + e.message);
    });
    return;
  }
  clone.querySelectorAll("img.msg-image").forEach((img) => {
    const s = document.createElement("span");
    s.textContent = "[\u56FE\u7247]";
    img.replaceWith(s);
  });
  clone.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  clone.querySelectorAll("div, p").forEach((el) => {
    if (el.previousSibling) el.prepend(document.createTextNode("\n"));
  });
  const finalText = clone.innerText.replace(/\n{3,}/g, "\n\n").replace(/^[ \t]+|[ \t]+$/g, "");
  if (finalText) {
    navigator.clipboard.writeText(finalText).then(() => showToast(t("copied")));
  } else {
    showToast(t("nothing_to_copy"));
  }
}
async function copyImageToClipboard(imgEl) {
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const resp = await fetch(imgEl.src);
    const blob = await resp.blob();
    const bitmap = await createImageBitmap(blob);
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    ctx.drawImage(bitmap, 0, 0);
    canvas.toBlob(async (pngBlob) => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
        showToast(t("copied"));
      } catch (e) {
        navigator.clipboard.writeText("[\u56FE\u7247]").then(() => showToast(t("copied")));
      }
    }, "image/png");
  } catch (e) {
    navigator.clipboard.writeText("[\u56FE\u7247]").then(() => showToast(t("copied")));
  }
}
function ctxPoke() {
  if (!currentPeer || !ctxMenuMsgId) return;
  if (currentPeer.type === "private") {
    const row = document.querySelector(`[data-msg-id="${ctxMenuMsgId}"]`)?.closest(".msg-wrap");
    const userId = row?.dataset.userId;
    if (userId && String(userId) === String(selfId)) {
      sendPoke(selfId);
    } else {
      sendPoke();
    }
  } else {
    const row = document.querySelector(`[data-msg-id="${ctxMenuMsgId}"]`)?.closest(".msg-wrap");
    if (!row) return;
    const userId = row.dataset.userId;
    if (userId) sendPoke(userId);
  }
}
let atPanelVisible = false;
let atSearchText = "";
function showAtPanel(searchText) {
  if (!currentPeer || currentPeer.type !== "group") return;
  hideFacePanel();
  closePokePanel();
  atSearchText = searchText.toLowerCase();
  const panel = document.getElementById("at-panel");
  const list = document.getElementById("at-panel-list");
  const members = groupMembers[currentPeer.id] || [];
  const candidates = [];
  if ("全体成员".includes(atSearchText) || "all".includes(atSearchText)) {
    candidates.push({ user_id: "all", name: "全体成员", avatar: "" });
  }
  const filtered = members.filter((m) => {
    const name = (m.card || m.nickname || "").toLowerCase();
    return name.includes(atSearchText);
  }).map((m) => {
    const name = m.card || m.nickname || String(m.user_id);
    return { user_id: String(m.user_id), name, avatar: avatarProxyUrl("private", m.user_id, 40) };
  });
  candidates.push(...filtered);
  if (candidates.length === 0) {
    hideAtPanel();
    return;
  }
  list.innerHTML = candidates.map((m) => {
    const avatarHtml = m.user_id === "all"
      ? '<span class="at-all-avatar">@</span>'
      : `<img src="${m.avatar}">`;
    return `<div class="at-member" onclick="selectAtMember('${esc(String(m.user_id))}','${esc(m.name)}')">${avatarHtml}<span>${esc(m.name)}</span></div>`;
  }).join("");
  panel.style.display = "block";
  atPanelVisible = true;
}
function hideAtPanel() {
  document.getElementById("at-panel").style.display = "none";
  atPanelVisible = false;
}
function selectAtMember(userId, name) {
  const editor = document.getElementById("chat-editor");
  const text = editor.innerText;
  const atIdx = text.lastIndexOf("@");
  if (atIdx >= 0) {
    const before = text.slice(0, atIdx);
    const atSpan = `<span class="editor-at" contenteditable="false" data-qq="${userId}">@${esc(name)}</span>&nbsp;`;
    const textBefore = document.createTextNode(before);
    editor.innerHTML = "";
    editor.appendChild(textBefore);
    editor.insertAdjacentHTML("beforeend", atSpan);
  } else {
    const atSpan = `<span class="editor-at" contenteditable="false" data-qq="${userId}">@${esc(name)}</span>&nbsp;`;
    editor.insertAdjacentHTML("beforeend", atSpan);
  }
  if (!pendingAtList) pendingAtList = [];
  if (!pendingAtList.includes(String(userId))) pendingAtList.push(String(userId));
  hideAtPanel();
  editor.focus();
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}
let customFaces = [];
let facePanelVisible = false;
async function loadCustomFaces() {
  try {
    const result = await apiGet("/api/custom-faces?count=200");
    const allFaces = result.data || [];
    customFaces = allFaces.map((f) => ({
      url: f.url || "",
      local: f.local || false,
      filename: f.filename || "",
      thumb: `/api/face-file/${f.filename}`
    }));
  } catch (e) {
    customFaces = [];
  }
}
function hideFacePanel() {
  document.getElementById("face-panel").style.display = "none";
  facePanelVisible = false;
  document.removeEventListener("mousedown", closeFacePanelOnOutside);
}
function closeFacePanelOnOutside(e) {
  const panel = document.getElementById("face-panel");
  if (!panel.contains(e.target) && !e.target.closest('.toolbar-btn[onclick*="toggleFacePanel"]')) {
    hideFacePanel();
  }
}
function toggleFacePanel() {
  const panel = document.getElementById("face-panel");
  if (facePanelVisible) {
    hideFacePanel();
    return;
  }
  hideAtPanel();
  closePokePanel();
  if (customFaces.length === 0) loadCustomFaces().then(() => {
    renderFacePanel();
  });
  else renderFacePanel();
  panel.style.display = "block";
  facePanelVisible = true;
  setTimeout(() => document.addEventListener("mousedown", closeFacePanelOnOutside), 50);
}
function renderFacePanel() {
  const grid = document.getElementById("face-panel-grid");
  if (customFaces.length === 0) {
    grid.innerHTML = '<div class="empty-hint-md">\u6682\u65E0\u6536\u85CF\u8868\u60C5</div>';
    return;
  }
  grid.innerHTML = customFaces.map(
    (face, i) => `<img class="face-item" src="${face.thumb}" data-index="${i}" onerror="this.style.display='none'">`
  ).join("");
}
document.getElementById("face-panel-grid").addEventListener("click", (e) => {
  const item = e.target.closest(".face-item");
  if (!item) return;
  const index = parseInt(item.dataset.index);
  sendCustomFace(index);
});
async function sendCustomFace(index) {
  if (!currentPeer) return;
  if (index < 0 || index >= customFaces.length) return;
  const face = customFaces[index];
  hideFacePanel();
  if (face.filename) {
    pendingFiles.push({ type: "image", localFile: face.filename, name: face.local ? "\u672C\u5730\u8868\u60C5" : "\u6536\u85CF\u8868\u60C5", thumb: face.thumb, id: Date.now() });
  } else if (face.url) {
    pendingFiles.push({ type: "image", url: face.url, name: "\u6536\u85CF\u8868\u60C5", thumb: face.thumb, id: Date.now() });
  }
  updateSendPreview();
  document.getElementById("chat-editor").focus();
}
document.getElementById("chat-editor").addEventListener("input", (e) => {
  const text = e.target.innerText;
  if (currentPeer && currentPeer.type === "group") {
    const lastAt = text.lastIndexOf("@");
    if (lastAt >= 0) {
      const afterAt = text.slice(lastAt + 1);
      if (!afterAt.includes(" ") && !afterAt.includes("\n")) {
        showAtPanel(afterAt);
        return;
      }
    }
  }
  hideAtPanel();
});
document.getElementById("chat-editor").addEventListener("keydown", (e) => {
  if (e.key !== "Backspace") return;
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  if (!range.collapsed) return;
  const node = range.startContainer;
  const offset = range.startOffset;
  let prevNode = null;
  if (node.nodeType === 3 && offset === 0) {
    prevNode = node.previousSibling;
  } else if (node.nodeType === 1 && offset > 0) {
    prevNode = node.childNodes[offset - 1];
  }
  if (prevNode && prevNode.nodeType === 1 && prevNode.classList && prevNode.classList.contains("editor-at")) {
    e.preventDefault();
    const qq = prevNode.dataset.qq;
    prevNode.remove();
    if (pendingAtList) {
      pendingAtList = pendingAtList.filter((id) => id !== qq);
      if (pendingAtList.length === 0) pendingAtList = null;
    }
    hideAtPanel();
  }
});
function showConvContextMenu(e, conv, key) {
  e.preventDefault();
  e.stopPropagation();
  const old = document.getElementById("conv-ctx-menu");
  if (old) old.remove();
  const isPinned = convPinned.has(key);
  const notifyMode = getNotifyMode(key);
  const menu = document.createElement("div");
  menu.id = "conv-ctx-menu";
  menu.style.cssText = "position:fixed;z-index:2000;background:#fff;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,0.15);padding:4px 0;min-width:140px;";
  const pinSvg = '<svg class="conv-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M15 4.5l3 3L11 14.5 6 15l.5-5z"/><path d="M8.5 14.5L3 20"/></svg>';
  const bellSvg = '<svg class="conv-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
  const bellOffSvg = '<svg class="conv-ctx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  let notifyMenuHtml = "";
  if (conv.type === "group") {
    if (notifyMode !== "all") notifyMenuHtml += `<div class="conv-ctx-item" data-action="set_notify" data-mode="all">${bellSvg} ${t("notify_all")}</div>`;
    if (notifyMode !== "default") notifyMenuHtml += `<div class="conv-ctx-item" data-action="set_notify" data-mode="default">${bellSvg} ${t("notify_default")}</div>`;
    if (notifyMode !== "mute") notifyMenuHtml += `<div class="conv-ctx-item" data-action="set_notify" data-mode="mute">${bellOffSvg} ${t("mute")}</div>`;
  }
  menu.innerHTML = `
    <div class="conv-ctx-item" data-action="pin">${pinSvg} ${isPinned ? t("unpin") : t("pin")}</div>
    ${notifyMenuHtml}`;
  const x = Math.min(e.clientX, window.innerWidth - 140);
  const y = Math.min(e.clientY, window.innerHeight - 60);
  menu.style.left = x + "px";
  menu.style.top = y + "px";
  menu.onclick = (ev) => {
    const item = ev.target.closest(".conv-ctx-item");
    if (!item) return;
    const action = item.dataset.action;
    if (action === "pin") {
      if (isPinned) {
        convPinned.delete(key);
      } else {
        convPinned.add(key);
      }
    } else if (action === "set_notify") {
      const targetMode = item.dataset.mode;
      setNotifyMode(key, targetMode);
      if (targetMode === "mute") delete convUnread[key];
      updateNotifyModeBtn();
    }
    menu.remove();
    sortAndRenderConvList();
    saveLocal();
  };
  document.body.appendChild(menu);
  const closeMenu = () => {
    menu.remove();
    document.removeEventListener("click", closeMenu);
  };
  setTimeout(() => document.addEventListener("click", closeMenu), 0);
}
document.getElementById("search-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    sortAndRenderConvList();
  }
});
document.getElementById("search-input").addEventListener("input", (e) => {
  searchKeyword = e.target.value.trim();
  document.getElementById("search-clear").style.display = searchKeyword ? "inline" : "none";
  sortAndRenderConvList();
});
function clearSearch() {
  const input = document.getElementById("search-input");
  input.value = "";
  searchKeyword = "";
  document.getElementById("search-clear").style.display = "none";
  sortAndRenderConvList();
}
function setConvFilter(filter) {
  convFilter = filter;
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.filter === filter);
  });
  sortAndRenderConvList();
}
let forwardMode = "single";
let forwardMsgIds = [];
let multiSelectMode = false;
let selectedMsgIds = /* @__PURE__ */ new Set();
document.getElementById("chat-messages").addEventListener("click", function(e) {
  if (!multiSelectMode) return;
  const wrap = e.target.closest(".msg-row");
  if (!wrap) return;
  if (wrap.querySelector(".msg-recalled-notice")) return;
  const bubble = wrap.querySelector("[data-msg-id]");
  const mid = bubble?.dataset?.msgId;
  if (!mid) return;
  e.preventDefault();
  e.stopPropagation();
  toggleMsgSelect(mid);
}, true);
function ctxForward() {
  if (!ctxMenuMsgId) return;
  forwardMode = "single";
  forwardMsgIds = [ctxMenuMsgId];
  openForwardModal();
}
function openForwardModal() {
  const modal = document.getElementById("forward-modal");
  if (!modal) {
    console.error("[openForwardModal] forward-modal not found");
    return;
  }
  modal.style.display = "block";
  forwardSelected = [];
  updateForwardSelectedBar();
  const search = document.getElementById("forward-search");
  if (search) {
    search.value = "";
    search.focus();
  }
  renderForwardList();
}
function closeForwardModal() {
  document.getElementById("forward-modal").style.display = "none";
}
let forwardCollapseState = { friends: false, groups: false };
let forwardSelected = [];
function toggleForwardCollapse(section) {
  forwardCollapseState[section] = !forwardCollapseState[section];
  renderForwardList(document.getElementById("forward-search")?.value || "");
}
function isForwardSelected(type, id) {
  return forwardSelected.some((s) => s.type === type && s.id === id);
}
function toggleForwardSelect(type, id, name, avatar) {
  const idx = forwardSelected.findIndex((s) => s.type === type && s.id === id);
  if (idx >= 0) {
    forwardSelected.splice(idx, 1);
  } else {
    forwardSelected.push({ type, id, name, avatar });
  }
  renderForwardList(document.getElementById("forward-search")?.value || "");
  updateForwardSelectedBar();
}
function removeForwardSelect(type, id) {
  forwardSelected = forwardSelected.filter((s) => !(s.type === type && s.id === id));
  renderForwardList(document.getElementById("forward-search")?.value || "");
  updateForwardSelectedBar();
}
function updateForwardSelectedBar() {
  const bar = document.getElementById("forward-selected-bar");
  const btn = document.getElementById("forward-confirm-btn");
  if (forwardSelected.length === 0) {
    bar.innerHTML = "";
    btn.disabled = true;
    return;
  }
  btn.disabled = false;
  let html = "";
  for (const s of forwardSelected) {
    html += `<div class="fwd-sel-avatar">
      <img src="${s.avatar}" alt="">
      <span class="fwd-sel-remove" onclick="event.stopPropagation();removeForwardSelect('${s.type}',${s.id})">\u2715</span>
    </div>`;
  }
  bar.innerHTML = html;
}
function renderForwardList(filter = "") {
  const list = document.getElementById("forward-list");
  const q = filter.toLowerCase();
  let html = "";
  const sortByTime = (a, b) => {
    const aLast = convLastMsg[pk(a.type, a.id)];
    const bLast = convLastMsg[pk(b.type, b.id)];
    return (bLast ? bLast.time : 0) - (aLast ? aLast.time : 0);
  };
  const arrowDown = '<svg class="collapse-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  const arrowRight = '<svg class="collapse-arrow collapsed" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  const friends = conversations.filter((c) => c.type === "private").sort(sortByTime);
  const filteredFriends = friends.filter((c) => {
    const name = c.remark || c.name || c.id;
    return !q || name.toLowerCase().includes(q) || String(c.id).includes(q);
  });
  if (filteredFriends.length) {
    const collapsed = forwardCollapseState.friends;
    html += `<div class="contact-group-label" onclick="toggleForwardCollapse('friends')">${t("friends")} <span class="contact-count">${filteredFriends.length}</span>${collapsed ? arrowRight : arrowDown}</div>`;
    if (!collapsed) {
      for (const c of filteredFriends) {
        const name = c.remark || c.name || c.id;
        const avatar = c.avatar || avatarProxyUrl("private", c.id, 40);
        const sel = isForwardSelected("private", c.id);
        html += `<div class="forward-item${sel ? " selected" : ""}" data-fwd-type="private" data-fwd-id="${c.id}" data-fwd-name="${esc(name)}" data-fwd-avatar="${esc(avatar)}">
          <span class="fi-checkbox${sel ? " checked" : ""}"></span>
          <img src="${avatar}" alt="">
          <span class="fi-name">${esc(name)}</span>
        </div>`;
      }
    }
  }
  const groups = conversations.filter((c) => c.type === "group").sort(sortByTime);
  const filteredGroups = groups.filter((c) => {
    const name = c.name || c.id;
    return !q || name.toLowerCase().includes(q) || String(c.id).includes(q);
  });
  if (filteredGroups.length) {
    const collapsed = forwardCollapseState.groups;
    html += `<div class="contact-group-label" onclick="toggleForwardCollapse('groups')">${t("groups")} <span class="contact-count">${filteredGroups.length}</span>${collapsed ? arrowRight : arrowDown}</div>`;
    if (!collapsed) {
      for (const c of filteredGroups) {
        const name = c.name || c.id;
        const avatar = c.avatar || avatarProxyUrl("group", c.id, 40);
        const sel = isForwardSelected("group", c.id);
        html += `<div class="forward-item${sel ? " selected" : ""}" data-fwd-type="group" data-fwd-id="${c.id}" data-fwd-name="${esc(name)}" data-fwd-avatar="${esc(avatar)}">
          <span class="fi-checkbox${sel ? " checked" : ""}"></span>
          <img src="${avatar}" alt="">
          <span class="fi-name">${esc(name)}</span>
        </div>`;
      }
    }
  }
  list.innerHTML = html || '<div class="empty-hint-lg">' + t("no_contacts_hint") + "</div>";
  list.querySelectorAll(".forward-item[data-fwd-type]").forEach((el) => {
    el.onclick = () => {
      const type = el.dataset.fwdType;
      const id = Number(el.dataset.fwdId);
      const name = el.dataset.fwdName;
      const avatar = el.dataset.fwdAvatar;
      toggleForwardSelect(type, id, name, avatar);
    };
  });
}
function filterForwardList() {
  renderForwardList(document.getElementById("forward-search").value);
}
async function confirmForward() {
  if (forwardSelected.length === 0) return;
  const targets = forwardSelected.map((s) => ({ type: s.type, id: s.id }));
  closeForwardModal();
  cancelMultiSelect();
  await _forwardToTargets(targets);
}
async function _forwardToTargets(targets) {
  let totalOk = 0;
  let totalFail = 0;
  for (const t2 of targets) {
    if (forwardMode === "single") {
      try {
        const result = await apiPost("/api/forward", {
          message_id: Number(forwardMsgIds[0]),
          target_type: t2.type,
          target_id: t2.id
        });
        if (result.data === "ok") totalOk++;
        else totalFail++;
      } catch (e) {
        totalFail++;
      }
    } else if (forwardMode === "merge") {
      try {
        const result = await apiPost("/api/forward-merge", {
          messages: forwardMsgIds.map((mid) => ({ message_id: Number(mid) })),
          target_type: t2.type,
          target_id: t2.id,
          nick_map: nickCache
        });
        if (result.data === "ok") totalOk++;
        else totalFail++;
      } catch (e) {
        totalFail++;
      }
    } else if (forwardMode === "multi") {
      let ok = 0;
      for (const mid of forwardMsgIds) {
        try {
          const result = await apiPost("/api/forward", {
            message_id: Number(mid),
            target_type: t2.type,
            target_id: t2.id
          });
          if (result.data === "ok") ok++;
        } catch (e) {
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      totalOk += ok;
      totalFail += forwardMsgIds.length - ok;
    }
    if (targets.indexOf(t2) < targets.length - 1) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  if (targets.length === 1) {
    showToast(totalOk > 0 ? forwardMode === "merge" ? "\u5DF2\u5408\u5E76\u8F6C\u53D1" : "\u5DF2\u8F6C\u53D1" : "\u8F6C\u53D1\u5931\u8D25");
  } else {
    showToast(`\u5DF2\u8F6C\u53D1\u5230 ${totalOk} \u4E2A\u4F1A\u8BDD${totalFail > 0 ? `\uFF0C${totalFail} \u5931\u8D25` : ""}`);
  }
}
function enterMultiSelect(msgId) {
  multiSelectMode = true;
  selectedMsgIds.clear();
  selectedMsgIds.add(msgId);
  updateMultiSelectUI();
}
function toggleMsgSelect(msgId) {
  if (selectedMsgIds.has(msgId)) {
    selectedMsgIds.delete(msgId);
  } else {
    selectedMsgIds.add(msgId);
  }
  updateMultiSelectUI();
}
function updateMultiSelectUI() {
  const inputPanel = document.getElementById("chat-input-panel");
  const msBar = document.getElementById("multi-select-bar");
  const rows = document.querySelectorAll(".msg-row");
  rows.forEach((el) => {
    const bubble = el.querySelector("[data-msg-id]");
    const mid = bubble?.dataset?.msgId;
    if (!mid) return;
    const isRecalled = !!el.querySelector(".msg-recalled-notice");
    if (multiSelectMode && !isRecalled) {
      el.classList.add("multi-selectable");
      let cb = el.querySelector(".msg-checkbox");
      if (!cb) {
        cb = document.createElement("div");
        cb.className = "msg-checkbox";
        el.insertBefore(cb, el.firstChild);
      }
      if (selectedMsgIds.has(mid)) {
        cb.classList.add("checked");
      } else {
        cb.classList.remove("checked");
      }
    } else {
      el.classList.remove("multi-selectable");
      const cb = el.querySelector(".msg-checkbox");
      if (cb) cb.remove();
    }
  });
  msBar.style.display = multiSelectMode ? "flex" : "none";
  inputPanel.style.display = multiSelectMode ? "none" : "flex";
  document.getElementById("multi-select-count").textContent = `${t("selected")} ${selectedMsgIds.size}`;
}
function cancelMultiSelect() {
  multiSelectMode = false;
  selectedMsgIds.clear();
  updateMultiSelectUI();
  hideFacePanel();
}
function multiForward() {
  if (selectedMsgIds.size === 0) return;
  forwardMode = "multi";
  forwardMsgIds = getOrderedMsgIds(selectedMsgIds).filter((mid) => {
    const el = document.querySelector(`[data-msg-id="${mid}"]`);
    const wrap = el?.closest(".msg-wrap");
    return wrap && !wrap.querySelector(".msg-recalled-notice");
  });
  if (forwardMsgIds.length === 0) {
    showToast(t("no_forward_msg"));
    return;
  }
  openForwardModal();
}
function multiMergeForward() {
  if (selectedMsgIds.size === 0) return;
  forwardMode = "merge";
  forwardMsgIds = getOrderedMsgIds(selectedMsgIds).filter((mid) => {
    const el = document.querySelector(`[data-msg-id="${mid}"]`);
    const wrap = el?.closest(".msg-wrap");
    return wrap && !wrap.querySelector(".msg-recalled-notice");
  });
  if (forwardMsgIds.length === 0) {
    showToast(t("no_forward_msg"));
    return;
  }
  openForwardModal();
}
function getOrderedMsgIds(idSet) {
  const seen = /* @__PURE__ */ new Set();
  const ordered = [];
  // data-msg-id 在 .msg-wrap 上（createMsgEl 中 row.dataset.msgId 设置），也在 .msg-bubble 等子元素上
  // 直接用 .msg-wrap[data-msg-id] 精确匹配，避免 descendant combinator 遗漏
  document.querySelectorAll(".msg-wrap[data-msg-id]").forEach((el) => {
    const mid = el.dataset.msgId;
    if (mid && idSet.has(mid) && !seen.has(mid)) {
      seen.add(mid);
      ordered.push(mid);
    }
  });
  return ordered;
}
(function() {
  const bc = new BroadcastChannel("chat-copilot-tab");
  const tabId = Date.now().toString(36) + Math.random().toString(36).slice(2);
  let closing = false;
  bc.onmessage = (e) => {
    if (closing) return;
    if (e.data.tabId === tabId) return;
    if (e.data.type === "pong") {
      closing = true;
      bc.close();
      window.open("about:blank", "_self");
    } else if (e.data.type === "ping") {
      bc.postMessage({ type: "pong", tabId });
      setTimeout(() => {
        location.reload();
      }, 100);
    }
  };
  bc.postMessage({ type: "ping", tabId });
})();
function ctxMultiSelect() {
  if (!ctxMenuMsgId) return;
  enterMultiSelect(ctxMenuMsgId);
}
let profileCache = {};
let profileSubOpen = false;
function openProfileModal(type, id, anchorEl) {
  const modal = document.getElementById("profile-modal");
  if (modal.style.display === "block" && modal.dataset.profileType === "group" && type === "private") {
    openSubProfile(type, id, Number(modal.dataset.profileId));
    return;
  }
  closeSubProfile();
  const content = document.getElementById("profile-content");
  content.innerHTML = '<div class="profile-loading"><div class="profile-loading-avatar"></div><div class="profile-loading-lines"><div class="profile-loading-line profile-loading-line-60"></div><div class="profile-loading-line profile-loading-line-40"></div></div></div>';
  modal.style.display = "block";
  modal.classList.add("open");
  modal.dataset.profileType = type;
  modal.dataset.profileId = id;
  positionProfileCard(document.getElementById("profile-card-primary"), anchorEl);
  if (type === "private") loadPrivateProfile(id, content);
  else loadGroupProfile(id, content);
}
function openSubProfile(type, id, fromGroupId) {
  const subCard = document.getElementById("profile-card-sub");
  const content = document.getElementById("profile-content-sub");
  content.innerHTML = '<div class="profile-loading"><div class="profile-loading-avatar"></div><div class="profile-loading-lines"><div class="profile-loading-line profile-loading-line-60"></div><div class="profile-loading-line profile-loading-line-40"></div></div></div>';
  subCard.style.display = "flex";
  profileSubOpen = true;
  subCard.dataset.fromGroupId = fromGroupId || "";
  positionSubCard();
  if (type === "private") loadPrivateProfile(id, content);
  else loadGroupProfile(id, content);
}
function positionSubCard() {
  const primaryCard = document.getElementById("profile-card-primary");
  const subCard = document.getElementById("profile-card-sub");
  if (!primaryCard || !subCard) return;
  const pRect = primaryCard.getBoundingClientRect();
  const cw = 320, gap = 10;
  let left = pRect.right + gap;
  let top = pRect.top;
  if (left + cw > window.innerWidth - 10) {
    left = pRect.left - cw - gap;
  }
  if (left < 10) {
    left = pRect.left + 30;
    top = pRect.top - 20;
  }
  subCard.style.top = top + "px";
  subCard.style.left = left + "px";
  requestAnimationFrame(function() {
    var subRect = subCard.getBoundingClientRect();
    if (subRect.bottom > window.innerHeight - 10) {
      var newTop = window.innerHeight - subRect.height - 20;
      if (newTop < 10) newTop = 10;
      subCard.style.top = newTop + "px";
    }
  });
}
function closeSubProfile() {
  const subCard = document.getElementById("profile-card-sub");
  subCard.style.display = "none";
  profileSubOpen = false;
}
function closeProfileModal() {
  const modal = document.getElementById("profile-modal");
  if (profileSubOpen) {
    closeSubProfile();
    return;
  }
  modal.style.display = "none";
  modal.classList.remove("open");
  closeSubProfile();
}
function positionProfileCard(card, anchorEl) {
  if (!anchorEl) {
    card.style.top = "50%";
    card.style.left = "50%";
    card.style.transform = "translate(-50%, -50%)";
    return;
  }
  const rect = anchorEl.getBoundingClientRect();
  const cw = 320, gap = 8;
  let top = rect.top;
  let left = rect.right + gap;
  if (left + cw > window.innerWidth - 10) left = rect.left - cw - gap;
  if (left < 10) left = (window.innerWidth - cw) / 2;
  card.style.top = top + "px";
  card.style.left = left + "px";
  card.style.transform = "none";
  requestAnimationFrame(function() {
    var cardRect = card.getBoundingClientRect();
    if (cardRect.bottom > window.innerHeight - 10) {
      var newTop = window.innerHeight - cardRect.height - 20;
      if (newTop < 10) newTop = 10;
      card.style.top = newTop + "px";
    }
  });
}
async function loadPrivateProfile(userId, targetContent) {
  const content = targetContent || document.getElementById("profile-content");
  const cacheKey = "private_" + userId;
  if (profileCache[cacheKey] && Date.now() - profileCache[cacheKey]._ts < 3e5) {
    renderPrivateProfile(profileCache[cacheKey], content);
    return;
  }
  try {
    const result = await apiGet("/api/user/" + userId);
    const info = result.data || {};
    info._ts = Date.now();
    info.avatar = avatarProxyUrl("private", userId, 640);
    info.user_id = userId;
    const conv = conversations.find((c) => c.type === "private" && c.id == userId);
    if (conv) info._remark = conv.remark || "";
    profileCache[cacheKey] = info;
    renderPrivateProfile(info, content);
  } catch (e) {
    content.innerHTML = '<div class="load-failed">' + t("load_failed") + "</div>";
  }
}
function renderPrivateProfile(info, targetContent) {
  const content = targetContent || document.getElementById("profile-content");
  const sexMap = { male: t("sex_male"), female: t("sex_female"), unknown: "" };
  const sex = sexMap[info.sex] || "";
  const remark = info._remark || info.remark || "";
  const sign = info.longNick || info.signature || "";
  const qid = info.qid || "";
  let fieldsHtml = "";
  if (remark) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("remark") + '</span><span class="profile-field-value">' + esc(remark) + "</span></div>";
  if (info.user_id) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("qq_no") + '</span><span class="profile-field-value">' + info.user_id + "</span></div>";
  if (qid) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("qid_label") + '</span><span class="profile-field-value">' + esc(qid) + "</span></div>";
  if (sex) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("sex") + '</span><span class="profile-field-value">' + sex + "</span></div>";
  if (info.age && info.age > 0) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("age") + '</span><span class="profile-field-value">' + info.age + "</span></div>";
  if (info.level) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("level") + '</span><span class="profile-field-value">Lv.' + info.level + "</span></div>";
  if (sign) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("sign") + '</span><span class="profile-field-value">' + esc(sign) + "</span></div>";
  fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("qzone") + '</span><span class="profile-field-value"><a href="https://user.qzone.qq.com/' + info.user_id + '" target="_blank">' + t("qzone_link") + "</a></span></div>";
  const isFriend = conversations.some((c) => c.type === "private" && c.id == info.user_id && !c.isTemp);
  const hasTempConv = conversations.some((c) => c.type === "private" && c.id == info.user_id && c.isTemp);
  content.innerHTML = `<div class="profile-hero"><div class="profile-avatar-wrap" onclick="viewImage('` + info.avatar + `')"><img class="profile-avatar" src="` + info.avatar + `" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2256%22 height=%2256%22><rect width=%2256%22 height=%2256%22 fill=%22%23ddd%22 rx=%2212%22/></svg>'" alt=""><div class="profile-avatar-zoom"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg></div></div><div class="profile-hero-info"><div class="profile-hero-name">` + esc(info.nickname || "") + "</div>" + (remark && remark !== info.nickname ? '<div class="profile-hero-remark">' + t("remark") + ": " + esc(remark) + "</div>" : "") + '</div></div><div class="profile-divider"></div><div class="profile-fields">' + fieldsHtml + "</div>" + (function() {
    if (isFriend) {
      return '<div class="profile-divider"></div><div class="profile-action-wrap"><button class="profile-action-btn" onclick="openFriendConv(' + info.user_id + ')">' + t("send_msg") + "</button></div>";
    }
    if (hasTempConv) {
      return '<div class="profile-divider"></div><div class="profile-action-wrap"><button class="profile-action-btn" onclick="openFriendConv(' + info.user_id + ')">' + t("send_msg") + "</button></div>";
    }
    var fromGroupId = _getProfileFromGroupId();
    if (fromGroupId) {
      return '<div class="profile-divider"></div><div class="profile-action-wrap"><button class="profile-action-btn" onclick="createTempConvAndOpen(' + info.user_id + "," + fromGroupId + ",'" + esc(info.nickname || "") + `')">` + t("start_temp_conv") + "</button></div>";
    }
    return "";
  })();
  repositionProfileCard();
}
function openFriendConv(userId) {
  const conv = conversations.find((c) => c.type === "private" && c.id == userId);
  if (conv) {
    openConversation(conv);
  }
}
function _getProfileFromGroupId() {
  const subCard = document.getElementById("profile-card-sub");
  if (subCard && subCard.dataset.fromGroupId) return subCard.dataset.fromGroupId;
  if (currentPeer && currentPeer.type === "group") return currentPeer.id;
  const modal = document.getElementById("profile-modal");
  if (modal && modal.dataset.profileType === "group") return modal.dataset.profileId;
  return null;
}
function createTempConvAndOpen(userId, groupId, nickname) {
  const tempConv = createTempConv(userId, groupId, nickname);
  openConversation(tempConv);
}
async function startTempConvFromProfile(userId, nickname) {
  const existing = findTempConvs(userId);
  if (existing.length > 0) {
    openConversation(existing[0]);
    return;
  }
  showToast(t("temp_conv_poke_error"));
}
async function loadGroupProfile(groupId, targetContent) {
  const content = targetContent || document.getElementById("profile-content");
  const cacheKey = "group_" + groupId;
  if (profileCache[cacheKey] && Date.now() - profileCache[cacheKey]._ts < 3e5) {
    renderGroupProfile(profileCache[cacheKey], content);
    return;
  }
  try {
    const [infoResult, noticeResult, membersResult] = await Promise.all([
      apiGet("/api/group/" + groupId),
      apiGet("/api/group/" + groupId + "/notice").catch(function() {
        return { data: [] };
      }),
      apiGet("/api/group/" + groupId + "/members")
    ]);
    const info = infoResult.data || {};
    const notices = noticeResult.data || [];
    const members = membersResult.data || [];
    info._ts = Date.now();
    info._notices = notices;
    info._members = members;
    info._avatar = avatarProxyUrl("group", groupId, 640);
    profileCache[cacheKey] = info;
    renderGroupProfile(info, content);
  } catch (e) {
    content.innerHTML = '<div class="load-failed">' + t("load_failed") + "</div>";
  }
}
function renderGroupProfile(info, targetContent) {
  const content = targetContent || document.getElementById("profile-content");
  const members = info._members || [];
  const notices = info._notices || [];
  const memberCount = info.member_count || members.length || "?";
  const maxMember = info.max_member_count || "";
  const isAllShut = info.group_all_shut;
  const roleOrder = { owner: 0, admin: 1, member: 2 };
  const sorted = members.slice().sort(function(a, b) {
    return (a.role in roleOrder ? roleOrder[a.role] : 2) - (b.role in roleOrder ? roleOrder[b.role] : 2);
  });
  const roleLabel = { owner: "\u7FA4\u4E3B", admin: "\u7BA1\u7406", member: "" };
  var fieldsHtml = "";
  if (info.group_remark) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("remark") + '</span><span class="profile-field-value">' + esc(info.group_remark) + "</span></div>";
  fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("group_no") + '</span><span class="profile-field-value">' + info.group_id + "</span></div>";
  fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("members") + '</span><span class="profile-field-value">' + memberCount + (maxMember ? " / " + maxMember : "") + "</span></div>";
  if (isAllShut !== void 0) fieldsHtml += '<div class="profile-field"><span class="profile-field-label">' + t("muted") + '</span><span class="profile-field-value">' + (isAllShut ? t("all_muted") : t("normal")) + "</span></div>";
  var noticeHtml = "";
  if (notices.length > 0) {
    noticeHtml = '<div class="profile-section-title">' + t("group_notice") + '</div><div class="profile-notice">';
    notices.forEach(function(n) {
      var msg = n.message || {};
      var text = msg.text || n.text || n.content || "";
      var tempEl = document.createElement("textarea");
      tempEl.innerHTML = text;
      text = tempEl.value;
      text = text.replace(/\\n/g, "\n");
      var sender = n.sender_id || n.u || "";
      var time = n.publish_time || n.ts || "";
      noticeHtml += '<div class="profile-notice-item"><div class="profile-notice-text">' + esc(text).replace(/\n/g, "<br>") + "</div>" + (sender || time ? '<div class="profile-notice-meta">' + (sender ? t("publisher") + ": " + sender : "") + (time ? " \xB7 " + new Date(time * 1e3).toLocaleDateString() : "") + "</div>" : "") + "</div>";
    });
    noticeHtml += "</div>";
  }
  var membersHtml = '<div class="profile-members-header"><span class="profile-section-title">' + t("group_members_label") + " (" + memberCount + ")</span></div>";
  membersHtml += '<input class="profile-member-search" type="text" placeholder="' + t("search_member") + '" oninput="filterProfileMembers(this.value)"></input>';
  membersHtml += '<div class="profile-member-list" id="profile-member-list">';
  sorted.forEach(function(m) {
    var name = m.card || m.nickname || "";
    var role = m.role || "member";
    var title = m.title || "";
    var level = m.level || "";
    var tagText = "";
    if (level) tagText = "Lv." + level;
    if (title) tagText = tagText ? tagText + " " + title : title;
    var avatar = avatarProxyUrl("private", m.user_id, 140);
    membersHtml += '<div class="profile-member" data-name="' + esc(name.toLowerCase()) + '" data-uid="' + m.user_id + '"><img class="profile-member-avatar" src="' + avatar + `" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2228%22 height=%2228%22><rect width=%2228%22 height=%2228%22 fill=%22%23ddd%22 rx=%2214%22/></svg>'" alt="" onclick="openProfileModal('private',` + m.user_id + ',this)"><div class="profile-member-info"><div class="profile-member-row"><span class="profile-member-name">' + esc(name) + '</span><span class="profile-member-tags">' + (roleLabel[role] ? '<span class="profile-member-role ' + role + '">' + roleLabel[role] + "</span>" : "") + (tagText ? '<span class="msg-tag">' + esc(tagText) + "</span>" : "") + "</span></div></div></div>";
  });
  membersHtml += "</div>";
  content.innerHTML = `<div class="profile-hero"><div class="profile-avatar-wrap" onclick="viewImage('` + info._avatar + `')"><img class="profile-avatar" src="` + info._avatar + `" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2256%22 height=%2256%22><rect width=%2256%22 height=%2256%22 fill=%22%23ddd%22 rx=%2212%22/></svg>'" alt=""><div class="profile-avatar-zoom"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg></div></div><div class="profile-hero-info"><div class="profile-hero-name">` + esc(info.group_name || "") + '</div><div class="profile-hero-sub">' + memberCount + ' \u4F4D\u6210\u5458</div></div></div><div class="profile-divider"></div><div class="profile-fields">' + fieldsHtml + '</div><div class="profile-divider"></div>' + noticeHtml + '<div class="profile-divider"></div>' + membersHtml;
  repositionProfileCard();
}
function repositionProfileCard() {
  var card = document.querySelector("#profile-modal .profile-card");
  if (!card) return;
  requestAnimationFrame(function() {
    var cardRect = card.getBoundingClientRect();
    if (cardRect.bottom > window.innerHeight - 10) {
      var newTop = window.innerHeight - cardRect.height - 20;
      if (newTop < 10) newTop = 10;
      card.style.top = newTop + "px";
    }
  });
}
function filterProfileMembers(keyword) {
  var list = document.getElementById("profile-member-list");
  if (!list) return;
  var k = keyword.toLowerCase().trim();
  list.querySelectorAll(".profile-member").forEach(function(el) {
    el.style.display = !k || el.dataset.name.indexOf(k) >= 0 ? "" : "none";
  });
}
document.querySelector('[data-action="view-info"]')?.addEventListener("click", function() {
  if (!currentPeer) return;
  openProfileModal(currentPeer.type, currentPeer.id, this);
});
document.getElementById("chat-messages").addEventListener("click", function(e) {
  var avatarEl = e.target.closest(".msg-avatar");
  if (!avatarEl) return;
  var wrap = avatarEl.closest(".msg-wrap");
  if (!wrap) return;
  var userId = wrap.dataset.userId;
  if (userId) openProfileModal("private", userId, avatarEl);
});
function openSelfProfile() {
  if (!selfId) return;
  openProfileModal("private", selfId, document.getElementById("self-avatar"));
}
