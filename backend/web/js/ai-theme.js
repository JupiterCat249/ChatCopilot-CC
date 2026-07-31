// ai-theme.js — split from ai.js
// ===== 主题色 =====
function hexToRgb(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return { r, g, b };
}
function rgbToHex(r, g, b) {
  return "#" + [r, g, b].map(x => x.toString(16).padStart(2, "0")).join("");
}
function adjustColor(hex, factor) {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return rgbToHex(clamp(r), clamp(g), clamp(b));
}
function getThemeColor() {
  return localStorage.getItem("cc-theme-color") || "#FF9500";
}
function applyTheme(hex) {
  const root = document.documentElement;
  const { r, g, b } = hexToRgb(hex);
  // 与白色混合，保持任意主题色都有正确的"浅色版"
  const blend = (ratio) => rgbToHex(
    Math.round(r * ratio + 255 * (1 - ratio)),
    Math.round(g * ratio + 255 * (1 - ratio)),
    Math.round(b * ratio + 255 * (1 - ratio))
  );
  root.style.setProperty("--accent", hex);
  root.style.setProperty("--accent-r", r);
  root.style.setProperty("--accent-g", g);
  root.style.setProperty("--accent-b", b);
  root.style.setProperty("--accent-hover", adjustColor(hex, 0.9));
  root.style.setProperty("--accent-light", blend(0.18));   // 18% 主题色 + 82% 白 → 浅色气泡背景
  root.style.setProperty("--accent-bg", blend(0.07));       // 7% 主题色 → 极淡背景
  root.style.setProperty("--accent-border", blend(0.30));   // 30% 主题色 → 边框/分割线
  root.style.setProperty("--primary", hex);
  root.style.setProperty("--bubble-self", `rgba(${r},${g},${b},0.12)`);
  root.style.setProperty("--nav-active", `rgba(${r},${g},${b},0.2)`);
}
function onThemeColorChange() {
  const tc = document.getElementById("set-theme-color");
  const th = document.getElementById("theme-color-hex");
  if (!tc) return;
  const hex = tc.value;
  if (th) th.value = hex;
  localStorage.setItem("cc-theme-color", hex);
  applyTheme(hex);
}
function onThemeHexInput() {
  const tc = document.getElementById("set-theme-color");
  const th = document.getElementById("theme-color-hex");
  if (!th) return;
  let val = th.value.trim();
  if (!val.startsWith("#")) val = "#" + val;
  if (!/^#[0-9a-fA-F]{6}$/.test(val)) return; // 不是有效6位hex，不应用
  val = val.toUpperCase();
  th.value = val;
  if (tc) tc.value = val;
  localStorage.setItem("cc-theme-color", val);
  applyTheme(val);
}