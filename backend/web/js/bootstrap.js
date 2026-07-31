document.getElementById("btn-notify-all").addEventListener("click", toggleNotifyMode);
document.querySelector('[data-action="conv-memory"]')?.addEventListener("click", showConvMemory);
applyTheme(getThemeColor());
initAIStatusBanner();
loadAIConfig();
_loadDebugEntries();
init();
updateI18nStaticTexts();
