function pk(type, id) {
  return `${type}_${id}`;
}
const AVATAR_CHECK_TOKEN = Date.now().toString(36);
function avatarProxyUrl(type, id, size = 640, check = false) {
  if (!id) return "";
  const safeType = type === "group" ? "group" : "private";
  const checkParam = check ? `&check=${AVATAR_CHECK_TOKEN}` : "";
  return `/api/avatar-proxy?type=${safeType}&id=${encodeURIComponent(id)}&size=${encodeURIComponent(size)}${checkParam}`;
}
const AVATAR_PLACEHOLDER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' rx='6' fill='%23e0e0e0'/%3E%3C/svg%3E";
const _avatarBlobCache = new Map();
const _avatarFetchPromises = new Map();
const _avatarRefreshPromises = new Map();
let _avatarRefreshQueueIndex = 0;
let _avatarObserver = null;
function avatarImgAttrs(type, id, size = 100) {
  const src = avatarProxyUrl(type, id, size);
  const key = `${type === "group" ? "group" : "private"}_${id}_${size}`;
  const safeType = type === "group" ? "group" : "private";
  return `src="${AVATAR_PLACEHOLDER}" data-avatar-src="${src}" data-avatar-key="${key}" data-avatar-type="${safeType}" data-avatar-id="${id}" data-avatar-size="${size}"`;
}
function _applyAvatarBlob(key, objectUrl) {
  _avatarBlobCache.set(key, objectUrl);
  document.querySelectorAll?.(`img[data-avatar-key="${key}"]`).forEach((img) => {
    img.src = objectUrl;
  });
}
function _scheduleAvatarRefresh(key, type, id, size) {
  if (!key || !id || _avatarRefreshPromises.has(key)) return;
  const delay = Math.min(15000, 1200 + _avatarRefreshQueueIndex++ * 250);
  const promise = new Promise((resolve) => setTimeout(resolve, delay))
    .then(() => fetch(avatarProxyUrl(type, id, size, true), { cache: "no-store" }))
    .then((resp) => {
      if (!resp.ok) throw new Error("avatar refresh failed");
      return resp.blob();
    })
    .then((blob) => {
      const oldUrl = _avatarBlobCache.get(key);
      const objectUrl = URL.createObjectURL(blob);
      _applyAvatarBlob(key, objectUrl);
      if (oldUrl && oldUrl.startsWith("blob:")) URL.revokeObjectURL(oldUrl);
    })
    .catch(() => {})
    .finally(() => _avatarRefreshPromises.delete(key));
  _avatarRefreshPromises.set(key, promise);
}
function bindCachedAvatars(root) {
  const scope = root || document;
  scope.querySelectorAll?.("img[data-avatar-src]").forEach((img) => {
    if (img.dataset.avatarBound === "1") return;
    img.dataset.avatarBound = "1";
    const key = img.dataset.avatarKey || img.dataset.avatarSrc;
    const src = img.dataset.avatarSrc;
    if (!src) return;
    if (_avatarBlobCache.has(key)) {
      img.src = _avatarBlobCache.get(key);
      _scheduleAvatarRefresh(key, img.dataset.avatarType, img.dataset.avatarId, img.dataset.avatarSize || 100);
      return;
    }
    let promise = _avatarFetchPromises.get(key);
    if (!promise) {
      promise = fetch(src, { cache: "force-cache" })
        .then((resp) => {
          if (!resp.ok) throw new Error("avatar fetch failed");
          return resp.blob();
        })
        .then((blob) => {
          const objectUrl = URL.createObjectURL(blob);
          _applyAvatarBlob(key, objectUrl);
          _avatarFetchPromises.delete(key);
          return objectUrl;
        })
        .catch(() => {
          _avatarFetchPromises.delete(key);
          return src;
        });
      _avatarFetchPromises.set(key, promise);
    }
    promise.then((resolvedSrc) => {
      img.src = resolvedSrc;
      _scheduleAvatarRefresh(key, img.dataset.avatarType, img.dataset.avatarId, img.dataset.avatarSize || 100);
    });
  });
}
function observeCachedAvatars(root) {
  const scope = root || document;
  const imgs = scope.querySelectorAll?.("img[data-avatar-src]");
  if (!imgs || imgs.length === 0) return;
  if (!("IntersectionObserver" in window)) {
    bindCachedAvatars(scope);
    return;
  }
  if (!_avatarObserver) {
    const convPanel = document.getElementById("conv-list") || document.getElementById("conv-panel");
    _avatarObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        _avatarObserver.unobserve(entry.target);
        bindCachedAvatars(entry.target.parentElement || entry.target);
      });
    }, { root: convPanel || null, rootMargin: "120px 0px", threshold: 0.01 });
  }
  imgs.forEach((img) => {
    if (img.dataset.avatarObserved === "1" || img.dataset.avatarBound === "1") return;
    img.dataset.avatarObserved = "1";
    _avatarObserver.observe(img);
  });
}
function escHtml(str) {
  if (!str) return "";
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
function _migrateNotifyMode(data) {
  if (Object.keys(convNotifyMode).length > 0) return;
  const notifyAllKeys = data.conv_notify_all || [...convNotifyAll];
  notifyAllKeys.forEach((k) => {
    convNotifyMode[k] = "all";
  });
  const mutedKeys = data.conv_muted || [...convMuted];
  mutedKeys.forEach((k) => {
    if (!convNotifyMode[k]) convNotifyMode[k] = "mute";
  });
  convMuted.clear();
  convNotifyAll.clear();
}
function formatTime(ts) {
  if (!ts) return "";
  const d = new Date(ts * 1e3);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function getUserStatusLabel(s) {
  const map = {
    0: { label: t("status_unknown"), cls: "offline" },
    10: { label: t("status_online"), cls: "online" },
    20: { label: t("status_offline"), cls: "offline" },
    30: { label: t("status_away"), cls: "away" },
    40: { label: t("status_busy"), cls: "busy" },
    50: { label: t("status_dnd"), cls: "busy" }
  };
  return map[s] || map[0];
}
const STATUS_TTL = 5 * 60 * 1e3;
function updateUserStatusDom(uid) {
  const cached = userStatusCache[uid];
  if (!cached) return;
  const s = getUserStatusLabel(cached.status);
  const html = `<span class="conv-status-dot ${s.cls}"></span>${s.label}`;
  const el = document.querySelector(`.conv-item[data-uid="${uid}"] .conv-user-status`);
  if (el) el.innerHTML = html;
  if (currentPeer && currentPeer.type === "private" && !currentPeer.isTemp && currentPeer.id === uid) {
    const hEl = document.getElementById("chat-header-status");
    if (hEl) {
      hEl.innerHTML = html;
      hEl.style.display = "";
    }
  }
}
async function fetchSingleStatus(uid) {
  try {
    const r = await apiGet(`/api/user_status?user_id=${uid}`);
    if (r.data && r.data.status !== void 0) {
      userStatusCache[uid] = { ...r.data, ts: Date.now() };
    } else {
      userStatusCache[uid] = { status: 0, ts: Date.now() };
    }
  } catch {
    userStatusCache[uid] = { status: 0, ts: Date.now() };
  }
  updateUserStatusDom(uid);
}
async function fetchUserStatuses() {
  if (document.visibilityState !== "visible") return;
  const now = Date.now();
  const visibleUids = [...document.querySelectorAll('.conv-item[data-conv-type="private"]')].slice(0, 20).map((el) => Number(el.dataset.uid)).filter(Boolean);
  const toFetch = visibleUids.filter((uid) => {
    const cached = userStatusCache[uid];
    return !cached || now - cached.ts > STATUS_TTL;
  });
  if (!toFetch.length) return;
  toFetch.forEach((uid) => {
    apiGet(`/api/user_status?user_id=${uid}`).then((r) => {
      if (r.data && r.data.status !== void 0) {
        userStatusCache[uid] = { ...r.data, ts: Date.now() };
      } else {
        userStatusCache[uid] = { status: 0, ts: Date.now() };
      }
      updateUserStatusDom(uid);
    }).catch(() => {
      userStatusCache[uid] = { status: 0, ts: Date.now() };
      updateUserStatusDom(uid);
    });
  });
}
let _statusTimer = null;
function startStatusPolling() {
  if (_statusTimer) return;
  _statusTimer = setInterval(fetchUserStatuses, 3 * 60 * 1e3);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") fetchUserStatuses();
  });
}
function formatTimeDivider(ts) {
  if (!ts) return "";
  const d = new Date(ts * 1e3), now = /* @__PURE__ */ new Date();
  const hh = String(d.getHours()).padStart(2, "0"), mm = String(d.getMinutes()).padStart(2, "0");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.floor((today - msgDay) / 864e5);
  if (diff === 0) return `${hh}:${mm}`;
  if (diff === 1) return `\u6628\u5929 ${hh}:${mm}`;
  if (diff < 7) return `${["\u5468\u65E5", "\u5468\u4E00", "\u5468\u4E8C", "\u5468\u4E09", "\u5468\u56DB", "\u5468\u4E94", "\u5468\u516D"][d.getDay()]} ${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}
function formatFileSize(bytes) {
  if (!bytes) return "";
  const n = parseInt(bytes);
  if (isNaN(n)) return "";
  if (n < 1024) return n + " B";
  if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
  return (n / 1048576).toFixed(1) + " MB";
}
const fileDownloaded = /* @__PURE__ */ new Set();
function handleFileClick(cardEl, url) {
  const fileKey = cardEl.dataset.fileKey || "";
  const statusEl = cardEl.querySelector(".file-status");
  const sizeEl = cardEl.querySelector(".file-card-size");
  if (fileDownloaded.has(fileKey)) {
    downloadFile(url);
    return;
  }
  if (statusEl && statusEl.dataset.status === "downloading") return;
  if (statusEl) {
    statusEl.dataset.status = "downloading";
    statusEl.innerHTML = '<span class="file-status-icon file-status-uploading">0%</span>';
  }
  cardEl.style.cursor = "wait";
  const nameMatch = url.match(/[?&]name=([^&]+)/);
  const fileName = nameMatch ? decodeURIComponent(nameMatch[1]) : "download";
  const xhr = new XMLHttpRequest();
  xhr.open("GET", url);
  xhr.responseType = "blob";
  xhr.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.round(e.loaded / e.total * 100);
      if (statusEl) {
        statusEl.innerHTML = `<span class="file-status-icon file-status-uploading">${pct}%</span>`;
      }
      if (sizeEl && !sizeEl.textContent.trim()) {
        sizeEl.textContent = formatFileSize(e.total);
      }
    }
  };
  xhr.onload = () => {
    if (xhr.status >= 200 && xhr.status < 300) {
      fileDownloaded.add(fileKey);
      cardEl.dataset.cached = "true";
      const fid = cardEl.dataset.fileId;
      if (fid) cachedFileIds.add(fid);
      if (statusEl) {
        statusEl.dataset.status = "cached";
        statusEl.innerHTML = '<span class="file-status-icon file-status-done">\u2713</span>';
      }
      const blob = xhr.response;
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(blobUrl);
    } else {
      if (statusEl) {
        statusEl.dataset.status = "uncached";
        statusEl.innerHTML = '<span class="file-status-icon">\u2B07</span>';
      }
      showToast(t("file_unavailable"));
    }
    cardEl.style.cursor = "";
  };
  xhr.onerror = () => {
    if (statusEl) {
      statusEl.dataset.status = "uncached";
      statusEl.innerHTML = '<span class="file-status-icon">\u2B07</span>';
    }
    cardEl.style.cursor = "";
  };
  xhr.send();
}
function downloadFile(url) {
  const nameMatch = url.match(/[?&]name=([^&]+)/);
  const fileName = nameMatch ? decodeURIComponent(nameMatch[1]) : "download";
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.target = "_blank";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
let clipboardItem = null;
function dragChatFile(e, type, name, proxyUrl) {
  if (type === "file") {
    const card = e.target.closest(".msg-file-card");
    if (!isFileCached(card)) {
      e.preventDefault();
      showToast(t("drag_download_first"));
      return;
    }
  }
  e.dataTransfer.setData("application/x-chat-file", JSON.stringify({ type, name, proxyUrl }));
  e.dataTransfer.effectAllowed = "copy";
}
function getNick(userId) {
  if (!userId) return "\u672A\u77E5";
  const uid = String(userId);
  if (nickCache[uid]) return nickCache[uid];
  return uid;
}
function cacheNick(userId, nick) {
  if (!userId || !nick) return;
  nickCache[String(userId)] = nick;
}
function cleanPreview(raw) {
  if (!raw) return "";
  return raw.replace(/\[CQ:image[^\]]*\]/g, t("img")).replace(/\[CQ:face[^\]]*\]/g, t("face")).replace(/\[CQ:mface[^\]]*\]/g, t("mface")).replace(/\[CQ:record[^\]]*\]/g, t("voice")).replace(/\[CQ:video[^\]]*\]/g, t("video")).replace(/\[CQ:file[^\]]*\]/g, t("file")).replace(/\[CQ:at,qq=all[^\]]*\]/g, "@" + t("all_member")).replace(/\[CQ:at,qq=(\d+)[^\]]*\]/g, (_, q) => `@${getNick(q)}`).replace(/\[CQ:reply[^\]]*\]\s*/g, "").replace(/\[CQ:forward[^\]]*\]/g, t("forward_msg")).replace(/\[CQ:json[^\]]*\]/g, t("card")).replace(/\[CQ:poke[^\]]*\]/g, t("poke")).replace(/\[CQ:[^\]]*\]/g, "");
}
function esc(t2) {
  if (!t2) return "";
  const d = document.createElement("div");
  d.textContent = String(t2);
  return d.innerHTML;
}
function scrollToBottom() {
  const el = document.getElementById("chat-messages");
  if (el) el.scrollTop = el.scrollHeight;
}
function isAtBottom() {
  const el = document.getElementById("chat-messages");
  if (!el) return false;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 50;
}
document.addEventListener("load", (e) => {
  if (e.target.classList?.contains("msg-image") && isAtBottom()) {
    scrollToBottom();
  }
}, true);
