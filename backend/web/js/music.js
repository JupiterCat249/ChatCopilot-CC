// ===== 音乐播放器（独立模块） =====

var _musicAudio = null;
var _playlistMeta = {}; // id -> {name, song_count}
var _musicState = {
  playlist: [],
  currentIndex: -1,
  volume: 50,
  mode: "sequential", // sequential | single | shuffle
  currentPlaylistId: null
};

function _loadMusicState() {
  try {
    var s = localStorage.getItem("cc_music_state");
    if (s) { var p = JSON.parse(s); Object.assign(_musicState, p); }
  } catch(e) {}
}

function _saveMusicState() {
  localStorage.setItem("cc_music_state", JSON.stringify({
    volume: _musicState.volume,
    mode: _musicState.mode,
    currentPlaylistId: _musicState.currentPlaylistId
  }));
}

_loadMusicState();

// 页面加载时预加载歌单元数据，以便未播放时显示当前歌单
(async function _preloadPlaylistMeta() {
  try {
    var resp = await fetch("/api/music/playlists");
    var data = await resp.json();
    var pls = data.data || [];
    _playlistMeta = {};
    for (var i = 0; i < pls.length; i++) {
      _playlistMeta[pls[i].id] = { name: pls[i].name, song_count: pls[i].song_count };
    }
    _updateMusicUI();
  } catch(e) { console.error("[Music] _preloadPlaylistMeta failed:", e); }
})();

function toggleCcMusic(e) {
  if (e) e.stopPropagation();
  var panel = document.getElementById("cc-music-panel");
  var btn = document.getElementById("cc-music-btn");
  if (!panel) return;
  var open = !panel.classList.contains("open");
  if (open) {
    // 先渲染占位，避免 border-top 在内容加载前闪现
    var songList = document.getElementById("cc-music-playlist");
    if (songList) songList.innerHTML = '<div class="cc-music-playlist-empty">加载中…</div>';
    panel.classList.add("open");
    if (btn) btn.classList.add("active");
    var slider = document.getElementById("cc-music-vol-slider");
    if (slider) slider.value = _musicState.volume;
    loadMusicList();
    _updateMusicUI();
  } else {
    panel.classList.remove("open");
    if (btn) btn.classList.remove("active");
  }
}

async function loadMusicList() {
  try {
    var pid = _musicState.currentPlaylistId;
    var url = pid ? "/api/music/playlists/" + encodeURIComponent(pid) + "/songs" : "/api/music/list";
    var resp = await fetch(url);
    if (!resp.ok && pid) {
      // 歌单可能已被删除，回退到全部歌曲
      _musicState.currentPlaylistId = null;
      _musicState.currentIndex = -1;
      _saveMusicState();
      resp = await fetch("/api/music/list");
    }
    var data = await resp.json();
    _musicState.playlist = data.data || [];
    _renderMusicPlaylist();
    var pl = _musicState.playlist;
    if (_musicState.currentIndex >= 0 && _musicState.currentIndex < pl.length) {
      _highlightPlayingItem();
    } else if (pl.length > 0) {
      _musicState.currentIndex = -1;
    }
  } catch(e) {
    console.error("[Music] loadMusicList error:", e);
  }
}

function _renderMusicPlaylist() {
  var container = document.getElementById("cc-music-playlist");
  if (!container) return;
  var pl = _musicState.playlist;
  if (pl.length === 0) {
    container.innerHTML = '<div class="cc-music-playlist-empty">拖拽音频文件到此处添加</div>';
    return;
  }
  var html = "";
  for (var i = 0; i < pl.length; i++) {
    var song = pl[i];
    var isPlaying = i === _musicState.currentIndex;
    var dur = _getDurationDisplay(song.name);
    html += '<div class="cc-music-playlist-item' + (isPlaying ? ' playing' : '') + '" draggable="true" data-index="' + i + '"' +
      ' ondragstart="musicDragStart(event)" ondragover="musicDragOver(event)" ondragleave="musicDragLeave(event)" ondrop="musicDrop(event)" ondragend="musicDragEnd(event)" onclick="playMusicByIndex(' + i + ',event)">' +
      '<span class="pl-status">' + (isPlaying ? '<i class="icon-play"></i>' : '') + '</span>' +
      '<span class="pl-name" title="' + _esc(song.name) + '">' + _esc(song.name) + '</span>' +
      '<span class="pl-duration" id="pl-dur-' + i + '">' + dur + '</span>' +
      '<button class="pl-action" onclick="event.stopPropagation();deleteMusicTrack(' + i + ')" title="删除"><i class="icon-x"></i></button>' +
      '</div>';
  }
  container.innerHTML = html;
  _loadDurations();
}

function _esc(s) {
  return (s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

var _durationCache = {};
function _getDurationDisplay(name) {
  if (_durationCache[name]) return _durationCache[name];
  return "--:--";
}

function _loadDurations() {
  var pl = _musicState.playlist;
  for (var i = 0; i < pl.length; i++) {
    (function(idx, name) {
      if (_durationCache[name]) return;
      var audio = new Audio(encodeURI(pl[i].url || "/music/" + name));
      audio.addEventListener("loadedmetadata", function() {
        var m = Math.floor(audio.duration / 60);
        var s = Math.floor(audio.duration % 60);
        _durationCache[name] = m + ":" + (s < 10 ? "0" : "") + s;
        var el = document.getElementById("pl-dur-" + idx);
        if (el) el.textContent = _durationCache[name];
      }, { once: true });
    })(i, pl[i].name);
  }
}

function playMusicByIndex(index, e) {
  if (e) e.stopPropagation();
  var pl = _musicState.playlist;
  if (index < 0 || index >= pl.length) return;
  _musicState.currentIndex = index;
  _playCurrent();
  _renderMusicPlaylist();
}

function _playCurrent() {
  var pl = _musicState.playlist;
  var idx = _musicState.currentIndex;
  if (idx < 0 || idx >= pl.length) return;
  var song = pl[idx];
  if (_musicAudio) {
    _musicAudio.pause();
    _musicAudio = null;
  }
  _musicAudio = new Audio(encodeURI(song.url || "/music/" + song.name));
  _musicAudio.volume = _musicState.volume / 100;
  _musicAudio.addEventListener("ended", _onMusicEnded);
  _musicAudio.addEventListener("error", _onMusicError);
  _musicAudio.play().catch(function(e) { if (e.name !== "AbortError") console.error("[Music] play error:", e); });
  _updateMusicUI();
}

function _onMusicEnded() {
  var pl = _musicState.playlist;
  var idx = _musicState.currentIndex;
  if (_musicState.mode === "single") {
    _musicAudio.currentTime = 0;
    _musicAudio.play().catch(function(){});
    return;
  }
  var next = _findNextIndex(idx);
  if (next >= 0) {
    _musicState.currentIndex = next;
    _playCurrent();
    _renderMusicPlaylist();
  } else {
    _musicState.currentIndex = -1;
    _updateMusicUI();
    _renderMusicPlaylist();
  }
}

function _onMusicError() {
  console.error("[Music] playback error");
  _musicState.currentIndex = -1;
  _updateMusicUI();
  _renderMusicPlaylist();
}

function _findNextIndex(from) {
  var pl = _musicState.playlist;
  if (pl.length === 0) return -1;
  if (_musicState.mode === "shuffle") {
    var candidates = [];
    for (var i = 0; i < pl.length; i++) {
      if (i !== from) candidates.push(i);
    }
    if (candidates.length === 0) return -1;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }
  // sequential: 从 from+1 往后找，到底后回到开头继续
  for (var i = from + 1; i < pl.length; i++) {
    return i;
  }
  for (var i = 0; i <= from; i++) {
    return i;
  }
  return -1;
}

function toggleMusicPlay() {
  if (!_musicAudio) {
    var pl = _musicState.playlist;
    if (pl.length === 0) {
      // 歌单未加载，先加载再播放
      loadMusicList().then(function() {
        if (_musicState.playlist.length === 0) return;
        if (_musicState.currentIndex < 0) _musicState.currentIndex = 0;
        _playCurrent();
        _renderMusicPlaylist();
      });
      return;
    }
    if (_musicState.currentIndex < 0) _musicState.currentIndex = 0;
    _playCurrent();
    _renderMusicPlaylist();
    return;
  }
  if (_musicAudio.paused) {
    _musicAudio.play().catch(function(){});
  } else {
    _musicAudio.pause();
  }
  _updateMusicUI();
}

function musicNext() {
  var pl = _musicState.playlist;
  if (pl.length === 0) return;
  var next = _findNextIndex(_musicState.currentIndex);
  if (next >= 0) {
    _musicState.currentIndex = next;
    _playCurrent();
    _renderMusicPlaylist();
  }
}

function musicPrev() {
  var pl = _musicState.playlist;
  if (pl.length === 0) return;
  var idx = _musicState.currentIndex;
  if (idx <= 0) { idx = pl.length - 1; } else { idx--; }
  _musicState.currentIndex = idx;
  _playCurrent();
  _renderMusicPlaylist();
}

function cycleMusicMode() {
  var modes = ["sequential", "single", "shuffle"];
  var idx = modes.indexOf(_musicState.mode);
  _musicState.mode = modes[(idx + 1) % modes.length];
  _saveMusicState();
  _updateMusicModeIcon();
}

function _updateMusicModeIcon() {
  var btn = document.getElementById("cc-music-mode-btn");
  if (!btn) return;
  var titles = { sequential: "顺序播放", single: "单曲循环", shuffle: "随机播放" };
  var icons = {
    sequential: '<i class="icon-repeat"></i>',
    single: '<i class="icon-repeat-one"></i>',
    shuffle: '<i class="icon-shuffle"></i>'
  };
  btn.innerHTML = icons[_musicState.mode] || icons.sequential;
  btn.title = titles[_musicState.mode] || "顺序播放";
}

function setMusicVolume(v) {
  _musicState.volume = parseInt(v);
  if (_musicAudio) _musicAudio.volume = _musicState.volume / 100;
  _saveMusicState();
}

function _updateMusicUI() {
  var title = document.getElementById("cc-music-title");
  var playBtn = document.getElementById("cc-music-play-btn");
  var pl = _musicState.playlist;
  var idx = _musicState.currentIndex;
  if (idx >= 0 && idx < pl.length) {
    if (title) title.textContent = pl[idx].name;
    if (playBtn) { playBtn.innerHTML = _musicAudio && !_musicAudio.paused ? '<i class="icon-pause"></i>' : '<i class="icon-play"></i>'; playBtn.classList.toggle("playing", _musicAudio && !_musicAudio.paused); }
  } else {
    var pid = _musicState.currentPlaylistId;
    if (pid && _playlistMeta[pid]) {
      if (title) title.textContent = "未在播放 · " + _playlistMeta[pid].name + "（" + _playlistMeta[pid].song_count + "首）";
    } else {
      if (title) title.textContent = "未在播放";
    }
    if (playBtn) { playBtn.innerHTML = '<i class="icon-play"></i>'; playBtn.classList.remove("playing"); }
  }
  _updateMusicModeIcon();
  _highlightPlayingItem();
}

function _highlightPlayingItem() {
  var items = document.querySelectorAll(".cc-music-playlist-item");
  items.forEach(function(item) {
    var i = parseInt(item.dataset.index);
    if (i === _musicState.currentIndex) {
      item.classList.add("playing");
      item.querySelector(".pl-status").innerHTML = _musicAudio && !_musicAudio.paused ? '<i class="icon-play"></i>' : '<i class="icon-pause"></i>';
    } else {
      item.classList.remove("playing");
      item.querySelector(".pl-status").textContent = "";
    }
  });
}

async function deleteMusicTrack(index) {
  var pl = _musicState.playlist;
  if (index < 0 || index >= pl.length) return;
  var song = pl[index];
  if (!confirm("确定删除「" + song.name + "」？将从本地文件夹移除。")) return;
  try {
    var pid = _musicState.currentPlaylistId || "";
    var url = "/api/music/" + encodeURIComponent(song.name);
    if (pid) url += "?playlist=" + encodeURIComponent(pid);
    var resp = await fetch(url, { method: "DELETE" });
    if (!resp.ok) { alert("删除失败"); return; }
    if (index === _musicState.currentIndex) {
      if (_musicAudio) { _musicAudio.pause(); _musicAudio = null; }
      _musicState.currentIndex = -1;
    } else if (index < _musicState.currentIndex) {
      _musicState.currentIndex--;
    }
    _musicState.playlist.splice(index, 1);
    _renderMusicPlaylist();
    _updateMusicUI();
  } catch(e) {
    alert("删除失败: " + (e.message || "网络错误"));
  }
}

// 拖拽排序
var _dragSrcIndex = -1;
function musicDragStart(e) {
  _dragSrcIndex = parseInt(e.currentTarget.dataset.index);
  e.currentTarget.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", "");
}
function musicDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  var target = e.currentTarget;
  if (target.classList.contains("cc-music-playlist-item")) {
    target.classList.add("drag-over");
  }
}
function musicDragLeave(e) {
  e.currentTarget.classList.remove("drag-over");
}
function musicDrop(e) {
  e.preventDefault();
  e.currentTarget.classList.remove("drag-over");
  var dstIndex = parseInt(e.currentTarget.dataset.index);
  if (_dragSrcIndex < 0 || _dragSrcIndex === dstIndex || isNaN(dstIndex)) return;
  var pl = _musicState.playlist;
  var item = pl.splice(_dragSrcIndex, 1)[0];
  if (dstIndex > _dragSrcIndex) dstIndex--;
  pl.splice(dstIndex, 0, item);
  if (_musicState.currentIndex === _dragSrcIndex) {
    _musicState.currentIndex = dstIndex;
  } else if (_musicState.currentIndex > _dragSrcIndex && _musicState.currentIndex <= dstIndex) {
    _musicState.currentIndex--;
  } else if (_musicState.currentIndex < _dragSrcIndex && _musicState.currentIndex >= dstIndex) {
    _musicState.currentIndex++;
  }
  _renderMusicPlaylist();
  _updateMusicUI();
}
function musicDragEnd(e) {
  e.currentTarget.classList.remove("dragging");
  document.querySelectorAll(".cc-music-playlist-item.drag-over").forEach(function(el) { el.classList.remove("drag-over"); });
  _dragSrcIndex = -1;
}

// 音乐面板内任意位置拖入 → 加入当前歌单（无歌单则自动创建）
(function() {
  var songListTarget = null;
  document.addEventListener("dragover", function(e) {
    var panel = e.target.closest(".cc-music-panel");
    if (panel) { e.preventDefault(); songListTarget = panel; }
  });
  document.addEventListener("drop", async function(e) {
    if (!songListTarget) return;
    e.preventDefault();
    songListTarget = null;
    var files = e.dataTransfer.files;
    if (!files || files.length === 0) return;
    var pid = _musicState.currentPlaylistId || "";
    // 清除无效 pid：含 / 或歌单已不存在
    if (pid) {
      var invalid = pid.indexOf("/") !== -1;
      if (!invalid && !_playlistMeta[pid]) {
        // 可能歌单被外部删除，验证服务器端是否存在
        try {
          var checkResp = await fetch("/api/music/playlists/" + encodeURIComponent(pid) + "/songs");
          invalid = !checkResp.ok;
        } catch(e) { invalid = true; }
      }
      if (invalid) {
        console.warn("[Music] clearing stale playlist id:", pid);
        _musicState.currentPlaylistId = null;
        _saveMusicState();
        pid = "";
      }
    }
    // pid 为空时自动创建歌单（含 stale pid 被清空的情况）
    if (!pid) {
      var defaultName = "歌单 " + new Date().toLocaleDateString("zh-CN").replace(/\//g, "-");
      try {
        var crResp = await fetch("/api/music/playlists?name=" + encodeURIComponent(defaultName), { method: "POST" });
        if (crResp.ok) {
          var crData = await crResp.json();
          pid = crData.data?.id || "";
          _musicState.currentPlaylistId = pid;
          _playlistMeta[pid] = { name: defaultName, song_count: 0 };
          _saveMusicState();
        }
      } catch(e) { console.error("[Music] auto-create playlist failed:", e); }
    }
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var ext = f.name.split(".").pop().toLowerCase();
      if (!["mp3", "wav", "flac", "ogg", "aac", "m4a"].includes(ext)) continue;
      try {
        var form = new FormData();
        form.append("file", f);
        var url = "/api/music/upload";
        if (pid) url += "?playlist=" + encodeURIComponent(pid);
        await fetch(url, { method: "POST", body: form });
      } catch(err) {
        console.error("[Music] upload error:", err);
      }
    }
    if (pid) {
      await _reloadPlaylistSongs(pid);
      // 刷新歌单元数据，确保标题正确
      await loadPlaylists();
      _updateMusicUI();
      // 自动打开歌曲列表（auto-create 场景）
      var songList = document.getElementById("cc-music-playlist");
      if (songList && !songList.classList.contains("open")) songList.classList.add("open");
      var listBtn = document.getElementById("cc-music-list-btn");
      if (listBtn) listBtn.classList.add("playing");
      var playlists = document.getElementById("cc-music-playlists");
      if (playlists) playlists.classList.remove("open");
      var plmgrBtn = document.getElementById("cc-music-plmgr-btn");
      if (plmgrBtn) plmgrBtn.classList.remove("playing");
    } else {
      loadMusicList();
    }
  });
})();

async function _reloadPlaylistSongs(pid) {
  try {
    var resp = await fetch("/api/music/playlists/" + encodeURIComponent(pid) + "/songs");
    var data = await resp.json();
    _musicState.playlist = data.data || [];
    if (_playlistMeta[pid]) _playlistMeta[pid].song_count = _musicState.playlist.length;
    _renderMusicPlaylist();
    _updateMusicUI();
  } catch(e) {
    console.error("[Music] _reloadPlaylistSongs error:", e);
  }
}

// ===== 歌单管理 =====

function toggleMusicPlaylists() {
  var pl = document.getElementById("cc-music-playlists");
  var songList = document.getElementById("cc-music-playlist");
  var listBtn = document.getElementById("cc-music-list-btn");
  var plmgrBtn = document.getElementById("cc-music-plmgr-btn");
  if (!pl) return;
  var opening = !pl.classList.contains("open");
  if (opening) {
    if (songList) songList.classList.remove("open");
    if (listBtn) listBtn.classList.remove("playing");
    // 先渲染占位内容，避免面板展开后空白闪烁
    pl.innerHTML = '<div class="cc-music-playlist-empty">加载中…</div>';
    pl.classList.add("open");
    if (plmgrBtn) plmgrBtn.classList.add("playing");
    loadPlaylists();
  } else {
    pl.classList.remove("open");
    if (plmgrBtn) plmgrBtn.classList.remove("playing");
  }
}

function toggleMusicPlaylist() {
  var pl = document.getElementById("cc-music-playlist");
  var playlists = document.getElementById("cc-music-playlists");
  var btn = document.getElementById("cc-music-list-btn");
  var plmgrBtn = document.getElementById("cc-music-plmgr-btn");
  if (!pl) return;
  var opening = !pl.classList.contains("open");
  if (opening && playlists) { playlists.classList.remove("open"); if (plmgrBtn) plmgrBtn.classList.remove("playing"); }
  pl.classList.toggle("open");
  if (btn) btn.classList.toggle("playing", pl.classList.contains("open"));
}

async function loadPlaylists() {
  try {
    var resp = await fetch("/api/music/playlists");
    var data = await resp.json();
    _renderPlaylists(data.data || []);
  } catch(e) {
    console.error("[Music] loadPlaylists error:", e);
  }
}

function _renderPlaylists(playlists) {
  var container = document.getElementById("cc-music-playlists");
  if (!container) return;
  _playlistMeta = {};
  var html = '<div class="cc-music-playlist-new" onclick="createPlaylist()">+ 新建歌单</div>';
  if (playlists.length === 0) {
    html += '<div class="cc-music-playlist-empty">暂无歌单</div>';
  } else {
    for (var i = 0; i < playlists.length; i++) {
      var p = playlists[i];
      _playlistMeta[p.id] = { name: p.name, song_count: p.song_count };
      html += '<div class="cc-music-playlist-card" onclick="switchToPlaylist(\'' + _esc(p.id) + '\')">' +
        '<span class="pl-name">' + _esc(p.name) + '</span>' +
        '<span class="pl-count">' + p.song_count + ' 首</span>' +
        '<button class="pl-action" onclick="event.stopPropagation();renamePlaylist(\'' + _esc(p.id) + '\',\'' + _esc(p.name) + '\')" title="重命名"><i class="icon-edit"></i></button>' +
        '<button class="pl-action" onclick="event.stopPropagation();deletePlaylist(\'' + _esc(p.id) + '\',\'' + _esc(p.name) + '\')" title="删除"><i class="icon-x"></i></button>' +
        '</div>';
    }
  }
  container.innerHTML = html;
}

// 歌单名验证：禁止含 /（会破坏后端 URL 路由）
function _validatePlaylistName(name) {
  if (name.indexOf("/") !== -1) { alert("歌单名称不能包含 /"); return false; }
  return true;
}

async function createPlaylist() {
  var name = prompt("请输入歌单名称：");
  if (!name || !name.trim()) return;
  name = name.trim();
  if (!_validatePlaylistName(name)) return;
  try {
    var resp = await fetch("/api/music/playlists?name=" + encodeURIComponent(name), { method: "POST" });
    if (!resp.ok) { alert("创建失败"); return; }
    loadPlaylists();
  } catch(e) {
    alert("创建失败: " + (e.message || "网络错误"));
  }
}

async function renamePlaylist(id, oldName) {
  var name = prompt("重命名歌单：", oldName);
  if (!name || !name.trim() || name.trim() === oldName) return;
  name = name.trim();
  if (!_validatePlaylistName(name)) return;
  try {
    var resp = await fetch("/api/music/playlists/" + encodeURIComponent(id) + "?name=" + encodeURIComponent(name), { method: "PUT" });
    if (!resp.ok) { alert("重命名失败"); return; }
    var isCurrent = _musicState.currentPlaylistId === id;
    if (isCurrent) {
      // 停止当前播放，目录已改名旧 URL 失效
      if (_musicAudio) { _musicAudio.pause(); _musicAudio = null; }
      _musicState.currentPlaylistId = name;
      _musicState.currentIndex = -1;
      _playlistMeta[name] = _playlistMeta[id];
      delete _playlistMeta[id];
      _saveMusicState();
      // 重新加载歌曲列表（URL 里的目录名已变）
      await _reloadPlaylistSongs(name);
    }
    await loadPlaylists();
    _updateMusicUI();
  } catch(e) {
    alert("重命名失败: " + (e.message || "网络错误"));
  }
}

async function deletePlaylist(id, name) {
  if (!confirm("确定删除歌单「" + name + "」？\n将同时删除歌单内所有歌曲文件。")) return;
  try {
    var resp = await fetch("/api/music/playlists/" + encodeURIComponent(id), { method: "DELETE" });
    if (!resp.ok) { alert("删除失败"); return; }
    if (_musicState.currentPlaylistId === id) {
      _musicState.currentPlaylistId = null;
      _musicState.currentIndex = -1;
      if (_musicAudio) { _musicAudio.pause(); _musicAudio = null; }
    }
    _musicState.playlist = [];
    _renderMusicPlaylist();
    loadPlaylists();
    _updateMusicUI();
  } catch(e) {
    alert("删除失败: " + (e.message || "网络错误"));
  }
}

async function switchToPlaylist(id) {
  try {
    // 先关闭歌曲列表面板并清空，避免切换时旧内容残留
    var songList = document.getElementById("cc-music-playlist");
    if (songList) { songList.classList.remove("open"); songList.innerHTML = ""; }

    var resp = await fetch("/api/music/playlists/" + encodeURIComponent(id) + "/songs");
    var data = await resp.json();
    var songs = data.data || [];
    // 停止当前播放
    if (_musicAudio) { _musicAudio.pause(); _musicAudio = null; }
    // 重置状态
    _musicState.playlist = songs;
    _musicState.currentIndex = -1;
    _musicState.currentPlaylistId = id;
    _saveMusicState();
    // 更新 UI
    _updateMusicUI();
    _renderMusicPlaylist();
    // 关闭歌单面板，打开歌曲列表，切换按钮状态
    var playlists = document.getElementById("cc-music-playlists");
    if (playlists) playlists.classList.remove("open");
    var plmgrBtn = document.getElementById("cc-music-plmgr-btn");
    if (plmgrBtn) plmgrBtn.classList.remove("playing");
    if (songList) songList.classList.add("open");
    var listBtn = document.getElementById("cc-music-list-btn");
    if (listBtn) listBtn.classList.add("playing");
  } catch(e) {
    console.error("[Music] switchToPlaylist error:", e);
  }
}