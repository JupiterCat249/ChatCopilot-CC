const TEMP_CONV_STORAGE_KEY = "cc_temp_convs";
function loadTempConvs() {
  try {
    const raw = localStorage.getItem(TEMP_CONV_STORAGE_KEY);
    if (raw) {
      const tempConvs = JSON.parse(raw);
      tempConvs.forEach((tc) => {
        const key = pk(tc.type, tc.id);
        if (!conversations.find((c) => pk(c.type, c.id) === key)) {
          conversations.push(tc);
        }
      });
    }
  } catch (e) {
  }
}
function saveTempConvs() {
  try {
    const tempConvs = conversations.filter((c) => c.isTemp);
    localStorage.setItem(TEMP_CONV_STORAGE_KEY, JSON.stringify(tempConvs));
  } catch (e) {
  }
}
function _mergeTempConvs() {
  try {
    const raw = localStorage.getItem(TEMP_CONV_STORAGE_KEY);
    if (!raw) return;
    const tempConvs = JSON.parse(raw);
    tempConvs.forEach((tc) => {
      if (!conversations.find((c) => pk(c.type, c.id) === pk(tc.type, tc.id))) {
        conversations.push(tc);
      }
    });
  } catch (e) {
  }
}
function getTempConvDisplayName(conv) {
  if (!conv.isTemp) return conv.remark || conv.name;
  return (conv.remark || conv.name || String(conv.id)) + t("temp_conv_label");
}
function findTempConvs(userId) {
  return conversations.filter((c) => c.type === "private" && c.id === userId && c.isTemp);
}
async function findCommonGroups(userId) {
  const userGroups = /* @__PURE__ */ new Set();
  const groupConvs = conversations.filter((c) => c.type === "group");
  const uncached = groupConvs.filter((c) => !groupMembers[c.id]);
  await Promise.all(uncached.map((c) => loadGroupMembers(c.id).catch(() => {
  })));
  for (const gid in groupMembers) {
    const members = groupMembers[gid];
    if (members && members.some((m) => String(m.user_id) === String(userId))) {
      userGroups.add(Number(gid));
    }
  }
  const commonGroups = conversations.filter(
    (c) => c.type === "group" && userGroups.has(Number(c.id))
  );
  return commonGroups;
}
function createTempConv(userId, groupId, nickname) {
  const key = pk("private", userId);
  let existing = conversations.find((c) => pk(c.type, c.id) === key);
  if (existing) {
    if (!existing.group_id) {
      existing.group_id = groupId;
    }
    return existing;
  }
  const tempConv = {
    type: "private",
    id: Number(userId),
    group_id: groupId,
    isTemp: true,
    name: nickname || String(userId),
    avatar: avatarProxyUrl("private", userId, 100)
  };
  conversations.push(tempConv);
  saveTempConvs();
  sortAndRenderConvList();
  return tempConv;
}
