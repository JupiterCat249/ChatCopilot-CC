const STORAGE_KEY_CONV = "cc_conv_data";
const STORAGE_KEY_NICK = "cc_nick_cache";
const STORAGE_KEY_SELF = "cc_self_info";
const STORAGE_KEY_MSGS = "cc_msg_cache";
let cacheSaveTimer = null;
function saveLocal() {
  try {
    const convData = conversations.map((c) => {
      const key = pk(c.type, c.id);
      const last = convLastMsg[key];
      return { ...c, _lastMsg: last || null };
    });
    localStorage.setItem(STORAGE_KEY_CONV, JSON.stringify(convData));
    localStorage.setItem(STORAGE_KEY_NICK, JSON.stringify(nickCache));
    if (selfId) localStorage.setItem(STORAGE_KEY_SELF, JSON.stringify({ selfId }));
    localStorage.setItem("cc_poke_records", JSON.stringify(convPokeRecords));
    localStorage.setItem("cc_notify_mode", JSON.stringify(convNotifyMode));
  } catch (e) {
  }
  if (cacheSaveTimer) clearTimeout(cacheSaveTimer);
  cacheSaveTimer = setTimeout(saveToBackend, 2e3);
}
async function saveToBackend() {
  try {
    const convData = conversations.map((c) => {
      const key = pk(c.type, c.id);
      const last = convLastMsg[key];
      return { ...c, _lastMsg: last || null };
    });
    await apiPost("/api/cache", {
      conversations: convData,
      nick_cache: nickCache,
      self_info: selfId ? { selfId } : null,
      conv_last_msg: convLastMsg,
      poke_records: convPokeRecords,
      conv_pinned: [...convPinned],
      conv_muted: [...convMuted],
      conv_unread: convUnread,
      conv_notify_mode: convNotifyMode
    });
  } catch (e) {
    console.warn("\u540E\u7AEF\u7F13\u5B58\u4FDD\u5B58\u5931\u8D25:", e);
  }
}
async function loadLocal() {
  try {
    const result = await apiGet("/api/cache");
    const data = result.data || {};
    if (data.nick_cache) nickCache = { ...nickCache, ...data.nick_cache };
    if (data.self_info && !selfId) selfId = data.self_info.selfId;
    if (data.conv_last_msg) {
      Object.entries(data.conv_last_msg).forEach(([k, v]) => {
        convLastMsg[k] = v;
      });
    }
    if (data.poke_records) convPokeRecords = data.poke_records;
    if (data.conv_pinned) convPinned = new Set(data.conv_pinned);
    if (data.conv_muted) convMuted = new Set(data.conv_muted);
    if (data.conv_unread) convUnread = data.conv_unread;
    // localStorage 是用户最近操作的权威源，直接用 localStorage 覆盖后端（不 merge）
    const localNotify = localStorage.getItem("cc_notify_mode");
    if (localNotify) {
      convNotifyMode = JSON.parse(localNotify);
    } else {
      convNotifyMode = data.conv_notify_mode || {};
    }
    if (data.conversations) {
      conversations = data.conversations;
      _mergeTempConvs();
    }
    _migrateNotifyMode(data);
    if (data.conv_notify_mode) return;
    const notifyAllRaw = localStorage.getItem("cc_notify_all");
    if (notifyAllRaw) convNotifyAll = new Set(JSON.parse(notifyAllRaw));
    _migrateNotifyMode({});
    return;
  } catch (e) {
    console.warn("\u540E\u7AEF\u7F13\u5B58\u52A0\u8F7D\u5931\u8D25\uFF0C\u56DE\u9000\u5230localStorage:", e);
  }
  try {
    const convRaw = localStorage.getItem(STORAGE_KEY_CONV);
    if (convRaw) {
      const saved = JSON.parse(convRaw);
      conversations = saved;
      _mergeTempConvs();
      saved.forEach((c) => {
        if (c._lastMsg) convLastMsg[pk(c.type, c.id)] = c._lastMsg;
      });
    }
    const nickRaw = localStorage.getItem(STORAGE_KEY_NICK);
    if (nickRaw) nickCache = { ...nickCache, ...JSON.parse(nickRaw) };
    const selfRaw = localStorage.getItem(STORAGE_KEY_SELF);
    if (selfRaw && !selfId) selfId = JSON.parse(selfRaw).selfId;
    const pokeRaw = localStorage.getItem("cc_poke_records");
    if (pokeRaw) convPokeRecords = JSON.parse(pokeRaw);
    const notifyModeRaw = localStorage.getItem("cc_notify_mode");
    if (notifyModeRaw) convNotifyMode = JSON.parse(notifyModeRaw);
    _migrateNotifyMode({});
  } catch (e) {
  }
}
