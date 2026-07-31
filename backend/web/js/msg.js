const cachedFileIds = /* @__PURE__ */ new Set();
async function checkFileCacheStatus() {
  const fileCards = document.querySelectorAll(".msg-file-card[data-file-id]");
  if (!fileCards.length) return;
  const files = [];
  fileCards.forEach((card) => {
    const fid = card.dataset.fileId;
    const fname = card.dataset.fileName || "download";
    if (fid) files.push({ file_id: fid, name: fname });
  });
  if (!files.length) return;
  try {
    const resp = await fetch("/api/file-cache-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files })
    });
    if (!resp.ok) return;
    const data = await resp.json();
    const cached = new Set(data.cached || []);
    fileCards.forEach((card) => {
      const fid = card.dataset.fileId;
      if (fid && cached.has(fid)) {
        cachedFileIds.add(fid);
        card.dataset.cached = "true";
        const statusEl = card.querySelector(".file-status");
        if (statusEl) {
          statusEl.dataset.status = "cached";
          statusEl.innerHTML = '<span class="file-status-icon file-status-done">\u2713</span>';
        }
      } else {
        card.dataset.cached = "false";
      }
    });
  } catch (e) {
  }
}
function isFileCached(cardEl) {
  return cardEl?.dataset.cached === "true";
}
async function loadOlderMessages() {
  if (loadingOlder || noMoreHistory || !currentPeer) return;
  loadingOlder = true;
  const peerKey = pk(currentPeer.type, currentPeer.id);
  const moreEl = document.getElementById("load-more");
  if (moreEl) {
    moreEl.textContent = t("loading");
    moreEl.classList.add("loading");
  }
  const container = document.getElementById("chat-messages");
  const oldHeight = container.scrollHeight;
  loadedCount = Math.min(loadedCount + 20, 200);
  const path = currentPeer.type === "private" ? `/api/messages/private/${currentPeer.id}?count=${loadedCount}` : `/api/messages/group/${currentPeer.id}?count=${loadedCount}`;
  try {
    const result = await apiGet(path);
    const messages = result.data || [];
    if (!currentPeer || pk(currentPeer.type, currentPeer.id) !== peerKey) {
      loadingOlder = false;
      return;
    }
    if (messages.length === 0) {
      noMoreHistory = true;
      if (moreEl) showNoMoreHint(moreEl);
      loadingOlder = false;
      return;
    }
    const existingIds = /* @__PURE__ */ new Set();
    container.querySelectorAll("[data-msg-id]").forEach((el) => existingIds.add(el.dataset.msgId));
    const newMsgs = messages.filter((m) => !existingIds.has(String(m.message_id)));
    if (newMsgs.length === 0) {
      noMoreHistory = true;
      if (moreEl) showNoMoreHint(moreEl);
      loadingOlder = false;
      return;
    }
    earliestMsgId = newMsgs[0].message_id || earliestMsgId;
    newMsgs.forEach((m) => {
      if (m.sender) cacheNick(m.user_id, m.sender.card || m.sender.nickname);
    });
    let olderTimeDivider = 0;
    const frag = document.createDocumentFragment();
    newMsgs.forEach((msg) => {
      if (msg.time && (!olderTimeDivider || msg.time - olderTimeDivider > 300)) {
        const divider = document.createElement("div");
        divider.className = "msg-time-divider";
        divider.textContent = formatTimeDivider(msg.time);
        frag.appendChild(divider);
        olderTimeDivider = msg.time;
      }
      frag.appendChild(createMsgEl(msg));
    });
    if (moreEl && moreEl.nextSibling) {
      container.insertBefore(frag, moreEl.nextSibling);
    } else {
      container.appendChild(frag);
    }
    const newHeight = container.scrollHeight;
    container.scrollTop = newHeight - oldHeight;
    if (noMoreHistory && moreEl) {
      showNoMoreHint(moreEl);
    } else if (moreEl) {
      moreEl.textContent = "\u52A0\u8F7D\u66F4\u65E9\u7684\u6D88\u606F";
      moreEl.classList.remove("loading");
    }
    // 如果正在监听，等 DOM 稳定后同步消息到缓存
    if (typeof syncConversationMemory === "function" && currentPeer) {
      const convKey = pk(currentPeer.type, currentPeer.id);
      if (aiListenConvs[convKey]) {
        syncConversationMemory();
      }
    }
  } catch (e) {
    console.error("\u52A0\u8F7D\u5386\u53F2\u5931\u8D25:", e);
    if (moreEl) {
      moreEl.textContent = t("load_failed_retry");
      moreEl.classList.remove("loading");
    }
  }
  loadingOlder = false;
  if (multiSelectMode) updateMultiSelectUI();
}
function showNoMoreHint(el) {
  el.textContent = "\u2728 " + t("no_more_msg");
  el.style.cursor = "default";
  el.style.color = "#b5a99a";
  el.style.fontSize = "12px";
  el.style.background = "transparent";
  el.classList.remove("loading");
  el.onclick = null;
  el.dataset.noMore = "1";
  setTimeout(() => {
    if (el.parentNode) {
      el.style.transition = "opacity 0.5s";
      el.style.opacity = "0";
    }
  }, 3e3);
}
function setupScrollLoader() {
  const el = document.getElementById("chat-messages");
  if (!el) return;
  const btn = document.getElementById("scroll-to-bottom");
  el.addEventListener("scroll", () => {
    if (btn) {
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distFromBottom > el.clientHeight) {
        btn.classList.add("show");
      } else {
        btn.classList.remove("show");
      }
    }
    const noMoreEl = document.querySelector('[data-no-more="1"]');
    if (noMoreEl && el.scrollTop < 50) {
      noMoreEl.style.transition = "opacity 0.3s";
      noMoreEl.style.opacity = "1";
    }
    if (el.scrollTop < 50 && !loadingOlder && !noMoreHistory && !initialLoading && currentPeer) {
      loadOlderMessages();
    }
  });
}
async function loadGroupMembers(groupId) {
  try {
    const result = await apiGet(`/api/group/${groupId}/members`);
    const members = result.data || [];
    members.forEach((m) => {
      const n = m.card || m.nickname;
      if (n && m.user_id) cacheNick(m.user_id, n);
    });
    groupMembers[groupId] = members;
    updateGroupTitles(groupId);
  } catch (e) {
  }
}
function updateGroupTitles(groupId) {
  if (!groupId || !groupMembers[groupId]) return;
  const members = groupMembers[groupId];
  const container = document.getElementById("chat-messages");
  if (!container) return;
  const roleLabel = { owner: "\u7FA4\u4E3B", admin: "\u7BA1\u7406", member: "" };
  container.querySelectorAll(".msg-wrap").forEach((wrap) => {
    const userId = wrap.dataset.userId;
    if (!userId) return;
    const member = members.find((m) => m.user_id == userId);
    if (!member) return;
    const sender = wrap.querySelector(".msg-sender");
    if (!sender) return;
    sender.querySelectorAll(".msg-tag, .msg-role").forEach((el) => el.remove());
    if (roleLabel[member.role]) {
      const roleEl = document.createElement("span");
      roleEl.className = "msg-role " + member.role;
      roleEl.textContent = roleLabel[member.role];
      sender.appendChild(roleEl);
    }
    var tagText = "";
    if (member.level) tagText = "Lv." + member.level;
    if (member.title) tagText = tagText ? tagText + " " + member.title : member.title;
    if (tagText) {
      const tagEl = document.createElement("span");
      tagEl.className = "msg-tag";
      tagEl.textContent = tagText;
      sender.appendChild(tagEl);
    }
  });
}
function maybeTimeDivider(ts) {
  if (!ts) return;
  if (!lastTimeDivider || ts - lastTimeDivider > 300) {
    const container = document.getElementById("chat-messages");
    const div = document.createElement("div");
    div.className = "msg-time-divider";
    div.textContent = formatTimeDivider(ts);
    container.appendChild(div);
    lastTimeDivider = ts;
  }
}
function renderMessage(msg) {
  const container = document.getElementById("chat-messages");
  if (!container) return;
  container.appendChild(createMsgEl(msg));
}
function isForwardJson(s) {
  try {
    const obj = JSON.parse(s.data);
    const meta = obj.meta || {};
    return !!(meta.detail || obj.prompt && obj.prompt.includes("\u804A\u5929\u8BB0\u5F55"));
  } catch (e) {
    return false;
  }
}
function createMsgEl(msg) {
  const outer = document.createElement("div");
  outer.className = "msg-row " + (msg.is_self ? "self" : "other");
  const row = document.createElement("div");
  row.className = `msg-wrap ${msg.is_self ? "self" : "other"}`;
  if (msg.message_id) row.dataset.msgId = msg.message_id;
  if (msg.user_id) row.dataset.userId = msg.user_id;
  if (msg.time) row.dataset.msgTime = msg.time;
  const _senderName = msg.is_self ? nickCache[Number(selfId)] || "" : msg.sender?.card || msg.sender?.nickname || getNick(msg.user_id) || "";
  row.dataset.senderName = _senderName;
  let _preview = "";
  for (const seg of msg.segments || []) {
    if (seg.type === "text") _preview += seg.text || "";
    else if (seg.type === "image") _preview += "[\u56FE\u7247]";
    else if (seg.type === "face") _preview += "[\u8868\u60C5]";
    else if (seg.type === "at") _preview += "@" + (seg.qq === "all" ? "\u5168\u4F53\u6210\u5458" : getNick(Number(seg.qq)));
    else if (seg.type === "forward") _preview += t("collection");
    else if (seg.type === "record") _preview += "[\u8BED\u97F3]";
    else if (seg.type === "file") _preview += "[\u6587\u4EF6]";
    else if (seg.type === "json") _preview += "[\u5361\u7247]";
    else if (seg.type === "reply") _preview += seg.text ? `\u56DE\u590D\u300C${seg.text}\u300D` : "[\u56DE\u590D]";
    if (_preview.length > 50) break;
  }
  row.dataset.preview = _preview.trim().slice(0, 50);
  if (msg._sending) row.dataset.sending = "1";
  const avatarType = "private";
  const avatarId = msg.is_self ? (msg.self_id || selfId) : msg.user_id;
  let headerHtml = "";
  if (msg.message_type === "group" && !msg.is_self) {
    const senderName = esc(msg.sender.card || msg.sender.nickname || getNick(msg.user_id));
    let titleHtml = "";
    if (msg.group_id && groupMembers[msg.group_id]) {
      const member = groupMembers[msg.group_id].find((m) => m.user_id == msg.user_id);
      if (member) {
        const roleLabel = { owner: "\u7FA4\u4E3B", admin: "\u7BA1\u7406", member: "" };
        if (roleLabel[member.role]) {
          titleHtml += `<span class="msg-role ${member.role}">${roleLabel[member.role]}</span>`;
        }
        let tagText = "";
        if (member.level) tagText = "Lv." + member.level;
        if (member.title) tagText = tagText ? tagText + " " + member.title : member.title;
        if (tagText) titleHtml += `<span class="msg-tag">${esc(tagText)}</span>`;
      }
    }
    headerHtml = `<div class="msg-header"><span class="msg-sender">${senderName}${titleHtml}</span><span class="msg-header-time">${formatTime(msg.time)}</span></div>`;
  } else {
    headerHtml = `<div class="msg-header"><span class="msg-header-time">${formatTime(msg.time)}</span>${msg._sending ? '<span class="msg-status sending"></span>' : ""}</div>`;
  }
  const isRecalled = msg.is_recalled;
  const bubbleSegs = [];
  const cardSegs = [];
  const fileSegs = [];
  const replySegs = [];
  const forwardSegs = [];
  (msg.segments || []).forEach((s) => {
    if (s.type === "forward") forwardSegs.push(s);
    else if (s.type === "json" && isForwardJson(s)) forwardSegs.push(s);
    else if (s.type === "json") cardSegs.push(s);
    else if (s.type === "file") fileSegs.push(s);
    else if (s.type === "reply") replySegs.push(s);
    else bubbleSegs.push(s);
  });
  const bubbleContent = isRecalled ? "" : renderSegs(bubbleSegs, msg);
  const cardContent = isRecalled ? "" : cardSegs.map((s) => renderJson(s)).join("");
  const fileContent = isRecalled ? "" : fileSegs.map((s) => renderFile(s)).join("");
  const forwardContent = isRecalled ? "" : forwardSegs.map((s) => {
    if (s.type === "forward") return renderForward(s);
    try {
      const obj = JSON.parse(s.data);
      const meta = obj.meta || {};
      const detail = meta.detail || {};
      const resid = detail.resid || obj.resId || "";
      const safeId = resid.replace(/'/g, "\\'");
      return `<div class="msg-file" onclick="loadForward('${safeId}')"><span class="msg-file-icon">\u{1F4CB}</span><div class="msg-file-detail"><div class="msg-file-name">${t("merged_forward")}</div><div class="msg-file-size">${t("click_to_expand")}</div></div></div>`;
    } catch (e) {
      return "";
    }
  }).join("");
  const replyContent = isRecalled ? "" : replySegs.map((s) => renderReply(s, msg)).join("");
  const recalledNotice = isRecalled ? '<div class="msg-recalled-notice"><span class="msg-recalled">\u6D88\u606F\u5DF2\u64A4\u56DE</span></div>' : "";

  // 无任何可渲染内容且非撤回时，尝试显示 raw_message 或兜底提示
  const hasAnyContent = bubbleContent || cardContent || fileContent || forwardContent || replyContent;
  const fallbackContent = (!isRecalled && !hasAnyContent)
    ? `<div class="msg-bubble unknown-type">${esc(msg.raw_message || "") || t("unsupported_msg")}</div>`
    : "";
  const msgIdAttr = msg.message_id || "";
  const hasText = bubbleSegs.some((s) => s.type === "text" && (s.text || "").trim());
  const isPureImage = !hasText && bubbleSegs.length > 0 && bubbleSegs.every((s) => ["image", "mface", "face"].includes(s.type));
  const bubbleClass = isPureImage ? "msg-bubble pure-image" : isRecalled ? "msg-bubble recalled" : "msg-bubble";
  row.innerHTML = `
    <img class="msg-avatar" loading="lazy" decoding="async" ${avatarImgAttrs(avatarType, avatarId, 100)} onerror="this.style.background='#ddd'" alt="">
    <div class="msg-body">
      ${headerHtml}
      ${replyContent}
      ${bubbleContent ? `<div class="${bubbleClass}" data-msg-id="${msgIdAttr}">${bubbleContent}</div>` : ""}
      ${forwardContent ? `<div class="msg-forward-wrap" data-msg-id="${msgIdAttr}">${forwardContent}</div>` : ""}
      ${cardContent ? `<div class="msg-cards" ${!bubbleContent && !forwardContent ? `data-msg-id="${msgIdAttr}"` : ""}>${cardContent}</div>` : ""}
      ${fileContent ? `<div class="msg-files" data-msg-id="${msgIdAttr}">${fileContent}</div>` : ""}
      ${fallbackContent}
      ${recalledNotice}
    </div>`;
  outer.appendChild(row);
  bindCachedAvatars(outer);
  return outer;
}
function renderSegs(segs, msg) {
  if (!segs || !segs.length) return "";
  return segs.map((s) => {
    switch (s.type) {
      case "text":
        return renderText(s.text);
      case "image":
        return renderImage(s, msg);
      case "at":
        return renderAt(s);
      case "face":
        return renderFace(s);
      case "reply":
        return renderReply(s, msg);
      case "record":
        return renderRecord(s);
      case "video":
        return renderVideo(s);
      case "file":
        return renderFile(s);
      case "forward":
        return renderForward(s);
      case "json":
        return renderJson(s);
      case "mface":
        return renderMface(s, msg);
      case "poke":
        return '<span class="msg-poke">\u{1F449} \u6233\u4E00\u6233</span>';
      default:
        return `<span class="msg-unknown-seg">[${s.type}]</span>`;
    }
  }).join("");
}
function renderText(text) {
  if (!text) return "";
  const urlRegex = /(https?:\/\/[a-zA-Z0-9:/\?#\[\]@!$&'()*+,;=\-._~%]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((p) => {
    if (/^https?:\/\//.test(p)) return `<a class="msg-link" href="${esc(p)}" target="_blank" rel="noopener">${esc(p)}</a>`;
    return esc(p).replace(/\n/g, "<br>");
  }).join("");
}
function renderImage(s, msg) {
  if (s._preview) {
    const src = s.data?.file || "";
    if (src) return `<img class="msg-image" src="${esc(src)}" onclick="viewImage('${esc(src)}')" alt="">`;
  }
  if (!s.url) return `[\u56FE\u7247]`;
  const fileParam = s.file ? `&file=${encodeURIComponent(s.file)}` : "";
  const midParam = msg && msg.message_id ? `&mid=${encodeURIComponent(msg.message_id)}` : "";
  const proxyUrl = `/api/image-proxy?url=${encodeURIComponent(s.url)}${fileParam}${midParam}`;
  const fallbackSvg = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="140" viewBox="0 0 200 140"><rect width="200" height="140" fill="#faf5ef" rx="12"/><text x="100" y="62" text-anchor="middle" font-size="36">\u2601\uFE0F</text><text x="100" y="95" text-anchor="middle" font-size="13" fill="#b5a99a" font-family="system-ui,sans-serif">\u56FE\u7247\u5DF2\u8FC7\u671F</text></svg>`)}`;
  let sizeAttr = "";
  const cachedSize = sessionStorage.getItem(`img-size:${s.url || s.file}`);
  if (s.width && s.height) {
    const maxW = 240, maxH = 240;
    const scale = Math.min(maxW / s.width, maxH / s.height, 1);
    sizeAttr = ` width="${Math.round(s.width * scale)}" height="${Math.round(s.height * scale)}"`;
  } else if (cachedSize) {
    try {
      const { w, h } = JSON.parse(cachedSize);
      const maxW = 240, maxH = 240;
      const scale = Math.min(maxW / w, maxH / h, 1);
      sizeAttr = ` width="${Math.round(w * scale)}" height="${Math.round(h * scale)}"`;
    } catch (e) {
    }
  }
  const imgUrl = s.url || s.file;
  return `<img class="msg-image loading" loading="lazy" decoding="async" src="${proxyUrl}" data-original-src="${esc(proxyUrl)}"${sizeAttr} onclick="viewImage('${esc(proxyUrl)}')" draggable="true" ondragstart="dragChatFile(event, 'image', 'image.png', '${esc(proxyUrl)}')" onload="this.classList.remove('loading');${imgUrl ? `sessionStorage.setItem('img-size:${imgUrl}',JSON.stringify({w:this.naturalWidth,h:this.naturalHeight}))` : ""}" onerror="this.onerror=null;this.classList.remove('loading');this.classList.add('img-failed');this.src='${fallbackSvg}';this.style.cursor='pointer';this.title='点击重试加载'" alt="">`;
}
function renderAt(s) {
  const qq = String(s.qq);
  if (qq === "all") return `<span class="msg-at">@\u5168\u4F53\u6210\u5458</span>`;
  let name = s.text || "";
  if (name.startsWith("@")) name = name.slice(1);
  if (!name || /^\d+$/.test(name)) name = getNick(qq);
  if (name && !/^\d+$/.test(name)) cacheNick(qq, name);
  return `<span class="msg-at">@${esc(name)}</span>`;
}
const FACE_MAP = { "0": "\u{1F60A}", "1": "\u{1F928}", "2": "\u{1F60D}", "3": "\u{1F62E}", "4": "\u{1F60F}", "5": "\u{1F622}", "6": "\u{1F624}", "7": "\u{1F618}", "8": "\u{1F634}", "9": "\u{1F62D}", "10": "\u{1F605}", "11": "\u{1F621}", "12": "\u{1F61C}", "13": "\u{1F601}", "14": "\u{1F642}", "15": "\u{1F644}", "16": "\u{1F60E}", "17": "\u{1F615}", "18": "\u{1F92F}", "19": "\u{1F92E}", "20": "\u{1F608}", "21": "\u263A\uFE0F", "22": "\u{1F644}", "23": "\u{1F60F}", "24": "\u{1F60B}", "25": "\u{1F62A}", "26": "\u{1F628}", "27": "\u{1F613}", "28": "\u{1F604}", "29": "\u{1F6AC}", "30": "\u{1F4AA}", "31": "\u{1F92C}", "32": "\u2753", "33": "\u{1F92B}", "34": "\u{1F635}", "35": "\u{1F92A}", "36": "\u{1F61E}", "37": "\u{1F480}", "38": "\u{1F528}", "39": "\u{1F44B}", "40": "\u{1F4A6}", "41": "\u{1F976}", "42": "\u{1F495}", "43": "\u{1F998}", "44": "\u{1F62C}", "45": "\u{1F624}", "46": "\u{1F624}", "47": "\u{1F971}", "48": "\u{1F612}", "49": "\u{1F97A}", "50": "\u{1F625}", "51": "\u{1F60F}", "52": "\u{1F61A}", "53": "\u{1F631}", "54": "\u{1F97A}", "55": "\u{1F52A}", "56": "\u{1F349}", "57": "\u{1F37A}", "58": "\u{1F3C0}", "59": "\u{1F3D3}", "60": "\u2615", "61": "\u{1F35C}", "62": "\u{1F437}", "63": "\u{1F339}", "64": "\u{1F940}", "65": "\u{1F444}", "66": "\u2764\uFE0F", "67": "\u{1F494}", "68": "\u{1F382}", "69": "\u26A1", "70": "\u{1F4A3}", "71": "\u{1F5E1}\uFE0F", "72": "\u26BD", "73": "\u{1F41E}", "74": "\u{1F4A9}", "75": "\u{1F319}", "76": "\u2600\uFE0F", "77": "\u{1F381}", "78": "\u{1F917}", "79": "\u{1F44D}", "80": "\u{1F44E}", "81": "\u{1F91D}", "82": "\u270C\uFE0F", "83": "\u{1F64F}", "84": "\u52FE\u5F15", "85": "\u270A", "86": "\u{1F44E}", "87": "\u{1F91F}", "88": "\u{1F645}", "89": "\u{1F44C}", "90": "\u{1F491}", "91": "\u{1F618}", "92": "\u{1F998}", "93": "\u{1F976}", "94": "\u6012", "95": "\u{1F300}", "96": "\u78D5\u5934", "97": "\u56DE\u5934", "98": "\u8DF3\u7EF3", "99": "\u{1F3F3}\uFE0F", "100": "\u{1F926}", "101": "\u{1F483}", "102": "\u{1F617}", "103": "\u{1F94B}", "104": "\u{1F971}", "106": "\u{1F641}", "109": "\u{1F619}", "111": "\u{1F97A}", "116": "\u{1F444}", "118": "\u{1F64F}", "120": "\u270A", "122": "\u{1F91F}", "123": "\u{1F645}", "124": "\u{1F44C}", "125": "\u{1F300}", "129": "\u{1F44B}", "137": "\u{1F486}", "138": "\u{1F485}", "139": "\u{1F933}", "140": "\u{1F483}", "141": "\u{1F57A}", "144": "\u{1F44F}", "145": "\u{1F9D0}", "146": "\u{1F920}", "147": "\u{1F973}", "148": "\u{1F974}", "149": "\u{1F978}", "150": "\u{1F921}", "151": "\u{1F925}", "153": "\u{1FAE1}", "154": "\u{1FAE2}", "155": "\u{1FAE3}", "156": "\u{1FAE0}", "157": "\u{1F911}", "158": "\u{1F92B}", "159": "\u{1F928}", "160": "\u{1F9D0}", "161": "\u{1F913}", "162": "\u{1F608}", "163": "\u{1F47F}", "164": "\u{1F47B}", "165": "\u{1F480}", "166": "\u{1F47D}", "167": "\u{1F47E}", "169": "\u{1F916}", "170": "\u{1F4AA}", "171": "\u{1F5E1}\uFE0F", "172": "\u{1F4A3}", "173": "\u{1F6AC}", "174": "\u{1F47B}", "175": "\u{1F440}", "176": "\u{1F44F}", "177": "\u{1F64F}", "178": "\u{1F91D}", "179": "\u{1F436}", "180": "\u{1F431}", "181": "\u{1F437}", "182": "\u{1F602}", "183": "\u{1F434}", "184": "\u{1F339}", "185": "\u{1F940}", "186": "\u{1F354}", "187": "\u{1F35F}", "188": "\u{1F37A}", "189": "\u{1F3C0}", "190": "\u26BD", "191": "\u{1F3B2}", "192": "\u{1F3AF}", "193": "\u{1F0CF}", "194": "\u{1F3AD}", "195": "\u{1F3A8}", "196": "\u{1F3AC}", "197": "\u{1F3A4}", "198": "\u{1F3A7}", "199": "\u{1F3B8}", "200": "\u{1F3BB}", "201": "\u{1F3C6}", "202": "\u{1F3AE}", "203": "\u{1F3AF}", "204": "\u{1F3B0}", "205": "\u{1F3B2}", "206": "\u{1F9E9}", "207": "\u{1FA84}", "208": "\u{1F9F8}", "210": "\u{1F389}", "211": "\u{1F38A}", "212": "\u{1F38B}", "213": "\u{1F38D}", "214": "\u{1F38E}", "215": "\u{1F38F}", "216": "\u{1F390}", "217": "\u{1F391}", "218": "\u{1F380}", "219": "\u{1F381}", "220": "\u{1F48C}", "221": "\u{1F4EE}", "222": "\u{1F4E2}", "223": "\u{1F4E3}", "224": "\u{1F514}", "225": "\u{1F515}", "226": "\u{1F3BC}", "227": "\u{1F3B5}", "228": "\u{1F3B6}", "229": "\u{1F399}\uFE0F", "230": "\u{1F39A}\uFE0F", "231": "\u{1F39B}\uFE0F", "232": "\u{1F3A4}", "233": "\u{1F3A7}", "234": "\u{1F4FB}", "235": "\u{1F3B7}", "236": "\u{1F3B8}", "237": "\u{1F3B9}", "238": "\u{1F3BA}", "239": "\u{1F3BB}", "240": "\u{1FA95}", "241": "\u{1F941}", "242": "\u{1F4F1}", "243": "\u{1F4F2}", "244": "\u260E\uFE0F", "245": "\u{1F4DE}", "246": "\u{1F4DF}", "247": "\u{1F4E0}", "248": "\u{1F50B}", "249": "\u{1F436}", "250": "\u{1F431}", "251": "\u{1F42D}", "252": "\u{1F602}", "253": "\u{1F439}", "254": "\u{1F430}", "255": "\u{1F98A}" };
const FACE_NAME = { "0": "\u5FAE\u7B11", "1": "\u6487\u5634", "2": "\u8272", "3": "\u53D1\u5446", "4": "\u5F97\u610F", "5": "\u6D41\u6CEA", "6": "\u5BB3\u7F9E", "7": "\u95ED\u5634", "8": "\u7761", "9": "\u5927\u54ED", "10": "\u5C34\u5C2C", "11": "\u53D1\u6012", "12": "\u8C03\u76AE", "13": "\u5472\u7259", "14": "\u5FAE\u7B11", "15": "\u767D\u773C", "16": "\u9177", "17": "\u56E7", "18": "\u6293\u72C2", "19": "\u5410", "20": "\u5077\u7B11", "21": "\u6109\u5FEB", "22": "\u767D\u773C", "23": "\u50B2\u6162", "24": "\u9965\u997F", "25": "\u56F0", "26": "\u60CA\u6050", "27": "\u6D41\u6C57", "28": "\u61A8\u7B11", "29": "\u60A0\u95F2", "30": "\u594B\u6597", "31": "\u5492\u9A82", "32": "\u7591\u95EE", "33": "\u5618", "34": "\u6655", "35": "\u75AF\u4E86", "36": "\u8870", "37": "\u9AB7\u9AC5", "38": "\u6572\u6253", "39": "\u518D\u89C1", "40": "\u64E6\u6C57", "41": "\u53D1\u6296", "42": "\u7231\u60C5", "43": "\u8DF3\u8DF3", "44": "\u574F\u7B11", "45": "\u5DE6\u54FC\u54FC", "46": "\u53F3\u54FC\u54FC", "47": "\u54C8\u6B20", "48": "\u9119\u89C6", "49": "\u59D4\u5C48", "50": "\u5FEB\u54ED\u4E86", "51": "\u9634\u9669", "52": "\u4EB2\u4EB2", "53": "\u5413", "54": "\u53EF\u601C", "55": "\u83DC\u5200", "56": "\u897F\u74DC", "57": "\u5564\u9152", "58": "\u7BEE\u7403", "59": "\u4E52\u4E53", "60": "\u5496\u5561", "61": "\u996D", "62": "\u732A\u5934", "63": "\u73AB\u7470", "64": "\u51CB\u8C22", "65": "\u5634\u5507", "66": "\u7231\u5FC3", "67": "\u5FC3\u788E", "68": "\u86CB\u7CD5", "69": "\u95EA\u7535", "70": "\u70B8\u5F39", "71": "\u5200", "72": "\u8DB3\u7403", "73": "\u74E2\u866B", "74": "\u4FBF\u4FBF", "75": "\u6708\u4EAE", "76": "\u592A\u9633", "77": "\u793C\u7269", "78": "\u62E5\u62B1", "79": "\u5F3A", "80": "\u5F31", "81": "\u63E1\u624B", "82": "\u80DC\u5229", "83": "\u62B1\u62F3", "84": "\u52FE\u5F15", "85": "\u62F3\u5934", "86": "\u5DEE\u52B2", "87": "\u7231\u4F60", "88": "NO", "89": "OK", "96": "\u51B7\u6C57", "97": "\u64E6\u6C57", "98": "\u62A0\u9F3B", "99": "\u9F13\u638C", "100": "\u7CD7\u5927\u4E86", "101": "\u574F\u7B11", "102": "\u5DE6\u54FC\u54FC", "103": "\u53F3\u54FC\u54FC", "104": "\u54C8\u6B20", "106": "\u59D4\u5C48", "109": "\u5DE6\u4EB2\u4EB2", "111": "\u53EF\u601C", "116": "\u793A\u7231", "118": "\u62B1\u62F3", "120": "\u62F3\u5934", "122": "\u7231\u4F60", "123": "NO", "124": "OK", "125": "\u8F6C\u5708", "129": "\u6325\u624B", "137": "\u6CE1\u6FA1", "138": "\u8DF3\u821E", "139": "\u81EA\u62CD", "140": "\u8857\u821E", "141": "\u732E\u543B", "144": "\u559D\u5F69", "145": "\u4ED4\u7EC6\u5206\u6790", "146": "\u5E05\u5446", "147": "\u5E86\u795D", "148": "\u53EF\u601C", "149": "\u5446\u4F4F", "150": "\u5C0F\u4E11", "151": "\u8BF4\u8C0E", "153": "\u656C\u793C", "154": "\u6342\u5634", "155": "\u5077\u770B", "156": "\u878D\u5316", "157": "\u53D1\u8D22", "158": "\u95ED\u5634", "159": "\u6311\u7709", "160": "\u653E\u5927\u955C", "161": "\u5B66\u9738", "162": "\u6076\u9B54", "163": "\u5C0F\u6076\u9B54", "164": "\u5E7D\u7075", "165": "\u9AB7\u9AC5", "166": "\u5916\u661F\u4EBA", "167": "\u673A\u5668\u4EBA", "169": "\u673A\u5668\u4EBA", "170": "\u808C\u8089", "171": "\u5251", "172": "\u70B8\u5F39", "173": "\u62BD\u70DF", "174": "\u5E7D\u7075", "175": "\u773C\u775B", "176": "\u9F13\u638C", "177": "\u7948\u7977", "178": "\u63E1\u624B", "179": "\u67F4\u72AC", "180": "\u732B\u8138", "181": "\u732A\u5934", "182": "\u7B11\u54ED", "183": "\u9A6C", "184": "\u73AB\u7470", "185": "\u67AF\u82B1", "186": "\u6C49\u5821", "187": "\u85AF\u6761", "188": "\u5564\u9152", "189": "\u7BEE\u7403", "190": "\u8DB3\u7403", "191": "\u9AB0\u5B50", "192": "\u98DE\u9556", "193": "\u6251\u514B", "194": "\u9762\u5177", "195": "\u8C03\u8272\u677F", "196": "\u573A\u8BB0\u677F", "197": "\u9EA6\u514B\u98CE", "198": "\u8033\u673A", "199": "\u5409\u4ED6", "200": "\u5C0F\u63D0\u7434", "201": "\u5956\u676F", "202": "\u624B\u67C4", "203": "\u9776\u5FC3", "204": "\u8001\u864E\u673A", "205": "\u9AB0\u5B50", "206": "\u62FC\u56FE", "207": "\u9B54\u6CD5\u68D2", "208": "\u6CF0\u8FEA\u718A", "210": "\u6D3E\u5BF9", "211": "\u5F69\u5E26", "212": "\u6811", "213": "\u7AF9\u5B50", "214": "\u5A03\u5A03", "215": "\u9CA4\u9C7C\u65D7", "216": "\u98CE\u94C3", "217": "\u6708\u89C1", "218": "\u8774\u8776\u7ED3", "219": "\u793C\u7269", "220": "\u60C5\u4E66", "221": "\u90AE\u7BB1", "222": "\u5587\u53ED", "223": "\u558A\u8BDD\u7B52", "224": "\u94C3\u94DB", "225": "\u9759\u97F3", "226": "\u8C31\u53F7", "227": "\u97F3\u7B26", "228": "\u97F3\u4E50", "229": "\u5F55\u97F3", "230": "\u97F3\u91CF", "231": "\u8C03\u97F3", "232": "\u8BDD\u7B52", "233": "\u8033\u673A", "234": "\u6536\u97F3\u673A", "235": "\u8428\u514B\u65AF", "236": "\u5409\u4ED6", "237": "\u94A2\u7434", "238": "\u5C0F\u53F7", "239": "\u63D0\u7434", "240": "\u73ED\u5353\u7434", "241": "\u9F13", "242": "\u624B\u673A", "243": "\u6765\u7535", "244": "\u7535\u8BDD", "245": "\u5EA7\u673A", "246": "\u4F20\u547C", "247": "\u4F20\u771F", "248": "\u7535\u6C60", "249": "\u67F4\u72AC", "250": "\u732B\u8138", "251": "\u9F20", "252": "\u7B11\u54ED", "253": "\u4ED3\u9F20", "254": "\u5154", "255": "\u72D0\u72F8" };
function renderFace(s) {
  const id = String(s.id);
  if (FACE_MAP[id]) return `<span class="qq-face">${FACE_MAP[id]}</span>`;
  const name = FACE_NAME[id] || `\u8868\u60C5${id}`;
  return `<span class="qq-face-text">[${name}]</span>`;
}
function renderReply(s, msg) {
  if (s._replyText) {
    const replyId2 = s.data?.id;
    return `<div class="msg-reply-bar" onclick="scrollToReply(${replyId2})">${esc(s._replyText)}</div>`;
  }
  const replyId = s.id;
  const divId = `reply-${replyId}-${Math.random().toString(36).slice(2, 6)}`;
  fetchReplyPreview(replyId, divId);
  return `<div class="msg-reply-bar" id="${divId}" onclick="scrollToReply(${replyId})">${t("loading_reply")}</div>`;
}
async function fetchReplyPreview(msgId, divId) {
  try {
    const result = await apiGet(`/api/msg/${msgId}`);
    const data = result.data || {};
    const sender = data.sender || {};
    const nick = sender.card || sender.nickname || "";
    const segments = data.segments || [];
    let preview = "";
    let hasImage = false;
    for (const seg of segments) {
      if (seg.type === "text") {
        preview += seg.text || "";
      } else if (seg.type === "image") {
        preview += "[\u56FE\u7247]";
        hasImage = true;
      } else if (seg.type === "face") {
        preview += FACE_MAP[String(seg.id)] || FACE_NAME[String(seg.id)] || "[\u8868\u60C5]";
      } else if (seg.type === "at") {
        preview += seg.qq === "all" ? "@\u5168\u4F53\u6210\u5458" : `@${getNick(seg.qq)}`;
      } else if (seg.type === "reply") {
      } else if (seg.type === "record") {
        preview += "[\u8BED\u97F3]";
      } else if (seg.type === "video") {
        preview += "[\u89C6\u9891]";
      } else if (seg.type === "file") {
        preview += `[\u6587\u4EF6]`;
      } else if (seg.type === "forward") {
        preview += "[\u8F6C\u53D1\u6D88\u606F]";
      } else if (seg.type === "poke") {
        preview += "[\u6233\u4E00\u6233]";
      } else if (seg.type === "mface") {
        preview += "[\u8868\u60C5\u5305]";
      } else if (seg.type === "json") {
        preview += "[\u5361\u7247]";
      } else {
        preview += `[${seg.type}]`;
      }
    }
    preview = preview.trim();
    if (preview.length > 60) preview = preview.slice(0, 60) + "...";
    const el = document.getElementById(divId);
    if (el) el.textContent = nick ? `${nick}: ${preview || t("msg")}` : preview || t("msg");
  } catch (e) {
    const el = document.getElementById(divId);
    if (el) el.textContent = "\u56DE\u590D\u6D88\u606F";
  }
}
function renderRecord(s) {
  return `<div class="msg-record" onclick="window.open('${s.url || "#"}')">
    <i class="msg-voice-icon"></i>
    <div class="msg-record-bars"><span></span><span></span><span></span><span></span></div>
    <span class="msg-voice-label">\u8BED\u97F3</span>
  </div>`;
}
function renderVideo(s) {
  const name = s.name || "\u89C6\u9891.mp4";
  const downloadUrl = s.url || s.file ? `/api/file-proxy?${s.url ? `url=${encodeURIComponent(s.url)}&` : ""}${s.file ? `file=${encodeURIComponent(s.file)}&` : ""}name=${encodeURIComponent(name)}` : "#";
  return `<div class="msg-file-card" data-cached="false" draggable="true" data-file-name="${esc(name)}" data-file-key="${esc(s.file || s.url || "")}" onclick="handleFileClick(this, '${esc(downloadUrl)}')">
    <div class="file-icon-badge" style="background:#6366f1">\u{1F3AC}</div>
    <div class="file-card-info">
      <div class="file-card-name">${esc(name)}</div>
      <div class="file-card-size">\u89C6\u9891</div>
    </div>
    <div class="file-status" data-status="uncached"><span class="file-status-icon">\u2B07</span></div>
  </div>`;
}
function renderFile(s) {
  const ext = (s.name || "").split(".").pop().toLowerCase();
  const formatIcons = {
    pdf: { bg: "#ef4444", label: "PDF" },
    doc: { bg: "#3b82f6", label: "DOC" },
    docx: { bg: "#3b82f6", label: "DOCX" },
    xls: { bg: "#22c55e", label: "XLS" },
    xlsx: { bg: "#22c55e", label: "XLSX" },
    ppt: { bg: "#f97316", label: "PPT" },
    pptx: { bg: "#f97316", label: "PPTX" },
    zip: { bg: "#8b5cf6", label: "ZIP" },
    rar: { bg: "#8b5cf6", label: "RAR" },
    "7z": { bg: "#8b5cf6", label: "7Z" },
    mp3: { bg: "#ec4899", label: "MP3" },
    wav: { bg: "#ec4899", label: "WAV" },
    flac: { bg: "#ec4899", label: "FLAC" },
    mp4: { bg: "#6366f1", label: "MP4" },
    avi: { bg: "#6366f1", label: "AVI" },
    mkv: { bg: "#6366f1", label: "MKV" },
    png: { bg: "#14b8a6", label: "PNG" },
    jpg: { bg: "#14b8a6", label: "JPG" },
    jpeg: { bg: "#14b8a6", label: "JPG" },
    gif: { bg: "#14b8a6", label: "GIF" },
    txt: { bg: "#78716c", label: "TXT" }
  };
  const icon = formatIcons[ext] || { bg: "#9ca3af", label: ext.toUpperCase().slice(0, 4) || "FILE" };
  const downloadUrl = s.url || s.file_id ? `/api/file-proxy?${s.url ? `url=${encodeURIComponent(s.url)}&` : ""}${s.file_id ? `file_id=${encodeURIComponent(s.file_id)}&` : ""}name=${encodeURIComponent(s.name || "download")}` : "";
  const fileKey = s.file_id || s.url || Math.random().toString(36).slice(2);
  return `<div class="msg-file-card" data-cached="false" draggable="true" ondragstart="dragChatFile(event, 'file', '${esc(s.name || "\u6587\u4EF6")}', '${esc(downloadUrl)}')" data-file-id="${esc(s.file_id || "")}" data-file-url="${esc(s.url || "")}" data-file-name="${esc(s.name || "\u6587\u4EF6")}" data-file-key="${esc(fileKey)}" ${downloadUrl ? `onclick="handleFileClick(this, '${esc(downloadUrl)}')"` : ""}>
    <div class="file-icon-badge" style="background:${icon.bg}">${icon.label}</div>
    <div class="file-card-info">
      <div class="file-card-name">${esc(s.name || "\u6587\u4EF6")}</div>
      ${s.file_size ? `<div class="file-card-size">${formatFileSize(s.file_size)}</div>` : ""}
    </div>
    <div class="file-status" data-status="uncached"><span class="file-status-icon">\u2B07</span></div>
  </div>`;
}
function renderForward(s) {
  const id = (s.id || "").replace(/'/g, "\\'");
  return `<div class="msg-file" onclick="loadForward('${id}')"><span class="msg-file-icon">\u{1F4CB}</span><div class="msg-file-detail"><div class="msg-file-name">${t("merged_forward")}</div><div class="msg-file-size">${t("click_to_expand")}</div></div></div>`;
}
function renderJson(s) {
  let title = "\u5361\u7247\u6D88\u606F";
  let jumpUrl = "";
  let desc = "";
  let coverUrl = "";
  try {
    const obj = JSON.parse(s.data);
    const meta = obj.meta || {};
    const d1 = meta.detail_1 || {};
    const news = meta.news || {};
    title = obj.prompt || d1.title || news.title || title;
    desc = d1.desc || news.desc || "";
    jumpUrl = d1.qqdocurl || d1.jumpUrl || news.jumpUrl || obj.jumpUrl || "";
    coverUrl = d1.preview || d1.cover || news.preview || "";
  } catch (e) {
  }
  const coverHtml = coverUrl ? `<img class="card-cover" loading="lazy" decoding="async" src="/api/image-proxy?url=${encodeURIComponent(coverUrl)}" onerror="this.style.display='none'">` : "";
  const descHtml = desc ? `<div class="card-desc">${esc(desc)}</div>` : "";
  if (jumpUrl) {
    return `<a class="msg-card" href="${esc(jumpUrl)}" target="_blank" rel="noopener">${coverHtml}<div class="card-info"><div class="card-title">${esc(title)}</div>${descHtml}</div></a>`;
  }
  return `<div class="msg-card"><div class="card-info"><div class="card-title">${esc(title)}</div>${descHtml}</div></div>`;
}
function renderMface(s, msg) {
  if (s.url) {
    const midParam = msg && msg.message_id ? `&mid=${encodeURIComponent(msg.message_id)}` : "";
    const proxyUrl = `/api/image-proxy?url=${encodeURIComponent(s.url)}${midParam}`;
    const fallbackSvg = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" fill="#faf5ef" rx="8"/><text x="40" y="48" text-anchor="middle" font-size="24">\u{1F60A}</text></svg>`)}`;
    return `<img class="msg-image msg-image-preview" loading="lazy" decoding="async" src="${proxyUrl}" data-original-src="${esc(proxyUrl)}" onerror="this.onerror=null;this.classList.add('img-failed');this.src='${fallbackSvg}'" alt="">`;
  }
  return `[${s.summary || "\u8868\u60C5\u5305"}]`;
}
function renderPoke(notice) {
  showPokeInChat(notice.sender_id, notice.target_id, notice.time || Math.floor(Date.now() / 1e3), notice.suffix, notice.action);
}

// --- 失败图片重试 ---

/** 重试单张失败图片 */
function retryFailedImage(img) {
  const originalSrc = img.dataset.originalSrc;
  if (!originalSrc) return;
  img.classList.add("loading");
  img.classList.remove("img-failed");
  img.src = originalSrc;
  img.title = "";
}

/** 重试所有失败图片（NapCat 重连后自动调用） */
function retryAllFailedImages() {
  const failed = document.querySelectorAll(".msg-image.img-failed");
  failed.forEach(img => retryFailedImage(img));
  if (failed.length > 0) {
  }
}

// 点击失败占位图手动重试
document.addEventListener("click", (e) => {
  if (e.target.classList.contains("img-failed") && e.target.dataset.originalSrc) {
    retryFailedImage(e.target);
  }
});
