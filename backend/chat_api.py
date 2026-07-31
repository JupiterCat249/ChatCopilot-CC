"""
Chat Copilot - FastAPI 后端服务
提供REST API给前端，WebSocket推送实时消息
"""
import asyncio
import base64
import hashlib
import io
import json
import logging
import os
import re
import sys
from pathlib import Path
from typing import Optional

import aiohttp

from fastapi import FastAPI, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect, Response
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse, PlainTextResponse, Response
from pydantic import BaseModel, Field

from message_listener import MessageListener
from onebot_client import OneBotClient
from knowledge import create_card, get_card, update_card, delete_card, list_cards, search_cards, clean_expired_cards, get_knowledge_context, get_card_content, get_pending_actions, get_pending_count, confirm_action, reject_action

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(name)s] %(levelname)s: %(message)s")
logger = logging.getLogger("chat_copilot")

# ========== 缓存目录 ==========
CACHE_DIR = Path(__file__).parent / "cache"
CACHE_DIR.mkdir(exist_ok=True)
CACHE_FILE = CACHE_DIR / "app_cache.json"
FACE_CACHE_DIR = CACHE_DIR / "faces"
FACE_CACHE_DIR.mkdir(exist_ok=True)
faces_ready = False  # 表情预缓存是否完成
face_url_map = {}  # hash → URL 映射
face_url_order = []  # 按QQ收藏顺序排列的hash列表
FILE_CACHE_DIR = CACHE_DIR / "files"
FILE_CACHE_DIR.mkdir(exist_ok=True)
IMAGE_CACHE_DIR = CACHE_DIR / "images"
IMAGE_CACHE_DIR.mkdir(exist_ok=True)
IMAGE_CACHE_META_FILE = IMAGE_CACHE_DIR / "_meta.json"
AVATAR_CACHE_DIR = CACHE_DIR / "avatars"
AVATAR_CACHE_DIR.mkdir(exist_ok=True)

# 假ID→真名映射文件（NapCat对非好友篡改user_id和nickname）
FORWARD_NICK_MAP_FILE = CACHE_DIR / "forward_nick_map.json"

def _load_forward_nick_map() -> dict:
    """加载转发真名映射，自动清理7天前的旧记录"""
    if FORWARD_NICK_MAP_FILE.exists():
        try:
            data = json.loads(FORWARD_NICK_MAP_FILE.read_text(encoding="utf-8"))
            # 清理7天前的旧记录
            if "records" in data:
                cutoff = int(time.time()) - 7 * 86400
                before = len(data["records"])
                data["records"] = [r for r in data["records"] if r.get("ts", 0) > cutoff]
                if len(data["records"]) < before:
                    FORWARD_NICK_MAP_FILE.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
                    logger.info(f"[forward-nick-map] cleaned {before - len(data['records'])} expired records")
            return data
        except Exception:
            pass
    return {}

def _extract_stable_key(raw: str) -> str:
    """从raw_message提取稳定匹配key：
    图片消息 → file字段值（小写）
    文本消息 → 文本内容前50字符
    其他类型 → type标识+可用字段
    """
    # 图片消息：提取file值（统一小写）
    file_match = re.search(r'file=([A-Za-z0-9_+/=-]+)', raw)
    if '[CQ:image' in raw and file_match:
        return f'img:{file_match.group(1).lower()}'
    # 文本消息：直接返回前50字符
    if not raw.startswith('[CQ:'):
        return f'txt:{raw[:50]}'
    # 其他类型：提取type
    type_match = re.match(r'\[CQ:(\w+)', raw)
    if type_match:
        return f'cq:{type_match.group(1)}'
    return raw[:50]

def _save_forward_nick_record(nodes: list, raw_messages: list):
    """发送时保存节点真名记录，用稳定key匹配，读取时还原"""
    m = _load_forward_nick_map()
    records = m.get("records", [])
    
    record = {
        "ts": int(time.time()),
        "nodes": [
            {
                "nick": nodes[i]["data"]["nickname"],
                "uid": nodes[i]["data"]["user_id"],
                "key": _extract_stable_key(raw_messages[i]),
            }
            for i in range(len(nodes)) if i < len(raw_messages)
        ]
    }
    records.append(record)
    # 保留最近200条记录，防止文件过大
    if len(records) > 200:
        records = records[-200:]
    m["records"] = records
    FORWARD_NICK_MAP_FILE.write_text(json.dumps(m, ensure_ascii=False), encoding="utf-8")
    logger.info(f"[forward-nick-map] saved nodes={len(nodes)} keys={[n['key'] for n in record['nodes']]}")

def _lookup_forward_nick(raw_msg_text: str) -> str:
    """读取转发时，用稳定key匹配查找真名"""
    m = _load_forward_nick_map()
    records = m.get("records", [])
    key = _extract_stable_key(raw_msg_text)
    # 倒序查找（最新记录优先）
    for record in reversed(records):
        for node in record.get("nodes", []):
            node_key = node.get("key", "")
            if node_key == key:
                nick = node.get("nick", "")
                if nick and nick != "QQ用户":
                    return nick
            # 图片消息file长度不一致时，用前缀匹配（较短的一方是较长的前缀）
            if key.startswith("img:") and node_key.startswith("img:"):
                short, long = sorted([key[4:], node_key[4:]], key=len)
                if long.startswith(short):
                    nick = node.get("nick", "")
                    if nick and nick != "QQ用户":
                        return nick
    return ""

# 启动时清理7天前的文件缓存
import time
_seven_days = 7 * 24 * 3600
_now = time.time()
for _f in FILE_CACHE_DIR.iterdir():
    if _f.is_file() and (_now - _f.stat().st_mtime) > _seven_days:
        _f.unlink()
        logger.info(f"[file-cache] 清理过期缓存: {_f.name}")

# 启动时加载URL映射
_map_file = FACE_CACHE_DIR / "_url_map.json"
if _map_file.exists():
    try:
        _map_data = json.loads(_map_file.read_text(encoding="utf-8"))
        if isinstance(_map_data, dict):
            # 旧格式：{hash: url}
            face_url_map = _map_data
            face_url_order = list(_map_data.keys())
        elif isinstance(_map_data, list):
            # 新格式：[{hash, url}, ...]
            face_url_map = {item["hash"]: item["url"] for item in _map_data}
            face_url_order = [item["hash"] for item in _map_data]
    except Exception:
        face_url_map = {}
        face_url_order = []

async def cache_face_image(url: str) -> str:
    """下载表情图片到本地缓存，返回本地文件路径。已缓存则直接返回。"""
    url_hash = hashlib.md5(url.encode()).hexdigest()
    # 尝试常见扩展名
    for ext in (".png", ".jpg", ".gif", ".webp"):
        cache_file = FACE_CACHE_DIR / f"{url_hash}{ext}"
        if cache_file.exists():
            logger.info(f"[face-cache] 命中缓存: {url_hash}{ext}")
            return str(cache_file.resolve())
    logger.info(f"[face-cache] 下载中: {url[:80]}...")
    import time
    t0 = time.time()
    async with aiohttp.ClientSession() as session:
        async with session.get(url, timeout=aiohttp.ClientTimeout(total=30)) as resp:
            if resp.status != 200:
                raise Exception(f"下载失败: HTTP {resp.status}")
            content_type = resp.headers.get("Content-Type", "image/png")
            body = await resp.read()
    # 根据Content-Type确定扩展名
    ext_map = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}
    ext = ext_map.get(content_type, ".png")
    cache_file = FACE_CACHE_DIR / f"{url_hash}{ext}"
    cache_file.write_bytes(body)
    elapsed = time.time() - t0
    logger.info(f"[face-cache] 下载完成: {len(body)} bytes, {elapsed:.2f}s, path={cache_file.name}")
    return str(cache_file.resolve())

# ========== 配置 ==========
WS_URL = os.getenv("NAPCAT_WS_URL", "ws://127.0.0.1:3001")
HTTP_URL = os.getenv("NAPCAT_HTTP_URL", "http://127.0.0.1:3000")
API_TOKEN = os.getenv("NAPCAT_TOKEN", "")
HOST = os.getenv("COPILOT_HOST", "127.0.0.1")
PORT = int(os.getenv("COPILOT_PORT", "8765"))

# ========== 初始化 ==========
app = FastAPI(title="Chat Copilot", version="0.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

ob_client = OneBotClient(HTTP_URL)
msg_listener = MessageListener(WS_URL, API_TOKEN)

# 前端WebSocket连接管理
class ConnectionManager:
    def __init__(self):
        self.connections: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.connections.append(ws)
        logger.info(f"前端已连接，当前连接数: {len(self.connections)}")

    def disconnect(self, ws: WebSocket):
        if ws in self.connections:
            self.connections.remove(ws)
        logger.info(f"前端已断开，当前连接数: {len(self.connections)}")

    async def broadcast(self, data: dict):
        dead = []
        for ws in self.connections:
            try:
                await ws.send_json(data)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)

manager = ConnectionManager()

# ========== 启动/关闭 ==========

@app.on_event("startup")
async def startup():
    await ob_client.start()
    msg_listener.on_message = on_new_event
    await msg_listener.start()
    clean_expired_cards()
    logger.info("Chat Copilot 后端已启动")
    # 启动后异步预缓存收藏表情
    asyncio.create_task(prefetch_faces())
    # 启动时验证已保存的 Key，无效则清空
    asyncio.create_task(_check_saved_key())

async def _check_saved_key():
    """启动时验证已保存的 API Key，无效则清空"""
    try:
        await asyncio.sleep(2)
        cfg = load_config()
        from ai_service import get_model_config, _call_llm
        try:
            model_cfg = get_model_config("default:deepseek-v4-flash", cfg)
        except ValueError:
            return
        if not model_cfg.get("api_key"):
            return
        async for _ in _call_llm(
            [{"role": "user", "content": "hi"}],
            stream=False,
            config=model_cfg,
        ):
            pass
        logger.info("[startup] API Key 验证通过")
    except Exception as e:
        logger.warning(f"[startup] API Key 无效，已清空: {e}")
        cfg = load_config()
        for p in cfg.get("providers", []):
            if p.get("id") == "default":
                p["api_key"] = ""
                break
        save_config(cfg)

async def prefetch_faces():
    """预下载所有收藏表情到本地缓存"""
    global faces_ready
    faces_ready = False
    try:
        # 等NapCat连接就绪
        for _ in range(10):
            if msg_listener.self_id:
                break
            await asyncio.sleep(1)
        if not msg_listener.self_id:
            logger.warning("[prefetch] NapCat未连接，跳过表情预缓存")
            return
        faces = await ob_client.fetch_custom_face(200)
        if not faces:
            logger.info("[prefetch] 无收藏表情")
            faces_ready = True
            return
        logger.info(f"[prefetch] 开始预缓存 {len(faces)} 个收藏表情...")
        import time
        t0 = time.time()
        cached = 0
        skipped = 0
        for url in faces:
            url_hash = hashlib.md5(url.encode()).hexdigest()
            # 检查是否已缓存（任意扩展名）
            already_cached = any((FACE_CACHE_DIR / f"{url_hash}{ext}").exists() for ext in (".png", ".jpg", ".gif", ".webp"))
            if already_cached:
                skipped += 1
                continue
            try:
                async with aiohttp.ClientSession() as session:
                    async with session.get(url, timeout=aiohttp.ClientTimeout(total=15)) as resp:
                        if resp.status != 200:
                            continue
                        content_type = resp.headers.get("Content-Type", "image/png")
                        body = await resp.read()
                ext_map = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}
                ext = ext_map.get(content_type, ".png")
                cache_file = FACE_CACHE_DIR / f"{url_hash}{ext}"
                cache_file.write_bytes(body)
                cached += 1
            except Exception as e:
                logger.warning(f"[prefetch] 下载失败: {url[:60]}... {e}")
        elapsed = time.time() - t0
        logger.info(f"[prefetch] 完成: 新缓存{cached}个, 已有{skipped}个, 耗时{elapsed:.1f}s")
        faces_ready = True
    except Exception as e:
        logger.error(f"[prefetch] 预缓存异常: {e}")
        faces_ready = True  # 即使出错也允许使用

@app.on_event("shutdown")
async def shutdown():
    await msg_listener.stop()
    await ob_client.close()
    logger.info("Chat Copilot 后端已关闭")

# 记忆整理并发锁：防止 _check_and_consolidate / consolidate-memory 同时调 auto_update_memory
_consolidating_locks: set = set()

async def _check_and_consolidate(conv_key: str):
    """检查缓存消息是否达到整理阈值，达到则自动整理记忆"""
    if conv_key in _consolidating_locks:
        return
    try:
        from ai_service import get_message_cache, auto_update_memory, PRIV_TRIGGER, GROUP_TRIGGER, load_config
        cache = get_message_cache(conv_key)
        unconsolidated = sum(1 for m in cache if not m.get("consolidated"))
        cfg = load_config()
        is_group = conv_key.startswith("group_")
        threshold = cfg.get("group_trigger_threshold", GROUP_TRIGGER) if is_group else cfg.get("priv_trigger_threshold", PRIV_TRIGGER)
        if unconsolidated >= threshold:
            _consolidating_locks.add(conv_key)
            logger.info(f"[记忆] 自动整理触发 {conv_key}: {unconsolidated}条未整理 >= {threshold}阈值")
            await auto_update_memory(conv_key)
    except Exception as e:
        logger.warning(f"[记忆] 自动整理异常 {conv_key}: {e}")
    finally:
        _consolidating_locks.discard(conv_key)

async def on_new_event(event: dict):
    """NapCat事件 → 推送给所有前端 + 消息缓存"""
    await manager.broadcast(event)

    # 自动缓存私聊消息（用于触发记忆更新）
    post_type = event.get("post_type")
    if post_type == "notice" and event.get("notice_type") in ("friend_recall", "group_recall"):
        try:
            from ai_service import mark_message_recalled_in_cache
            msg_id = event.get("message_id")
            if event.get("notice_type") == "group_recall":
                conv_key = f"group_{event.get('group_id')}"
            else:
                conv_key = f"private_{event.get('user_id')}"
            if msg_id and conv_key and not conv_key.endswith("None"):
                ok = mark_message_recalled_in_cache(conv_key, msg_id)
                logger.info(f"[撤回缓存] conv={conv_key} msg={msg_id} marked={ok}")
        except Exception as e:
            logger.warning(f"[撤回缓存] 标记失败: {e}")
        return
    if post_type in ("message", "message_sent"):
        msg_type = event.get("message_type")
        sender = event.get("sender", {})
        # 只处理私聊
        if msg_type == "private":
            peer_id = event.get("peer_id", "")
            if not peer_id:
                return
            conv_key = f"private_{peer_id}"
            # 从 segments 构建可读文本（与 DOM data-preview 格式一致，保证去重）
            segments = event.get("segments", [])
            seg_texts = []
            reply_ids = []  # 收集需要查原文的 reply ID
            for seg in segments:
                stype = seg.get("type", "")
                if stype == "text":
                    t = seg.get("text", "")
                    if t:
                        seg_texts.append(t)
                elif stype == "image":
                    seg_texts.append("[图片]")
                elif stype == "face":
                    seg_texts.append("[表情]")
                elif stype == "at":
                    seg_texts.append("@" + (seg.get("text", "") or "全体成员"))
                elif stype == "record":
                    seg_texts.append("[语音]")
                elif stype == "file":
                    seg_texts.append("[文件]")
                elif stype == "forward":
                    seg_texts.append("[合并转发]")
                elif stype == "json":
                    seg_texts.append("[卡片]")
                elif stype == "reply":
                    rid = seg.get("id", "")
                    if rid:
                        reply_ids.append(rid)
                    # NapCat扁平格式下seg.text可能已有原文，直接用；没有才占位
                    rt = seg.get("text", "")
                    seg_texts.append(rt if rt else "[回复]")
                # mface/poke 等不产生文本，跳过

            # 先用占位符立即缓存，再后台异步解析回复原文并更新
            msg_text = " ".join(t for t in seg_texts if t)

            if msg_text:
                is_self = post_type == "message_sent"
                sender_uid = str(event.get("user_id", ""))
                sender_name = "me" if is_self else (sender.get("card", "") or sender.get("nickname", "") or sender_uid)
                msg_id = event.get("message_id")
                msg_time = event.get("time", 0)
                cache_message(conv_key, {
                    "sender_id": "me" if is_self else sender_uid,
                    "sender_name": sender_name,
                    "text": msg_text,
                    "time": msg_time,
                    "message_id": msg_id,
                    "type": "text",
                })

                # 后台异步解析回复原文，完成后更新缓存
                if reply_ids:
                    logger.info(f"[reply-resolve] 创建异步任务 conv={conv_key} msg_id={msg_id} reply_ids={reply_ids} original='{msg_text}'")
                    asyncio.create_task(_resolve_reply_texts(conv_key, reply_ids, msg_id, msg_text))

                asyncio.create_task(_check_and_consolidate(conv_key))

async def _resolve_reply_texts(conv_key: str, reply_ids: list, msg_id, original_text: str):
    """后台解析回复原文，完成后更新缓存中对应消息的 text"""
    logger.info(f"[reply-resolve] 任务开始 conv={conv_key} msg_id={msg_id} reply_ids={reply_ids} original='{original_text}'")
    try:
        resolved = {}
        for rid in reply_ids:
            try:
                logger.info(f"[reply-resolve] 查询原文 rid={rid}")
                rdata = await ob_client.get_msg(int(rid))
                if rdata:
                    rsender = rdata.get("sender", {})
                    rnick = rsender.get("card", "") or rsender.get("nickname", "") or str(rdata.get("user_id", ""))
                    rsegs = rdata.get("segments", []) or msg_listener._parse_segments(rdata.get("message", []))
                    rpreview = ""
                    for rs in rsegs:
                        rtype = rs.get("type", "")
                        if rtype == "text":
                            rpreview += rs.get("text", "")
                        elif rtype == "image":
                            rpreview += "[图片]"
                        elif rtype == "face":
                            rpreview += "[表情]"
                        elif rtype == "at":
                            rpreview += "@" + (rs.get("text", "") or "全体成员")
                        elif rtype == "reply":
                            rpreview += "[回复]"
                        elif rtype == "forward":
                            rpreview += "[合并转发]"
                        elif rtype == "json":
                            rpreview += "[卡片]"
                        elif rtype in ("record", "file", "video"):
                            rpreview += "[" + rtype + "]"
                        if len(rpreview) > 40:
                            rpreview = rpreview[:40] + "..."
                            break
                    resolved[rid] = f"回复「{rnick}: {rpreview}」"
                    logger.info(f"[reply-resolve] rid={rid} → {resolved[rid]}")
                else:
                    logger.warning(f"[reply-resolve] rid={rid} get_msg 返回空")
            except Exception as e:
                logger.warning(f"[reply-resolve] 查原文 {rid} 失败: {e}")

        logger.info(f"[reply-resolve] resolved dict = {resolved}")
        if resolved:
            new_text = original_text
            for rid, rt in resolved.items():
                new_text = new_text.replace("[回复]", rt, 1)
            logger.info(f"[reply-resolve] 替换后 new_text='{new_text}' (原始='{original_text}')")
            if new_text != original_text:
                # 原子读-改-写：更新缓存中对应消息的 text，同时去重
                def _updater(cache):
                    found = False
                    for m in cache:
                        if str(m.get("message_id")) == str(msg_id):
                            m["text"] = new_text
                            found = True
                            break
                    # 去重：按 message_id 合并
                    seen = {}
                    deduped = []
                    for m in cache:
                        mid = str(m.get("message_id", ""))
                        if mid:
                            if mid in seen:
                                continue
                            seen[mid] = True
                        deduped.append(m)
                    cache[:] = deduped
                    return found

                found = update_message_in_cache(conv_key, msg_id, _updater)
                logger.info(f"[reply-resolve] 缓存更新 msg_id={msg_id}: found={found}")
                logger.info(f"[reply-resolve] 完成 msg_id={msg_id}: {new_text}")
            else:
                logger.warning(f"[reply-resolve] 替换后文本未变化! original='{original_text}' new_text='{new_text}'")
        else:
            logger.warning(f"[reply-resolve] resolved 为空，未做任何替换")
    except Exception as e:
        logger.warning(f"[reply-resolve] 异常: {e}", exc_info=True)

async def _resolve_history_replies(messages: list):
    """批量解析历史消息中的回复原文，更新 segment.text"""
    # 收集所有需要解析的 reply ID
    need_resolve = []  # [(msg_index, seg_index, reply_id), ...]
    for i, msg in enumerate(messages):
        for j, seg in enumerate(msg.get("segments", [])):
            if seg.get("type") == "reply" and seg.get("id") and not seg.get("text"):
                need_resolve.append((i, j, seg["id"]))

    if not need_resolve:
        return

    logger.info(f"[history-reply] 需要解析 {len(need_resolve)} 条回复原文")
    # 批量查询（缓存避免重复查询同一条）
    resolved_cache = {}
    for mi, si, rid in need_resolve:
        try:
            if rid not in resolved_cache:
                rdata = await ob_client.get_msg(int(rid))
                if rdata:
                    rsender = rdata.get("sender", {})
                    rnick = rsender.get("card", "") or rsender.get("nickname", "") or str(rdata.get("user_id", ""))
                    rsegs = rdata.get("segments", []) or msg_listener._parse_segments(rdata.get("message", []))
                    rpreview = ""
                    for rs in rsegs:
                        rtype = rs.get("type", "")
                        if rtype == "text":
                            rpreview += rs.get("text", "")
                        elif rtype == "image":
                            rpreview += "[图片]"
                        elif rtype == "face":
                            rpreview += "[表情]"
                        elif rtype == "at":
                            rpreview += "@" + (rs.get("text", "") or "全体成员")
                        elif rtype == "reply":
                            rpreview += "[回复]"
                        elif rtype == "forward":
                            rpreview += "[合并转发]"
                        elif rtype == "json":
                            rpreview += "[卡片]"
                        elif rtype in ("record", "file", "video"):
                            rpreview += "[" + rtype + "]"
                        if len(rpreview) > 40:
                            rpreview = rpreview[:40] + "..."
                            break
                    resolved_cache[rid] = f"{rnick}: {rpreview}"
                else:
                    resolved_cache[rid] = "[回复]"
            messages[mi]["segments"][si]["text"] = resolved_cache[rid]
        except Exception as e:
            logger.warning(f"[history-reply] 解析 {rid} 失败: {e}")

    count = sum(1 for v in resolved_cache.values() if v != "[回复]")
    logger.info(f"[history-reply] 完成: 成功{count}/{len(need_resolve)}")

# ========== API路由 ==========

# --- 状态 ---

@app.get("/api/status")
async def get_status():
    """获取NapCat连接状态"""
    connected = msg_listener.connected
    self_id = msg_listener.self_id
    return {
        "napcat_connected": connected,
        "self_id": self_id,
        "faces_ready": faces_ready,
        "frontend_connected": len(manager.connections) > 0,
    }

# --- 用户在线状态 ---

@app.get("/api/user_status")
async def user_status(user_id: int):
    """获取用户在线状态"""
    data = await ob_client.get_user_status(user_id)
    return {"data": data}

# --- 会话列表 ---

@app.get("/api/conversations")
async def get_conversations():
    """获取会话列表（好友+群聊，合并排序）"""
    friends, groups = await asyncio.gather(
        ob_client.get_friend_list(),
        ob_client.get_group_list(),
    )

    conversations = []

    for f in friends:
        conversations.append({
            "type": "private",
            "id": f.get("user_id"),
            "name": f.get("nickname", ""),
            "remark": f.get("remark", ""),
            "avatar": f"/api/avatar-proxy?type=private&id={f.get('user_id')}&size=100",
        })

    for g in groups:
        conversations.append({
            "type": "group",
            "id": g.get("group_id"),
            "name": g.get("group_name", ""),
            "member_count": g.get("member_count", 0),
            "avatar": f"/api/avatar-proxy?type=group&id={g.get('group_id')}&size=100",
        })

    return {"data": conversations}

# --- 消息历史 ---

@app.get("/api/messages/private/{user_id}")
async def get_private_messages(
    user_id: int,
    count: int = Query(default=20, ge=1, le=200),
    message_seq: Optional[int] = Query(default=None),
):
    """获取私聊历史消息"""
    result = await ob_client.get_friend_msg_history(user_id, count, message_seq)
    messages = result.get("messages", []) if isinstance(result, dict) else []
    processed = _process_history_messages(messages, msg_listener.self_id)
    await _resolve_history_replies(processed)
    return {"data": processed}

@app.get("/api/messages/group/{group_id}")
async def get_group_messages(
    group_id: int,
    count: int = Query(default=20, ge=1, le=200),
    message_seq: Optional[int] = Query(default=None),
):
    """获取群聊历史消息"""
    result = await ob_client.get_group_msg_history(group_id, count, message_seq)
    messages = result.get("messages", []) if isinstance(result, dict) else []
    processed = _process_history_messages(messages, msg_listener.self_id)
    await _resolve_history_replies(processed)
    return {"data": processed}

def _process_history_messages(messages: list, self_id: int) -> list:
    """处理历史消息为统一格式"""
    processed = []
    for i, msg in enumerate(messages):
        user_id = msg.get("user_id", 0)
        sender = msg.get("sender", {})
        message_type = msg.get("message_type", "private")
        group_id = msg.get("group_id")
        
        # 尝试多种字段名获取message_seq（不同NapCat版本可能用不同名称）
        message_seq = msg.get("message_seq") or msg.get("seq") or None
        
        # 调试：首尾消息的完整字段信息
        if i == 0:
            logger.info(f"[翻页调试] 历史消息首条: message_id={msg.get('message_id')}, message_seq={message_seq}, "
                       f"seq={msg.get('seq')}, time={msg.get('time')}, 所有key={list(msg.keys())}")
        if i == len(messages) - 1 and i > 0:
            logger.info(f"[翻页调试] 历史消息末条: message_id={msg.get('message_id')}, message_seq={message_seq}, time={msg.get('time')}")

        peer_id = group_id if message_type == "group" else (
            msg.get("target_id", user_id) if user_id == self_id else user_id
        )

        # 检测被过滤的通知类消息（戳一戳等）
        raw_msg_text = msg.get("raw_message", "")
        message_segs = msg.get("message", [])
        seg_types = [s.get("type") for s in message_segs] if isinstance(message_segs, list) else []
        if "poke" in seg_types or "[CQ:poke" in raw_msg_text:
            logger.info(f"[戳一戳检测] 发现poke消息! msg_id={msg.get('message_id')}, "
                       f"user_id={user_id}, target_id={msg.get('target_id')}, "
                       f"raw_message={raw_msg_text[:100]}, seg_types={seg_types}")
        # 检查 notice 类型消息混入历史
        if msg.get("post_type") == "notice" or msg.get("notice_type"):
            logger.info(f"[通知混入] 发现notice类型消息混入历史! notice_type={msg.get('notice_type')}, "
                       f"sub_type={msg.get('sub_type')}, raw={str(msg)[:200]}")

        # 撤回检测：NapCat 历史消息 API 无撤回标记字段，"内容为空=撤回"的猜测
        # 会误伤文件传输等系统消息。撤回由 WebSocket 实时推送的 friend_recall /
        # group_recall notice 事件处理（network.js 动态添加 .msg-recalled-notice）。
        is_recalled = False

        # 过滤无内容的系统通知（文件传输状态等），只保留有 raw_message 或有消息段的
        if not raw_msg_text and (not message_segs or len(message_segs) == 0):
            continue

        processed.append({
            "message_id": msg.get("message_id"),
            "message_seq": message_seq,
            "real_seq": msg.get("real_seq"),  # NapCat真正的序列号
            "message_type": message_type,
            "is_self": user_id == self_id,
            "user_id": user_id,
            "self_id": self_id,
            "peer_id": peer_id,
            "group_id": group_id,
            "sender": {
                "user_id": user_id,
                "nickname": sender.get("nickname", ""),
                "card": sender.get("card", ""),
                "role": sender.get("role", ""),
            },
            "raw_message": msg.get("raw_message", ""),
            "segments": msg_listener._parse_segments(msg.get("message", [])) if not is_recalled else [],
            "time": msg.get("time"),
            "is_recalled": is_recalled,
        })
    logger.info(f"[翻页调试] 共处理 {len(processed)} 条消息, 首条seq={processed[0].get('message_seq') if processed else 'N/A'}, "
               f"末条seq={processed[-1].get('message_seq') if processed else 'N/A'}")
    return processed

# --- 发送消息 ---

class SendMessageRequest(BaseModel):
    type: str  # private / group
    id: int    # user_id 或 group_id
    message: list  # OneBot消息段数组
    group_id: Optional[int] = None  # 临时会话的来源群ID

@app.post("/api/send")
async def send_message(req: SendMessageRequest):
    """发送消息"""
    import time
    t0 = time.time()
    # 预处理：URL图片转本地文件路径；本地自定义表情转file:///路径
    for seg in req.message:
        if seg.get("type") == "image":
            f = seg.get("data", {}).get("file", "")
            if f.startswith("local:"):
                # 本地自定义表情
                filename = f[6:]
                local_path = FACE_CACHE_DIR / filename
                if local_path.exists() and str(local_path.resolve()).startswith(str(FACE_CACHE_DIR.resolve())):
                    seg["data"]["file"] = f"file:///{local_path.resolve()}"
                else:
                    logger.warning(f"[send] 本地表情文件不存在: {filename}")
            elif f.startswith("http"):
                try:
                    local_path = await cache_face_image(f)
                    seg["data"]["file"] = f"file:///{local_path}"
                except Exception as e:
                    logger.warning(f"[send] URL图片缓存失败: {e}, 保留原URL")
    
    # 预处理：base64大文件保存到本地再发（避免NapCat超时）
    for seg in req.message:
        if seg.get("type") == "file":
            f = seg.get("data", {}).get("file", "")
            if f.startswith("base64://") and len(f) > 5 * 1024 * 1024:  # >5MB的base64
                import base64 as b64mod
                import tempfile
                fname = seg["data"].get("name", "file")
                raw = b64mod.b64decode(f[9:])
                tmp = CACHE_DIR / "upload" / fname
                tmp.parent.mkdir(exist_ok=True)
                tmp.write_bytes(raw)
                seg["data"]["file"] = f"file:///{tmp.resolve()}"
                # 移除base64数据减小payload
                if "file" in seg["data"] and not seg["data"]["file"].startswith("base64://"):
                    pass  # 已替换为file路径
                logger.info(f"[send] 大文件已保存到本地: {tmp} ({len(raw)} bytes)")
    
    if req.type == "private":
        result = await ob_client.send_private_msg(req.id, req.message, group_id=req.group_id)
    elif req.type == "group":
        result = await ob_client.send_group_msg(req.id, req.message)
    else:
        raise HTTPException(400, f"不支持的消息类型: {req.type}")

    elapsed = time.time() - t0
    logger.info(f"[send] done in {elapsed:.2f}s, retcode={result.get('retcode')}, result={str(result)[:200]}")

    # 文件消息：NapCat 对大文件异步处理，API 返回时可能尚未完成，
    # retcode 非零不代表最终失败，不阻塞前端
    has_file = any(seg.get("type") == "file" for seg in req.message)

    if result.get("retcode") != 0:
        if has_file:
            logger.warning(f"[send] 文件消息 retcode 非零（NapCat 可能仍在处理）: {result}")
        else:
            logger.error(f"[send] NapCat返回错误: {result}")
            raise HTTPException(500, f"发送失败: {result.get('wording') or result.get('message', 'unknown')}")

    return {"data": {"message_id": result.get("data", {}).get("message_id")}}

# --- 发送戳一戳 ---

class PokeRequest(BaseModel):
    user_id: Optional[int] = None
    group_id: Optional[int] = None

@app.post("/api/poke")
async def send_poke(req: PokeRequest):
    """发送戳一戳"""
    result = await ob_client.send_poke(user_id=req.user_id, group_id=req.group_id)
    if result.get("retcode") != 0:
        logger.warning(f"戳一戳API返回: {result}")
        # 不抛异常，返回详细错误让前端能看到
        return {"data": "failed", "error": result.get("message", result.get("wording", "unknown")), "retcode": result.get("retcode")}
    return {"data": "ok"}

# --- 调试：查看NapCat原始返回 ---

@app.get("/api/debug/napcat-history")
async def debug_napcat_history(
    type: str = Query(default="private"),
    id: int = Query(default=0),
    count: int = Query(default=5),
    message_seq: Optional[str] = Query(default=None),
    reverse_order: Optional[bool] = Query(default=None),
    seq_as_int: bool = Query(default=False),
):
    """调试接口：查看NapCat历史消息API的原始返回，帮助排查翻页问题"""
    params_extra = {}
    if message_seq is not None:
        # seq_as_int=True时把message_seq转成整数传给NapCat
        params_extra["message_seq"] = int(message_seq) if seq_as_int else message_seq
    if reverse_order is not None:
        params_extra["reverseOrder"] = reverse_order
    logger.info(f"[调试] napcat-history params: type={type}, id={id}, count={count}, params_extra={params_extra}")
    if type == "private":
        result = await ob_client._call("get_friend_msg_history", user_id=id, count=count, **params_extra)
    else:
        result = await ob_client._call("get_group_msg_history", group_id=id, count=count, **params_extra)
    
    # 提取关键字段摘要
    messages = result.get("data", {}).get("messages", []) if isinstance(result.get("data"), dict) else []
    summary = []
    for msg in messages:
        raw = msg.get("raw_message", "") or ""
        # 检查是否有poke段
        message_segs = msg.get("message", [])
        seg_types = [s.get("type") for s in message_segs] if isinstance(message_segs, list) else []
        has_poke = "poke" in seg_types or "[CQ:poke" in raw
        summary.append({
            "message_id": msg.get("message_id"),
            "message_seq": msg.get("message_seq"),
            "seq": msg.get("seq"),
            "real_id": msg.get("real_id"),
            "real_seq": msg.get("real_seq"),
            "time": msg.get("time"),
            "raw_message": raw[:80],
            "seg_types": seg_types,
            "has_poke": has_poke,
        })
    # 统计
    poke_count = sum(1 for s in summary if s["has_poke"])
    return {
        "retcode": result.get("retcode"),
        "total_messages": len(messages),
        "poke_count": poke_count,
        "sample": summary,
    }

# --- 用户/群信息 ---

@app.get("/api/user/{user_id}")
async def get_user_info(user_id: int):
    """获取用户信息"""
    result = await ob_client.get_stranger_info(user_id)
    if not result:
        raise HTTPException(404, "用户未找到")
    return {"data": result}

@app.get("/api/group/{group_id}")
async def get_group_info(group_id: int):
    """获取群信息"""
    result = await ob_client.get_group_info(group_id)
    if not result:
        raise HTTPException(404, "群未找到")
    return {"data": result}

@app.get("/api/group/{group_id}/members")
async def get_group_members(group_id: int):
    """获取群成员列表"""
    result = await ob_client.get_group_member_list(group_id)
    return {"data": result}

@app.get("/api/group/{group_id}/notice")
async def get_group_notice(group_id: int):
    """获取群公告"""
    result = await ob_client.get_group_notice(group_id)
    return {"data": result}

# --- 撤回消息 ---

class RecallRequest(BaseModel):
    message_id: int

class MarkRecalledRequest(BaseModel):
    conv_key: str
    message_id: int

@app.post("/api/recall")
async def recall_message(req: RecallRequest):
    """撤回消息"""
    result = await ob_client.delete_msg(req.message_id)
    if result.get("retcode") != 0:
        raise HTTPException(500, f"撤回失败: {result.get('message', 'unknown')}")
    return {"data": "ok"}

@app.post("/api/cache/mark-recalled")
async def mark_recalled_cache(req: MarkRecalledRequest):
    """仅标记本地消息缓存为已撤回，避免撤回消息进入记忆上下文。"""
    from ai_service import mark_message_recalled_in_cache
    ok = mark_message_recalled_in_cache(req.conv_key, req.message_id)
    return {"data": {"marked": ok}}

# --- 转发 ---

class ForwardRequest(BaseModel):
    message_id: int
    target_type: str  # "private" or "group"
    target_id: int

@app.post("/api/forward")
async def forward_message(req: ForwardRequest):
    """转发单条消息"""
    if req.target_type == "private":
        result = await ob_client.forward_friend_single_msg(req.target_id, req.message_id)
    else:
        result = await ob_client.forward_group_single_msg(req.target_id, req.message_id)
    if result.get("retcode") != 0:
        raise HTTPException(500, f"转发失败: {result.get('message', 'unknown')}")
    return {"data": "ok"}

class ForwardMergeRequest(BaseModel):
    messages: list  # [{message_id, ...}]
    target_type: str
    target_id: int
    nick_map: dict = {}  # 前端传入的昵称缓存 {user_id_str: nickname}

@app.post("/api/forward-merge")
async def forward_merge_message(req: ForwardMergeRequest):
    """合并转发多条消息"""
    logger.info(f"[forward-merge] messages={len(req.messages)} nick_map_keys={len(req.nick_map)}")
    # 通过get_msg获取每条消息详情，构建自定义节点
    nodes = []
    raw_messages = []  # 保存每条消息的raw_message，用于后续映射匹配
    for msg_info in req.messages:
        msg_id = msg_info.get("message_id")
        if not msg_id:
            continue
        try:
            msg_data = await ob_client.get_msg(int(msg_id))
            if msg_data:
                sender = msg_data.get("sender", {})
                content = msg_data.get("message", [])
                # HTML解码raw_message（get_msg返回的summary等字段含HTML实体，get_forward_msg返回解码后的）
                import html as _html
                raw_messages.append(_html.unescape(str(msg_data.get("raw_message", "")))[:50])
                # NapCat合并转发不支持file段，转为文字描述
                filtered = []
                for seg in content:
                    if seg.get("type") == "file":
                        fname = seg.get("data", {}).get("file", "")
                        if not fname:
                            fname = seg.get("data", {}).get("name", "文件")
                        filtered.append({"type": "text", "data": {"text": f"[文件] {fname}"}})
                    else:
                        filtered.append(seg)
                # 昵称fallback：前端nick_map → card → nickname → 陌生人信息查询
                user_id = sender.get("user_id", 0)
                nickname = ""
                # 优先用前端传入的昵称缓存（解决非好友"QQ用户"问题）
                if user_id and req.nick_map:
                    nickname = req.nick_map.get(str(user_id), "") or req.nick_map.get(user_id, "")
                if not nickname:
                    nickname = sender.get("card") or sender.get("nickname", "")
                if (not nickname or nickname == "QQ用户") and user_id:
                    try:
                        stranger = await ob_client.get_stranger_info(user_id)
                        if stranger:
                            nickname = stranger.get("nickname", "") or nickname
                    except Exception:
                        pass
                if not nickname:
                    nickname = f"用户{user_id}"
                nodes.append({
                    "type": "node",
                    "data": {
                        "user_id": user_id,
                        "nickname": nickname,
                        "content": filtered,
                    }
                })
        except Exception as e:
            logger.warning(f"[forward-merge] get_msg {msg_id} failed: {e}")
    if not nodes:
        raise HTTPException(400, "无有效消息")
    if req.target_type == "private":
        result = await ob_client.send_private_forward_msg(req.target_id, nodes)
    else:
        result = await ob_client.send_group_forward_msg(req.target_id, nodes)
    if result.get("retcode") != 0:
        logger.error(f"[forward-merge] 失败: {result}")
        raise HTTPException(500, f"合并转发失败: {result.get('wording') or result.get('message', 'unknown')}")
    
    # 发送成功后，保存节点真名记录（读取时用raw_message前缀匹配还原）
    if len(nodes) > 0:
        _save_forward_nick_record(nodes, raw_messages)
    
    return {"data": "ok"}

# --- 获取合并转发内容 ---

class AddFaceRequest(BaseModel):
    url: str

@app.post("/api/add-face")
async def add_face(req: AddFaceRequest):
    """将图片添加到本地自定义表情收藏"""
    import httpx
    url = req.url
    if not url:
        raise HTTPException(400, "缺少图片URL")
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            img_data = resp.content
        # 从URL推断扩展名
        from urllib.parse import urlparse
        path = urlparse(url).path.lower()
        ext = ".png"
        for e in (".jpg", ".jpeg", ".gif", ".webp", ".png"):
            if path.endswith(e):
                ext = e
                break
        # 生成唯一文件名
        import time
        filename = f"_local_{int(time.time()*1000)}{ext}"
        save_path = FACE_CACHE_DIR / filename
        save_path.write_bytes(img_data)
        return {"data": "ok", "filename": filename}
    except Exception as e:
        raise HTTPException(500, f"保存表情失败: {e}")

@app.get("/api/forward")
async def get_forward_msg(id: str = ""):
    """获取合并转发消息内容"""
    if not id:
        return {"data": {"messages": [], "error": "缺少转发ID"}}
    result = await ob_client.get_forward_msg(id)
    if not result:
        return {"data": {"messages": [], "error": "内层转发消息无法获取（NapCat限制）"}}
    # 解析转发消息列表
    messages = []
    raw_msgs = result.get("messages", []) or result.get("message", []) or result.get("content", []) or []
    if isinstance(raw_msgs, list):
        for i, m in enumerate(raw_msgs):
            sender = m.get("sender", {})
            msg_segs = m.get("message", [])
            seg_types = [s.get("type") for s in msg_segs] if isinstance(msg_segs, list) else []
            raw_msg_text = str(m.get("raw_message", ""))[:50]

            # 空消息+空段 = 嵌套合集或不可解析消息
            parsed_segs = msg_listener._parse_segments(msg_segs)
            if not parsed_segs and not raw_msg_text.strip():
                parsed_segs = [{"type": "text", "text": "[合集消息]"}]
                raw_msg_text = "[合集消息]"

            # 昵称fallback：内容前缀匹配映射 → NapCat原始 → 未知用户
            sender_nick = sender.get("nickname", "")
            sender_id = sender.get("user_id", 0)
            # NapCat的get_forward_msg对非好友返回"QQ用户"和假ID
            # 用消息内容前缀匹配发送时保存的真名映射
            if (not sender_nick or sender_nick == "QQ用户") and raw_msg_text:
                mapped = _lookup_forward_nick(raw_msg_text)
                logger.info(f"[forward-lookup] uid={sender_id} raw_nick={sender_nick!r} raw_msg={raw_msg_text!r} mapped={mapped!r}")
                if mapped:
                    sender_nick = mapped
            if sender_nick == "QQ用户":
                sender_nick = ""
            if not sender_nick:
                sender_nick = "未知用户"

            messages.append({
                "sender_nick": sender_nick,
                "sender_id": sender_id,
                "time": m.get("time", 0),
                "raw_message": raw_msg_text,
                "segments": parsed_segs,
            })
    return {"data": {"messages": messages}}

# --- 获取单条消息（回复预览用）---

@app.get("/api/msg/{message_id}")
async def get_message(message_id: int):
    """获取单条消息内容（回复预览用，查不到返回空不报404）"""
    result = await ob_client.get_msg(message_id)
    if not result:
        return {"data": None}
    data = result if isinstance(result, dict) else {}
    return {"data": {
        "message_id": data.get("message_id"),
        "message_seq": data.get("message_seq") or data.get("seq") or None,
        "raw_message": data.get("raw_message", ""),
        "sender": data.get("sender", {}),
        "time": data.get("time"),
        "segments": msg_listener._parse_segments(data.get("message", [])),
    }}

# --- 获取收藏表情 ---

@app.get("/api/custom-faces")
async def get_custom_faces(count: int = 200):
    """获取表情列表（本地自定义排前面，QQ收藏按原始顺序排后面）"""
    # 先返回本地已有的（纯读文件，不调NapCat，秒返回）
    result = []
    
    # 本地自定义表情排最前面
    for f in sorted(FACE_CACHE_DIR.iterdir()):
        if f.suffix.lower() not in (".png", ".jpg", ".gif", ".webp"):
            continue
        if f.name.startswith("_local_"):
            result.append({"cached": True, "local": True, "filename": f.name})
    
    # QQ收藏表情：按face_url_order顺序排列
    local_files = {}  # stem → Path
    for f in FACE_CACHE_DIR.iterdir():
        if f.suffix.lower() in (".png", ".jpg", ".gif", ".webp"):
            local_files[f.stem] = f
    
    seen_stems = set()
    for h in face_url_order:
        if h in local_files:
            url = face_url_map.get(h, "")
            result.append({"url": url, "cached": True, "local": False, "filename": local_files[h].name})
            seen_stems.add(h)
    
    # 不在映射中的旧缓存文件
    for f in sorted(FACE_CACHE_DIR.iterdir()):
        if f.suffix.lower() not in (".png", ".jpg", ".gif", ".webp"):
            continue
        if f.stem not in seen_stems and not f.name.startswith("_local_"):
            result.append({"url": "", "cached": True, "local": True, "filename": f.name})

    # 后台异步刷新QQ收藏URL列表（不阻塞响应）
    asyncio.create_task(_refresh_face_urls())
    return {"data": result, "total": len(result), "cached": len(result)}

async def _refresh_face_urls():
    """后台刷新QQ收藏表情URL映射"""
    global face_url_map, face_url_order
    try:
        faces = await ob_client.fetch_custom_face(200)
        new_map = {}
        new_order = []
        for url in faces:
            url_hash = hashlib.md5(url.encode()).hexdigest()
            new_map[url_hash] = url
            new_order.append(url_hash)
        face_url_map = new_map
        face_url_order = new_order
        # 保存映射到文件（带顺序）
        map_data = [{"hash": h, "url": new_map[h]} for h in new_order]
        map_file = FACE_CACHE_DIR / "_url_map.json"
        map_file.write_text(json.dumps(map_data, ensure_ascii=False), encoding="utf-8")
        # 触发后台下载未缓存的
        asyncio.create_task(prefetch_faces())
    except Exception as e:
        logger.warning(f"[face-urls] 刷新URL映射失败: {e}")


@app.get("/api/face-file/{filename}")
async def get_face_file(filename: str):
    """提供本地缓存表情文件（用于预览缩略图）"""
    from fastapi.responses import FileResponse
    file_path = FACE_CACHE_DIR / filename
    if not file_path.exists():
        raise HTTPException(404, "文件不存在")
    # 安全检查：确保路径在FACE_CACHE_DIR内
    if not str(file_path.resolve()).startswith(str(FACE_CACHE_DIR.resolve())):
        raise HTTPException(403, "禁止访问")
    return FileResponse(file_path)

# --- 图片代理（绕过CORS）---

# 1x1 透明 PNG（图片代理失败时返回，避免浏览器 Console 报错）
TRANSPARENT_PIXEL = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6260010000000500018d0e1e680000000049454e44ae426082"
)


def _image_cache_path(url: str, file: str = "") -> Path:
    cache_key = hashlib.md5((file or url).encode("utf-8")).hexdigest()
    suffix = Path(file).suffix.lower() if file else ""
    if suffix not in {".jpg", ".jpeg", ".png", ".gif", ".webp"}:
        suffix = ".jpg"
    return IMAGE_CACHE_DIR / f"{cache_key}{suffix}"


def _write_image_cache_meta(path: Path, url: str, file: str = "", message_id: str = ""):
    try:
        meta = {}
        if IMAGE_CACHE_META_FILE.exists():
            meta = json.loads(IMAGE_CACHE_META_FILE.read_text(encoding="utf-8"))
        meta[path.name] = {
            "url": url,
            "file": file,
            "message_id": str(message_id or ""),
            "ts": int(time.time()),
        }
        IMAGE_CACHE_META_FILE.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass


@app.head("/api/image-proxy")
async def proxy_image_head(url: str = Query(...), file: str = Query(default="")):
    """浏览器/预览探测会发 HEAD；直接返回成功，避免大量 404。"""
    cached = _image_cache_path(url, file)
    headers = {"Cache-Control": "private, max-age=86400"}
    if cached.exists():
        headers["X-Image-Cached"] = "true"
    return Response(status_code=200, media_type="image/jpeg", headers=headers)

@app.get("/api/image-proxy")
async def proxy_image(url: str = Query(...), file: str = Query(default=""), mid: str = Query(default="")):
    """代理图片请求。QQ图片URL可能过期，失败时通过NapCat get_image刷新"""
    cached = _image_cache_path(url, file)
    if cached.exists():
        if mid:
            _write_image_cache_meta(cached, url, file, mid)
        from starlette.responses import FileResponse
        return FileResponse(cached, headers={"Cache-Control": "private, max-age=86400", "X-Image-Cached": "true"})

    # 原URL重试最多3次（QQ CDN偶尔首次超时）
    for attempt in range(3):
        try:
            async with ob_client.session.get(url, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status == 200:
                    content_type = resp.headers.get("Content-Type", "image/jpeg")
                    body = await resp.read()
                    cached.write_bytes(body)
                    _write_image_cache_meta(cached, url, file, mid)
                    return StreamingResponse(io.BytesIO(body), media_type=content_type, headers={"Cache-Control": "private, max-age=86400"})
        except Exception:
            if attempt < 2:
                await asyncio.sleep(0.5)
            pass
    # URL过期，通过NapCat get_image获取新链接
    if file:
        try:
            info = await ob_client.get_image(file)
            new_url = info.get("url", "")
            if new_url:
                async with ob_client.session.get(new_url, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                    if resp.status == 200:
                        content_type = resp.headers.get("Content-Type", "image/jpeg")
                        body = await resp.read()
                        cached.write_bytes(body)
                        _write_image_cache_meta(cached, new_url, file, mid)
                        return StreamingResponse(io.BytesIO(body), media_type=content_type, headers={"Cache-Control": "private, max-age=86400"})
        except Exception:
            pass
    raise HTTPException(status_code=502, detail="image unavailable")


def _avatar_source_url(kind: str, target_id: int, size: int) -> str:
    if kind == "group":
        return f"https://p.qlogo.cn/gh/{target_id}/{target_id}/{size}"
    return f"https://q1.qlogo.cn/g?b=qq&nk={target_id}&s={size}"


def _avatar_cache_path(kind: str, target_id: int, size: int) -> Path:
    safe_kind = "group" if kind == "group" else "private"
    return AVATAR_CACHE_DIR / f"{safe_kind}_{target_id}_{size}.jpg"


AVATAR_CACHE_CONTROL = "public, max-age=604800, immutable"
AVATAR_CACHE_TTL_SECONDS = 30 * 86400
_last_avatar_cache_cleanup = 0
_avatar_refresh_checked = set()


def _cleanup_avatar_cache(force: bool = False):
    """定期清理长期未使用的头像缓存。"""
    global _last_avatar_cache_cleanup
    now = int(time.time())
    if not force and now - _last_avatar_cache_cleanup < 3600:
        return
    _last_avatar_cache_cleanup = now
    try:
        for path in AVATAR_CACHE_DIR.iterdir():
            if not path.is_file():
                continue
            if now - int(path.stat().st_mtime) > AVATAR_CACHE_TTL_SECONDS:
                path.unlink()
    except Exception:
        pass


async def _refresh_avatar_cache_if_needed(kind: str, target_id: int, size: int, cached: Path, check_token: str):
    """同一次浏览器刷新中，每个头像最多远程检查一次；变更时替换本地缓存。"""
    if not check_token:
        return
    check_key = f"{kind}:{target_id}:{size}:{check_token}"
    if check_key in _avatar_refresh_checked:
        return
    _avatar_refresh_checked.add(check_key)
    url = _avatar_source_url(kind, target_id, size)
    try:
        async with ob_client.session.get(url, timeout=aiohttp.ClientTimeout(total=8)) as resp:
            if resp.status != 200:
                return
            body = await resp.read()
            if not body:
                return
            old_body = cached.read_bytes() if cached.exists() else b""
            if hashlib.md5(old_body).hexdigest() != hashlib.md5(body).hexdigest():
                cached.write_bytes(body)
            else:
                os.utime(cached, None)
    except Exception:
        pass


@app.head("/api/avatar-proxy")
async def proxy_avatar_head(type: str = Query(default="private"), id: int = Query(...), size: int = Query(default=640)):
    cached = _avatar_cache_path(type, id, size)
    headers = {"Cache-Control": AVATAR_CACHE_CONTROL}
    if cached.exists():
        headers["X-Avatar-Cached"] = "true"
    return Response(status_code=200, media_type="image/jpeg", headers=headers)


@app.get("/api/avatar-proxy")
async def proxy_avatar(
        type: str = Query(default="private"),
        id: int = Query(...),
        size: int = Query(default=640),
        check: str = Query(default="")):
    """联系人/群头像本地缓存代理。"""
    _cleanup_avatar_cache()
    size = max(40, min(int(size or 640), 640))
    cached = _avatar_cache_path(type, id, size)
    if cached.exists():
        await _refresh_avatar_cache_if_needed(type, id, size, cached, check)
        try:
            os.utime(cached, None)
        except Exception:
            pass
        from starlette.responses import FileResponse
        return FileResponse(cached, headers={"Cache-Control": AVATAR_CACHE_CONTROL, "X-Avatar-Cached": "true"})
    url = _avatar_source_url(type, id, size)
    try:
        async with ob_client.session.get(url, timeout=aiohttp.ClientTimeout(total=8)) as resp:
            if resp.status == 200:
                body = await resp.read()
                cached.write_bytes(body)
                content_type = resp.headers.get("Content-Type", "image/jpeg")
                return StreamingResponse(io.BytesIO(body), media_type=content_type, headers={"Cache-Control": AVATAR_CACHE_CONTROL})
    except Exception:
        pass
    raise HTTPException(status_code=502, detail="avatar unavailable")


@app.get("/api/file-proxy")
async def proxy_file(url: str = Query(default=""), file_id: str = Query(default=""), name: str = Query(default="download")):
    """代理文件下载请求，带本地缓存"""
    import hashlib
    cache_key = hashlib.md5((file_id or url).encode()).hexdigest() if (file_id or url) else ""
    ext = '.' + name.rsplit('.', 1)[-1] if '.' in name else ''
    
    # 1. 检查本地缓存
    if cache_key:
        cached = FILE_CACHE_DIR / f"{cache_key}{ext}"
        if cached.exists():
            logger.info(f"[file-proxy] 缓存命中: {cached.name}")
            from starlette.responses import FileResponse
            return FileResponse(cached, filename=name, headers={"Cache-Control": "private, max-age=86400", "X-File-Cached": "true"})
    
    # 2. 通过NapCat获取下载链接
    if not url and file_id:
        try:
            file_info = await ob_client.get_file(file_id)
            logger.info(f"[file-proxy] get_file result: {str(file_info)[:500]}")
            if file_info and isinstance(file_info, dict):
                d = file_info.get("data", file_info)
                url = d.get("url", "") or d.get("file", "") or d.get("base64", "")
                if not name or name == "download":
                    name = d.get("file_name", name) or d.get("name", name)
                    ext = '.' + name.rsplit('.', 1)[-1] if '.' in name else ext
                # base64数据
                if not url and d.get("base64"):
                    import base64
                    data = base64.b64decode(d["base64"])
                    if cache_key:
                        cached = FILE_CACHE_DIR / f"{cache_key}{ext}"
                        cached.write_bytes(data)
                    from starlette.responses import Response
                    return Response(content=data, media_type="application/octet-stream", headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "private, max-age=86400", "X-File-Cached": "true"})
            elif file_info:
                url = str(file_info)
        except Exception as e:
            logger.warning(f"[file-proxy] get_file失败: {e}")
    
    if not url:
        raise HTTPException(400, "没有可用的下载链接（NapCat不支持获取该文件）")
    
    # 3. 本地文件路径（NapCat可能返回Windows本地路径）
    if url.startswith("/") or re.match(r'^[A-Za-z]:\\', url) or url.startswith("\\\\"):
        logger.info(f"[file-proxy] 检测到本地路径: {url}")
        paths_to_try = [url]
        win_match = re.match(r'^([A-Za-z]):\\(.*)$', url)
        if win_match:
            drive = win_match.group(1).lower()
            rest = win_match.group(2).replace('\\', '/')
            paths_to_try.append(f"/mnt/{drive}/{rest}")
        
        for local_path in paths_to_try:
            if os.path.exists(local_path):
                # 缓存到本地
                if cache_key:
                    cached = FILE_CACHE_DIR / f"{cache_key}{ext}"
                    import shutil
                    shutil.copy2(local_path, cached)
                    logger.info(f"[file-proxy] 本地文件已缓存: {cached.name}")
                from starlette.responses import FileResponse
                return FileResponse(local_path, filename=name, headers={"Cache-Control": "private, max-age=86400", "X-File-Cached": "true"})
        
        logger.warning(f"[file-proxy] 本地文件不存在，尝试过: {paths_to_try}")
        raise HTTPException(404, f"文件不存在: {name}")
    
    # 4. 远程URL下载
    try:
        async with ob_client.session.get(url, timeout=aiohttp.ClientTimeout(total=120)) as resp:
            if resp.status != 200:
                raise HTTPException(502, f"上游返回 {resp.status}")
            content_type = resp.headers.get("Content-Type", "application/octet-stream")
            body = await resp.read()
            # 缓存
            if cache_key:
                cached = FILE_CACHE_DIR / f"{cache_key}{ext}"
                cached.write_bytes(body)
                logger.info(f"[file-proxy] 远程文件已缓存: {cached.name} ({len(body)} bytes)")
            from starlette.responses import Response
            return Response(
                content=body,
                media_type=content_type,
                headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "private, max-age=86400", "X-File-Cached": "true"}
            )
    except aiohttp.ClientError as e:
        raise HTTPException(502, f"文件获取失败: {e}")


# --- 文件缓存状态检查 ---
@app.post("/api/file-cache-check")
async def file_cache_check(req: dict):
    """批量检查文件是否已缓存，返回已缓存的file_id列表"""
    import hashlib
    files = req.get("files", [])
    cached_ids = []
    for f in files:
        fid = f.get("file_id", "")
        fname = f.get("name", "download")
        if not fid:
            continue
        cache_key = hashlib.md5(fid.encode()).hexdigest()
        ext = '.' + fname.rsplit('.', 1)[-1] if '.' in fname else ''
        cached_file = FILE_CACHE_DIR / f"{cache_key}{ext}"
        if cached_file.exists():
            cached_ids.append(fid)
    return {"cached": cached_ids}

# ========== 前端WebSocket ==========

@app.websocket("/ws/messages")
async def ws_messages(websocket: WebSocket):
    """前端WebSocket连接，实时推送消息"""
    await manager.connect(websocket)
    try:
        # 发送当前连接状态
        await websocket.send_json({
            "type": "status",
            "napcat_connected": msg_listener.connected,
            "self_id": msg_listener.self_id,
        })
        # 保持连接，接收前端心跳
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)

# ========== 缓存（持久化到本地文件）==========

@app.get("/api/cache")
async def load_cache():
    """加载本地缓存"""
    if not CACHE_FILE.exists():
        return {"data": {}}
    try:
        with open(CACHE_FILE, "r", encoding="utf-8") as f:
            return {"data": json.load(f)}
    except Exception:
        return {"data": {}}

class CacheData(BaseModel):
    conversations: Optional[list] = None
    nick_cache: Optional[dict] = None
    self_info: Optional[dict] = None
    conv_last_msg: Optional[dict] = None
    poke_records: Optional[dict] = None
    conv_pinned: Optional[list] = None
    conv_muted: Optional[list] = None
    conv_unread: Optional[dict] = None
    conv_notify_mode: Optional[dict] = None

@app.post("/api/cache")
async def save_cache(data: CacheData):
    """保存缓存到本地文件"""
    try:
        # 读取现有缓存，合并更新
        existing = {}
        if CACHE_FILE.exists():
            with open(CACHE_FILE, "r", encoding="utf-8") as f:
                existing = json.load(f)
        
        if data.conversations is not None:
            existing["conversations"] = data.conversations
        if data.nick_cache is not None:
            existing["nick_cache"] = data.nick_cache
        if data.self_info is not None:
            existing["self_info"] = data.self_info
        if data.conv_last_msg is not None:
            existing["conv_last_msg"] = data.conv_last_msg
        if data.poke_records is not None:
            existing["poke_records"] = data.poke_records
        if data.conv_pinned is not None:
            existing["conv_pinned"] = data.conv_pinned
        if data.conv_muted is not None:
            existing["conv_muted"] = data.conv_muted
        if data.conv_unread is not None:
            existing["conv_unread"] = data.conv_unread
        if data.conv_notify_mode is not None:
            existing["conv_notify_mode"] = data.conv_notify_mode
        
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(existing, f, ensure_ascii=False)
        
        return {"data": "ok"}
    except Exception as e:
        logger.error(f"缓存保存失败: {e}")
        raise HTTPException(500, f"缓存保存失败: {e}")

# ========== AI 功能 API ==========

from ai_service import (
    load_config, save_config, CONFIG_KEYS,
    load_memory, save_memory, list_memories, delete_memory,
    load_user_memory, save_user_memory,
    cache_message, replace_message_cache, get_cache_count, get_unconsolidated_count,
    get_message_cache, clear_message_cache, save_message_cache, update_message_in_cache, _cache_path,
    PRIV_CACHE_MAX, PRIV_UPLOAD_COUNT, PRIV_TRIGGER, PRIV_SUMMARY,
    GROUP_CACHE_MAX, GROUP_UPLOAD_COUNT, GROUP_TRIGGER, GROUP_SUMMARY,
    CC_CACHE_MAX, CC_UPLOAD_COUNT, CC_TRIGGER, CC_SUMMARY,
    MEMORY_READ_CONTACT_RECENT, MEMORY_READ_CC_RECENT,
    auto_update_memory,
    add_memory_debug_log, get_memory_debug_logs,
    delete_memory_debug_log, clear_memory_debug_logs,
    add_debug_log, get_debug_logs,
    delete_debug_log, clear_debug_logs,
    conversation_assist,
    update_conversation_memory,
    cc_chat, consolidate_cc_chat_memory, clear_cc_context_cache, sync_cc_context_cache,
    get_last_consolidation_debug,
)

class AIConfigRequest(BaseModel):
    # 旧字段（兼容，迁移后不再使用）
    api_key: Optional[str] = None
    provider: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None
    # 新字段
    general_model: Optional[str] = None  # 兼容旧前端：同步到前三个功能模型
    memory_scan_model: Optional[str] = None
    assist_model: Optional[str] = None
    memory_model: Optional[str] = None
    cc_model: Optional[str] = None
    system_prompt: Optional[str] = None
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None
    msg_cache_max: Optional[int] = None
    memory_trigger_threshold: Optional[int] = None
    memory_summary_count: Optional[int] = None
    group_memory_trigger_threshold: Optional[int] = None
    group_memory_summary_count: Optional[int] = None
    cc_chat_count: Optional[int] = None
    cc_chat_trigger_threshold: Optional[int] = None
    cc_chat_summary_count: Optional[int] = None
    # 新四场景参数（兼容旧字段名）
    priv_cache_max: Optional[int] = None
    priv_upload_count: Optional[int] = None
    priv_trigger_threshold: Optional[int] = None
    priv_summary_count: Optional[int] = None
    group_cache_max: Optional[int] = None
    group_upload_count: Optional[int] = None
    group_trigger_threshold: Optional[int] = None
    group_summary_count: Optional[int] = None
    cc_cache_max: Optional[int] = None
    cc_upload_count: Optional[int] = None
    cc_trigger_threshold: Optional[int] = None
    cc_summary_count: Optional[int] = None
    memory_read_contact_recent_count: Optional[int] = None
    memory_read_cc_recent_count: Optional[int] = None
    speech_samples_limit: Optional[int] = None
    # 重置用：传空列表清空所有服务商
    providers: Optional[list] = None

class AIMemoryUpdateRequest(BaseModel):
    conv_key: str
    messages: list  # [{sender, text, time}, ...]

class AIChatRequest(BaseModel):
    message: str = ""
    conv_key: Optional[str] = ""
    history: Optional[list] = None
    task_tag: Optional[str] = "chat"

class AITestKeyRequest(BaseModel):
    api_key: str
    provider: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None

def _mask_api_key(key: Optional[str]) -> str:
    """安全脱敏 API Key，key 可能为 None"""
    if not key:
        return ""
    if len(key) > 8:
        return key[:4] + "****" + key[-4:]
    if len(key) > 2:
        return key[:2] + "****"
    return "****"

@app.get("/api/ai/config")
async def get_ai_config():
    """获取AI配置（API Key脱敏）"""
    cfg = load_config()
    # 服务商列表脱敏
    providers_safe = []
    for p in cfg.get("providers", []):
        ps = {**p}
        ps["api_key_set"] = bool(p.get("api_key"))
        ps["api_key_hint"] = _mask_api_key(p.get("api_key"))
        ps["api_key"] = ""
        providers_safe.append(ps)
    return {
        "valid_keys": CONFIG_KEYS,
        "values": {
            "providers": providers_safe,
            "memory_scan_model": cfg.get("memory_scan_model", "default:deepseek-v4-flash"),
            "assist_model": cfg.get("assist_model", "default:deepseek-v4-flash"),
            "memory_model": cfg.get("memory_model", "default:deepseek-v4-flash"),
            "cc_model": cfg.get("cc_model", "default:deepseek-v4-flash"),
            # 兼容旧字段
            "provider": "deepseek",
            "base_url": "",
            "model": "",
            "api_key_set": any(p.get("api_key") for p in cfg.get("providers", [])),
            "api_key_hint": "",
            "temperature": 0.7,
            "max_tokens": 1024,
            "system_prompt": cfg.get("system_prompt", ""),
            "msg_cache_max": cfg.get("msg_cache_max", PRIV_CACHE_MAX),
            "memory_trigger_threshold": cfg.get("memory_trigger_threshold", PRIV_TRIGGER),
            "memory_summary_count": cfg.get("memory_summary_count", PRIV_SUMMARY),
            "group_memory_trigger_threshold": cfg.get("group_memory_trigger_threshold", GROUP_TRIGGER),
            "group_memory_summary_count": cfg.get("group_memory_summary_count", GROUP_SUMMARY),
            "cc_chat_count": cfg.get("cc_chat_count", CC_UPLOAD_COUNT),
            "cc_chat_trigger_threshold": cfg.get("cc_chat_trigger_threshold", CC_TRIGGER),
            "cc_chat_summary_count": cfg.get("cc_chat_summary_count", CC_SUMMARY),
            # 新四场景参数
            "priv_cache_max": cfg.get("priv_cache_max", PRIV_CACHE_MAX),
            "priv_upload_count": cfg.get("priv_upload_count", PRIV_UPLOAD_COUNT),
            "priv_trigger_threshold": cfg.get("priv_trigger_threshold", PRIV_TRIGGER),
            "priv_summary_count": cfg.get("priv_summary_count", PRIV_SUMMARY),
            "group_cache_max": cfg.get("group_cache_max", GROUP_CACHE_MAX),
            "group_upload_count": cfg.get("group_upload_count", GROUP_UPLOAD_COUNT),
            "group_trigger_threshold": cfg.get("group_trigger_threshold", GROUP_TRIGGER),
            "group_summary_count": cfg.get("group_summary_count", GROUP_SUMMARY),
            "cc_cache_max": cfg.get("cc_cache_max", CC_CACHE_MAX),
            "cc_upload_count": cfg.get("cc_upload_count", CC_UPLOAD_COUNT),
            "cc_trigger_threshold": cfg.get("cc_trigger_threshold", CC_TRIGGER),
            "cc_summary_count": cfg.get("cc_summary_count", CC_SUMMARY),
            "memory_read_contact_recent_count": cfg.get("memory_read_contact_recent_count", MEMORY_READ_CONTACT_RECENT),
            "memory_read_cc_recent_count": cfg.get("memory_read_cc_recent_count", MEMORY_READ_CC_RECENT),
            "speech_samples_limit": cfg.get("speech_samples_limit", 20),
        }
    }

@app.get("/api/ai/config/defaults")
async def get_ai_config_defaults():
    """返回记忆参数的默认值（前端重置按钮取数，单一来源）"""
    from ai_service import DEFAULT_CONFIG
    return {
        "priv_cache_max": DEFAULT_CONFIG["priv_cache_max"],
        "priv_upload_count": DEFAULT_CONFIG["priv_upload_count"],
        "priv_trigger_threshold": DEFAULT_CONFIG["priv_trigger_threshold"],
        "priv_summary_count": DEFAULT_CONFIG["priv_summary_count"],
        "group_cache_max": DEFAULT_CONFIG["group_cache_max"],
        "group_upload_count": DEFAULT_CONFIG["group_upload_count"],
        "group_trigger_threshold": DEFAULT_CONFIG["group_trigger_threshold"],
        "group_summary_count": DEFAULT_CONFIG["group_summary_count"],
        "cc_cache_max": DEFAULT_CONFIG["cc_cache_max"],
        "cc_upload_count": DEFAULT_CONFIG["cc_upload_count"],
        "cc_trigger_threshold": DEFAULT_CONFIG["cc_trigger_threshold"],
        "cc_summary_count": DEFAULT_CONFIG["cc_summary_count"],
        "memory_read_contact_recent_count": DEFAULT_CONFIG["memory_read_contact_recent_count"],
        "memory_read_cc_recent_count": DEFAULT_CONFIG["memory_read_cc_recent_count"],
        "speech_samples_limit": DEFAULT_CONFIG["speech_samples_limit"],
    }

@app.post("/api/ai/test-key")
async def test_ai_key(req: AITestKeyRequest):
    """测试API Key是否有效（不保存配置）"""
    from ai_service import PROVIDERS, _call_llm
    api_key = req.api_key
    provider = req.provider or "deepseek"
    pdef = PROVIDERS.get(provider, PROVIDERS.get("custom", {}))
    base_url = req.base_url or pdef.get("base_url", "")
    models = pdef.get("models", [])
    model = req.model or (models[0]["id"] if models else "custom")
    test_config = {
        "api_key": api_key,
        "base_url": base_url,
        "model": model,
        "max_tokens": 64,
        "temperature": 0,
    }
    try:
        async for _ in _call_llm(
            [{"role": "user", "content": "hi"}],
            stream=False,
            config=test_config,
        ):
            pass
        return {"ok": True}
    except Exception as e:
        return {"ok": False, "error": str(e)}


# ========== 服务商管理 API ==========

class ProviderCreateRequest(BaseModel):
    provider: str = ""        # 新增时必填
    provider_id: str = ""     # 编辑时必填，指定要修改的服务商 ID
    api_key: str
    base_url: str = ""

@app.post("/api/ai/providers")
async def api_add_provider(req: ProviderCreateRequest):
    """添加或编辑服务商"""
    from ai_service import add_provider, update_provider_key
    cfg = load_config()
    if req.provider_id:
        # 编辑模式：更新已有服务商的 API Key
        cfg = update_provider_key(cfg, req.provider_id, req.api_key)
    else:
        cfg = add_provider(cfg, req.provider, req.api_key, req.base_url)
    save_config(cfg)
    return {"data": cfg.get("providers", [])}


@app.delete("/api/ai/providers/{provider_id}")
async def api_delete_provider(provider_id: str):
    """删除服务商"""
    from ai_service import delete_provider
    cfg = load_config()
    try:
        cfg = delete_provider(cfg, provider_id)
        save_config(cfg)
        return {"data": cfg.get("providers", [])}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/ai/config")
async def set_ai_config(req: AIConfigRequest):
    """保存AI配置"""
    cfg = load_config()
    # 重置服务商：传空列表时清空所有服务商并重置模型选择
    if req.providers is not None:
        cfg["providers"] = req.providers
        cfg["memory_scan_model"] = ""
        cfg["assist_model"] = ""
        cfg["memory_model"] = ""
        cfg["cc_model"] = ""
    # 新字段
    if req.general_model is not None:
        cfg["memory_scan_model"] = req.general_model
        cfg["assist_model"] = req.general_model
        cfg["memory_model"] = req.general_model
        cfg.pop("general_model", None)
    if req.memory_scan_model is not None:
        cfg["memory_scan_model"] = req.memory_scan_model
    if req.assist_model is not None:
        cfg["assist_model"] = req.assist_model
    if req.memory_model is not None:
        cfg["memory_model"] = req.memory_model
    if req.cc_model is not None:
        cfg["cc_model"] = req.cc_model
    if req.system_prompt is not None:
        cfg["system_prompt"] = req.system_prompt
    if req.msg_cache_max is not None:
        cfg["msg_cache_max"] = max(5, min(200, req.msg_cache_max))
    if req.memory_trigger_threshold is not None:
        cfg["memory_trigger_threshold"] = max(5, min(200, req.memory_trigger_threshold))
    if req.memory_summary_count is not None:
        cfg["memory_summary_count"] = max(5, min(200, req.memory_summary_count))
    if req.group_memory_trigger_threshold is not None:
        cfg["group_memory_trigger_threshold"] = max(5, min(500, req.group_memory_trigger_threshold))
    if req.group_memory_summary_count is not None:
        cfg["group_memory_summary_count"] = max(5, min(500, req.group_memory_summary_count))
    if req.cc_chat_count is not None:
        cfg["cc_chat_count"] = max(5, min(200, req.cc_chat_count))
    if req.cc_chat_trigger_threshold is not None:
        cfg["cc_chat_trigger_threshold"] = max(3, min(200, req.cc_chat_trigger_threshold))
    if req.cc_chat_summary_count is not None:
        cfg["cc_chat_summary_count"] = max(5, min(200, req.cc_chat_summary_count))
    # 新四场景参数
    if req.priv_cache_max is not None:
        cfg["priv_cache_max"] = max(5, min(500, req.priv_cache_max))
    if req.priv_upload_count is not None:
        cfg["priv_upload_count"] = max(5, min(200, req.priv_upload_count))
    if req.priv_trigger_threshold is not None:
        cfg["priv_trigger_threshold"] = max(5, min(200, req.priv_trigger_threshold))
    if req.priv_summary_count is not None:
        cfg["priv_summary_count"] = max(5, min(200, req.priv_summary_count))
    if req.group_cache_max is not None:
        cfg["group_cache_max"] = max(5, min(1000, req.group_cache_max))
    if req.group_upload_count is not None:
        cfg["group_upload_count"] = max(5, min(200, req.group_upload_count))
    if req.group_trigger_threshold is not None:
        cfg["group_trigger_threshold"] = max(5, min(500, req.group_trigger_threshold))
    if req.group_summary_count is not None:
        cfg["group_summary_count"] = max(5, min(500, req.group_summary_count))
    if req.cc_cache_max is not None:
        cfg["cc_cache_max"] = max(5, min(500, req.cc_cache_max))
    if req.cc_upload_count is not None:
        cfg["cc_upload_count"] = max(5, min(200, req.cc_upload_count))
    if req.cc_trigger_threshold is not None:
        cfg["cc_trigger_threshold"] = max(3, min(200, req.cc_trigger_threshold))
    if req.cc_summary_count is not None:
        cfg["cc_summary_count"] = max(5, min(200, req.cc_summary_count))
    if req.memory_read_contact_recent_count is not None:
        cfg["memory_read_contact_recent_count"] = max(0, min(200, req.memory_read_contact_recent_count))
    if req.memory_read_cc_recent_count is not None:
        cfg["memory_read_cc_recent_count"] = max(0, min(200, req.memory_read_cc_recent_count))
    if req.speech_samples_limit is not None:
        cfg["speech_samples_limit"] = max(5, min(100, req.speech_samples_limit))
    save_config(cfg)
    if req.speech_samples_limit is not None:
        memory = load_user_memory()
        save_user_memory(memory)
    return {"data": "ok"}


class AssistRequest(BaseModel):
    input_text: str = ""
    conv_key: str = ""
    context: str = ""

@app.post("/api/ai/assist")
async def api_assist(req: AssistRequest):
    """对话辅助（理解+表达合并）"""
    try:
        # conversation_assist now returns a single, clean JSON string
        json_str = await conversation_assist(input_text=req.input_text, conv_key=req.conv_key, context=req.context)
        return Response(content=json_str, media_type="application/json")
    except Exception as e:
        logger.error(f"[assist-api] error: {e}")
        return JSONResponse(status_code=500, content={"error": "Failed to get assistance."})

@app.get("/api/ai/memory/{conv_key}")
async def get_ai_memory(conv_key: str):
    """获取单个会话的AI记忆"""
    memory = load_memory(conv_key)
    return memory

@app.get("/api/ai/memories")
async def get_ai_memories():
    """列出所有会话记忆"""
    return {"data": list_memories()}

@app.post("/api/ai/memory/update")
async def api_update_memory(req: AIMemoryUpdateRequest):
    """根据消息更新对话记忆"""
    try:
        result = await update_conversation_memory(req.conv_key, req.messages)
        return {"data": result}
    except Exception as e:
        raise HTTPException(500, f"记忆更新失败: {e}")

@app.delete("/api/ai/memory/{conv_key}")
async def api_delete_memory(conv_key: str):
    """删除会话记忆"""
    delete_memory(conv_key)
    cache = get_message_cache(conv_key)
    changed = False
    for msg in cache:
        if "consolidated" in msg:
            msg.pop("consolidated", None)
            changed = True
    if changed:
        save_message_cache(conv_key, cache)
    return {"data": "ok"}

@app.post("/api/ai/cc-chat")
async def api_cc_chat(req: AIChatRequest):
    """CC 独立对话 - 流式返回"""
    async def generate():
        try:
            async for chunk in cc_chat(
                req.message, history=req.history,
                task_tag=getattr(req, "task_tag", "chat") or "chat",
                project_id=None
            ):
                try:
                    data = json.loads(chunk)
                    if "_debug" in data or "_status" in data:
                        yield f"data: {json.dumps(data, ensure_ascii=False)}\n\n"
                        continue
                except (json.JSONDecodeError, TypeError):
                    pass
                yield f"data: {json.dumps({'content': chunk}, ensure_ascii=False)}\n\n"
            yield "data: [DONE]\n\n"
        except Exception as e:
            error_code = getattr(e, "error_code", "unknown")
            yield f"data: {json.dumps({'error': str(e), 'error_code': error_code}, ensure_ascii=False)}\n\n"
    return StreamingResponse(generate(), media_type="text/event-stream")

@app.post("/api/ai/cc-chat/consolidate")
async def api_consolidate_cc_chat_memory(req: AIChatRequest):
    """整理 CC 独立对话记忆"""
    try:
        result = await consolidate_cc_chat_memory(req.history or [])
        return {"data": result}
    except Exception as e:
        return {"data": {"triggered": False, "error": str(e)}}


@app.post("/api/ai/cc-chat/clear-context")
async def api_clear_cc_chat_context():
    """清空后端 CC 对话缓存。前端清空上下文时同步调用。"""
    try:
        clear_cc_context_cache()
        return {"data": {"ok": True}}
    except Exception as e:
        return {"data": {"ok": False, "error": str(e)}}


@app.post("/api/ai/cc-chat/sync-context")
async def api_sync_cc_chat_context(req: AIChatRequest):
    """用前端 CC 历史覆盖后端 CC 对话缓存，撤回消息后保持一致。"""
    try:
        sync_cc_context_cache(req.history or [])
        return {"data": {"ok": True}}
    except Exception as e:
        return {"data": {"ok": False, "error": str(e)}}

# ========== 记忆管理 API（升级版）==========

@app.get("/api/ai/user-memory")
async def api_get_user_memory():
    """获取全局用户记忆"""
    return {"data": load_user_memory()}

class UserMemoryUpdateRequest(BaseModel):
    permanent: Optional[dict] = None
    speech_samples: Optional[list] = None

@app.post("/api/ai/user-memory")
async def api_update_user_memory(req: UserMemoryUpdateRequest):
    """更新用户记忆（permanent + 语言样本）"""
    memory = load_user_memory()
    if req.permanent is not None:
        memory["permanent"].update(req.permanent)
        memory["permanent"]["updated_by_user_at"] = int(time.time())
    if req.speech_samples is not None:
        memory["speech_samples"] = req.speech_samples
    save_user_memory(memory)
    return {"data": load_user_memory()}

class PermanentMemoryUpdateRequest(BaseModel):
    permanent: dict

@app.post("/api/ai/memory/permanent/{conv_key}")
async def api_update_permanent_memory(conv_key: str, req: PermanentMemoryUpdateRequest):
    """更新联系人的基础信息（仅用户手动编辑）"""
    memory = load_memory(conv_key)
    memory["permanent"].update(req.permanent)
    memory["permanent"]["updated_by_user_at"] = int(time.time())
    save_memory(conv_key, memory)
    return {"data": memory}

# ========== 提示词管理 API ==========
class PromptUpdateRequest(BaseModel):
    content: str

# ========== 记忆系统新 API ==========

class SyncMessagesRequest(BaseModel):
    conv_key: str
    messages: list  # [{sender_id, sender_name, text, time}, ...]

@app.post("/api/ai/sync-messages")
async def sync_messages(req: SyncMessagesRequest):
    """全量替换消息缓存：用当前 DOM 消息替换整个缓存"""
    conv_key = req.conv_key
    # 日志：记录前端传来的消息中有多少条带 message_id，以及 reply 相关的文本
    has_reply = [m.get("text","") for m in req.messages if "[回复]" in m.get("text","")]
    has_msg_id = sum(1 for m in req.messages if m.get("message_id"))
    logger.info(f"[sync-msgs] conv={conv_key} total={len(req.messages)} with_msg_id={has_msg_id} reply_count={len(has_reply)} reply_samples={has_reply[:3]}")

    # 直接同步 DOM 历史消息；重新加载的消息默认待整理，不能伪装成 AI 已整理。
    replace_message_cache(conv_key, [{
        "sender_id": m.get("sender_id", ""),
        "sender_name": m.get("sender_name", ""),
        "text": m.get("text", ""),
        "time": m.get("time", 0),
        "message_id": m.get("message_id"),
        "type": "text",
        "synced_from_history": True,
        "consolidated": False,
    } for m in req.messages if m.get("text")])

    new_count = len(req.messages)
    total_cached = len(req.messages)

    # 不再自动触发记忆整理——由前端在退出会话/打开记忆卡片时触发
    triggered = False

    return {
        "data": {
            "new_count": new_count,
            "total_cached": total_cached,
            "triggered": triggered,
        }
    }

@app.post("/api/ai/consolidate-memory")
async def consolidate_memory(req: SyncMessagesRequest):
    """由前端触发记忆整理（页面加载时），达到阈值才真正调AI"""
    conv_key = req.conv_key

    # 并发锁：如果已有整理任务在跑，直接跳过
    if conv_key in _consolidating_locks:
        return {"data": {"triggered": False, "reason": "已在整理中"}}

    # 检查未整理消息数量是否达到阈值（自动触发，保留阈值限制）
    cache = get_message_cache(conv_key)
    unconsolidated_count = sum(1 for m in cache if not m.get("consolidated"))
    cfg = load_config()
    is_group = conv_key.startswith("group_")
    threshold = cfg.get("group_trigger_threshold", GROUP_TRIGGER) if is_group else cfg.get("priv_trigger_threshold", PRIV_TRIGGER)
    if unconsolidated_count < threshold:
        return {"data": {"triggered": False, "reason": f"未整理{unconsolidated_count}条，未达阈值{threshold}"}}

    _consolidating_locks.add(conv_key)
    try:
        result = await auto_update_memory(conv_key)
    finally:
        _consolidating_locks.discard(conv_key)
    if result is None:
        return {"data": {"triggered": False, "reason": "整理失败或无新消息"}}
    # 返回最新的 debug 日志给前端
    logs = get_memory_debug_logs(1, conv_key=conv_key)
    debug_info = logs[0] if logs else {}
    return {"data": {"triggered": True, "debug": debug_info}}

@app.get("/api/ai/message-cache")
def get_message_cache_api(conv_key: str = Query("")):
    """获取指定会话的消息缓存（带发送人信息）"""
    if not conv_key:
        return {"data": []}
    msgs = get_message_cache(conv_key)
    return {"data": msgs}

@app.post("/api/ai/trigger-memory")
async def trigger_memory(req: SyncMessagesRequest):
    """手动触发记忆整理"""
    conv_key = req.conv_key
    # 先把前端传来的消息同步到缓存（只按 message_id 去重，重复文本是正常聊天行为）
    existing = get_message_cache(conv_key)
    existing_ids = set()
    for m in existing:
        mid = m.get("message_id")
        if mid is not None:
            existing_ids.add(str(mid))
    for m in req.messages:
        mid = m.get("message_id")
        if mid is not None and str(mid) in existing_ids:
            continue
        cache_message(conv_key, {
            "sender_id": m.get("sender_id", ""),
            "sender_name": m.get("sender_name", ""),
            "text": m.get("text", ""),
            "time": m.get("time", 0),
            "message_id": m.get("message_id"),
            "type": "text",
        })
        if mid is not None:
            existing_ids.add(str(mid))

    # 手动整理绕过 threshold 限制，直接触发
    result = await auto_update_memory(conv_key)
    logs = get_memory_debug_logs(1, conv_key=conv_key)
    debug_info = logs[0] if logs else {}
    return {"data": {"triggered": True, "result": result is not None, "debug": debug_info}}

@app.get("/api/ai/memory-debug-logs")
def get_memory_debug_logs_api(limit: int = Query(50)):
    """获取记忆整理的AI输入输出日志"""
    logs = get_memory_debug_logs(limit)
    return {"data": logs}

class DebugLogEntry(BaseModel):
    endpoint: str = ""
    body: dict = {}
    debug_info: dict = Field(default={}, alias="_debug")
    response: str = ""
    time: str = ""
    done: bool = True

@app.post("/api/ai/debug-log")
def save_debug_log(req: DebugLogEntry):
    """保存通用调试日志（assist/cc-chat）"""
    log_type = ""
    ep = req.endpoint
    if "/api/ai/cc-chat" in ep:
        log_type = "cc-chat"
    elif "/api/ai/assist" in ep or "/api/ai/conversation-assist" in ep:
        log_type = "assist"
    if log_type:
        add_debug_log(log_type, req.model_dump(by_alias=True))
    return {"data": "ok"}

@app.get("/api/ai/debug-logs")
def get_debug_logs_api(log_type: str = Query(""), limit: int = Query(50)):
    """获取通用调试日志，可按类型过滤（assist/cc-chat）"""
    logs = get_debug_logs(log_type, limit)
    return {"data": logs}

@app.delete("/api/ai/debug-log")
def delete_debug_log_api(log_type: str = Query(...), entry_time: int = Query(...)):
    """删除单条调试日志（通用 + memory）"""
    if log_type == "scan":
        ok = delete_debug_log("scan", entry_time) or delete_debug_log("cc-scan", entry_time) or delete_memory_debug_log(entry_time)
    elif log_type in ("memory", "conv_memory", "ai_memory", "memory-cc"):
        ok = delete_memory_debug_log(entry_time)
    else:
        ok = delete_debug_log(log_type, entry_time)
    if not ok:
        raise HTTPException(status_code=404, detail="记录未找到")
    return {"data": "ok"}

@app.delete("/api/ai/debug-logs")
def clear_debug_logs_api(log_type: str = Query("")):
    """清空调试日志，不指定类型则清空全部（包括 memory）"""
    if log_type == "scan":
        clear_debug_logs("scan")
        clear_debug_logs("cc-scan")
    elif log_type in ("memory", "conv_memory", "ai_memory", "memory-cc"):
        clear_memory_debug_logs()
    elif log_type:
        clear_debug_logs(log_type)
    else:
        clear_debug_logs()
        clear_memory_debug_logs()
    return {"data": "ok"}

@app.get("/api/ai/prompts", response_model=list)
def list_prompts():
    """列出所有提示词文件（每次请求重新扫描，确保新增文件可见）"""
    from ai_service import load_prompts
    load_prompts()
    from ai_service import _prompt_cache
    return [{"name": k, "title": v["title"], "description": v["description"], "file": v["file"], "tokens": v.get("tokens", 0), "category": v.get("category", "对话功能")} for k, v in _prompt_cache.items()]

@app.get("/api/ai/prompts/{name}", response_class=PlainTextResponse)
def get_prompt(name: str):
    """读取指定提示词文件的原始内容"""
    from ai_service import PROMPTS_DIR
    file_path = PROMPTS_DIR / f"{name}.md"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"提示词文件不存在: {name}.md")
    return file_path.read_text(encoding="utf-8")

@app.put("/api/ai/prompts/{name}")
def update_prompt(name: str, req: PromptUpdateRequest):
    """保存提示词文件（写入磁盘并刷新缓存）"""
    from ai_service import PROMPTS_DIR, load_prompts
    file_path = PROMPTS_DIR / f"{name}.md"
    file_path.write_text(req.content, encoding="utf-8")
    load_prompts()
    return {"status": "ok"}


class TokenCountRequest(BaseModel):
    text: str


@app.post("/api/ai/token-count")
async def count_tokens_endpoint(req: TokenCountRequest):
    """计算文本的 token 数（编辑器实时反馈用）"""
    from ai_service import count_tokens
    return {"tokens": count_tokens(req.text)}


class ClearMemoryRequest(BaseModel):
    conv_key: str

@app.post("/api/ai/clear-context-memory")
async def clear_context_memory(req: ClearMemoryRequest):
    """清除指定会话的记忆和消息缓存（用于debug）"""
    conv_key = req.conv_key
    if not conv_key:
        return {"data": {"ok": False, "reason": "conv_key required"}}
    clear_message_cache(conv_key)
    logger.info(f"[memory] 清除上下文记忆: {conv_key}")
    return {"data": {"ok": True}}

# ========== 关于页面 ==========

@app.get("/api/about")
async def get_about():
    import markdown
    md_path = Path(__file__).parent / "web" / "about.md"
    if md_path.exists():
        html = markdown.markdown(md_path.read_text(encoding="utf-8"), extensions=["extra"])
        return {"html": html}
    return {"html": "<p>关于页面未找到</p>"}


# ========== 知识卡片 API ==========

class KnowledgeCardCreate(BaseModel):
    title: str
    content: str
    tags: list = []
    ttl: Optional[int] = None
    permanent: bool = False
    contact: Optional[str] = None
    project_id: Optional[str] = None

class KnowledgeCardUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    tags: Optional[list] = None
    ttl: Optional[int] = None
    permanent: Optional[bool] = None
    contact: Optional[str] = None
    project_id: Optional[str] = None

class KnowledgeSearch(BaseModel):
    query: str
    max_results: int = 10


@app.get("/api/knowledge/cards")
async def api_knowledge_list(tag: str = None, contact: str = None, project: str = None):
    """列出所有知识卡片，可选按标签、联系人、项目筛选"""
    cards = list_cards(tag_filter=tag, contact_filter=contact, project_filter=project)
    return {"data": {"cards": cards}}


@app.post("/api/knowledge/cards")
async def api_knowledge_create(req: KnowledgeCardCreate):
    """创建知识卡片"""
    card = create_card(
        title=req.title,
        content=req.content,
        tags=req.tags,
        ttl=req.ttl,
        permanent=req.permanent,
        contact=req.contact,
        project_id=req.project_id,
    )
    return {"data": card}


@app.get("/api/knowledge/cards/{card_id}")
async def api_knowledge_get(card_id: str):
    """读取完整卡片（含正文）"""
    card = get_card(card_id)
    if not card:
        raise HTTPException(status_code=404, detail="卡片不存在")
    return {"data": card}


@app.put("/api/knowledge/cards/{card_id}")
async def api_knowledge_update(card_id: str, req: KnowledgeCardUpdate):
    """更新卡片"""
    card = update_card(
        card_id=card_id,
        title=req.title,
        content=req.content,
        tags=req.tags,
        ttl=req.ttl,
        permanent=req.permanent,
        contact=req.contact,
        project_id=req.project_id,
    )
    if not card:
        raise HTTPException(status_code=404, detail="卡片不存在")
    return {"data": card}


@app.delete("/api/knowledge/cards/{card_id}")
async def api_knowledge_delete(card_id: str, force: bool = False):
    """删除卡片。永久卡片需传 force=true"""
    card = get_card(card_id)
    if not card:
        raise HTTPException(status_code=404, detail="卡片不存在")
    if card.get("permanent") and not force:
        raise HTTPException(status_code=409, detail="这是永久卡片，确认删除吗？")
    if not delete_card(card_id, force=force):
        raise HTTPException(status_code=500, detail="删除失败")
    return {"data": {"ok": True}}


@app.post("/api/knowledge/search")
async def api_knowledge_search(req: KnowledgeSearch):
    """搜索知识卡片"""
    results = search_cards(req.query)
    return {"data": {"results": results[:req.max_results]}}


@app.get("/api/knowledge/context")
async def api_knowledge_context():
    """获取知识卡片上下文（标题+标签，供 AI 两步检索第一步）"""
    ctx = get_knowledge_context()
    return {"data": {"context": ctx}}


@app.get("/api/knowledge/pending-count")
async def api_knowledge_pending_count():
    """获取待确认操作数量（用于导航栏小红点）"""
    count = get_pending_count()
    return {"data": {"count": count}}


@app.get("/api/knowledge/pending")
async def api_knowledge_pending():
    """获取待确认操作列表"""
    actions = get_pending_actions()
    return {"data": {"actions": actions}}


@app.post("/api/knowledge/pending/{action_id}/confirm")
async def api_knowledge_pending_confirm(action_id: str):
    """确认待处理操作"""
    result = confirm_action(action_id)
    if not result:
        raise HTTPException(status_code=404, detail="操作不存在")
    return {"data": result}


@app.post("/api/knowledge/pending/{action_id}/reject")
async def api_knowledge_pending_reject(action_id: str):
    """拒绝待处理操作"""
    if not reject_action(action_id):
        raise HTTPException(status_code=404, detail="操作不存在")
    return {"data": {"ok": True}}


# ========== 音乐播放（文件夹即歌单）==========

MUSIC_DIR = Path(__file__).parent / "web" / "music"
MUSIC_EXTENSIONS = {".mp3", ".wav", ".flac", ".ogg", ".aac", ".m4a"}

def _scan_music_folder(folder: Path) -> list:
    """扫描文件夹中的音频文件（不递归）"""
    if not folder.exists():
        return []
    files = []
    for f in sorted(folder.iterdir()):
        if f.is_file() and f.suffix.lower() in MUSIC_EXTENSIONS:
            rel = str(f.relative_to(MUSIC_DIR)).replace("\\", "/")
            files.append({
                "name": f.name,
                "size": f.stat().st_size,
                "url": "/music/" + rel
            })
    return files

def _scan_music_recursive(folder: Path) -> list:
    """递归扫描文件夹中的音频文件"""
    if not folder.exists():
        return []
    files = []
    for f in sorted(folder.iterdir()):
        if f.is_file() and f.suffix.lower() in MUSIC_EXTENSIONS:
            rel = str(f.relative_to(MUSIC_DIR)).replace("\\", "/")
            files.append({
                "name": f.name,
                "size": f.stat().st_size,
                "url": "/music/" + rel
            })
        elif f.is_dir() and not f.name.startswith("."):
            files.extend(_scan_music_recursive(f))
    return files

@app.get("/api/music/list")
async def api_music_list():
    """列出 web/music/ 下的所有音频文件（递归）"""
    if not MUSIC_DIR.exists():
        return {"data": []}
    return {"data": _scan_music_recursive(MUSIC_DIR)}

@app.post("/api/music/upload")
async def api_music_upload(file: UploadFile, playlist: str = Query(default="")):
    """上传音频文件到 web/music/ 或指定歌单文件夹"""
    ext = Path(file.filename).suffix.lower()
    if ext not in MUSIC_EXTENSIONS:
        raise HTTPException(status_code=400, detail="不支持的音频格式：" + ext)
    target_dir = MUSIC_DIR / playlist if playlist else MUSIC_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    save_path = target_dir / file.filename
    content = await file.read()
    save_path.write_bytes(content)
    rel = str(save_path.relative_to(MUSIC_DIR)).replace("\\", "/")
    return {"data": {"name": file.filename, "size": len(content), "url": "/music/" + rel}}

@app.delete("/api/music/{filename}")
async def api_music_delete(filename: str, playlist: str = Query(default="")):
    """删除 web/music/ 下的音频文件"""
    target_dir = MUSIC_DIR / playlist if playlist else MUSIC_DIR
    file_path = target_dir / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="文件不存在")
    if file_path.suffix.lower() not in MUSIC_EXTENSIONS:
        raise HTTPException(status_code=400, detail="不支持的文件类型")
    file_path.unlink()
    return {"data": {"ok": True}}


# ========== 歌单管理 API（文件夹即歌单）==========

@app.get("/api/music/playlists")
async def api_music_playlists():
    """列出所有歌单（web/music/ 下的子文件夹）"""
    if not MUSIC_DIR.exists():
        return {"data": []}
    playlists = []
    for f in sorted(MUSIC_DIR.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
        if f.is_dir() and not f.name.startswith("."):
            songs = _scan_music_folder(f)
            playlists.append({
                "id": f.name,
                "name": f.name,
                "created_at": f.stat().st_mtime,
                "song_count": len(songs)
            })
    return {"data": playlists}

@app.post("/api/music/playlists")
async def api_music_playlist_create(name: str = Query(...)):
    """创建新歌单（创建文件夹）"""
    folder = MUSIC_DIR / name.strip()
    if folder.exists():
        raise HTTPException(status_code=400, detail="歌单已存在")
    folder.mkdir(parents=True)
    return {"data": {"id": name.strip(), "name": name.strip(), "song_count": 0}}

@app.put("/api/music/playlists/{playlist_id}")
async def api_music_playlist_rename(playlist_id: str, name: str = Query(...)):
    """重命名歌单（重命名文件夹）"""
    old = MUSIC_DIR / playlist_id
    new = MUSIC_DIR / name.strip()
    if not old.exists():
        raise HTTPException(status_code=404, detail="歌单不存在")
    if new.exists():
        raise HTTPException(status_code=400, detail="目标名称已存在")
    old.rename(new)
    return {"data": {"ok": True}}

@app.delete("/api/music/playlists/{playlist_id}")
async def api_music_playlist_delete(playlist_id: str):
    """删除歌单（删除文件夹及其内容）"""
    import shutil
    folder = MUSIC_DIR / playlist_id
    if not folder.exists() or not folder.is_dir():
        raise HTTPException(status_code=404, detail="歌单不存在")
    shutil.rmtree(folder)
    return {"data": {"ok": True}}

@app.get("/api/music/playlists/{playlist_id}/songs")
async def api_music_playlist_songs(playlist_id: str):
    """获取歌单中的歌曲列表"""
    folder = MUSIC_DIR / playlist_id
    if not folder.exists() or not folder.is_dir():
        raise HTTPException(status_code=404, detail="歌单不存在")
    return {"data": _scan_music_folder(folder)}

@app.post("/api/music/playlists/{playlist_id}/songs")
async def api_music_playlist_add_song(playlist_id: str, song_name: str = Query(...)):
    """向歌单添加歌曲（移动文件到歌单文件夹）"""
    import shutil
    folder = MUSIC_DIR / playlist_id
    if not folder.exists() or not folder.is_dir():
        raise HTTPException(status_code=404, detail="歌单不存在")
    src = MUSIC_DIR / song_name
    if not src.exists():
        raise HTTPException(status_code=404, detail="歌曲不存在")
    dst = folder / song_name
    if src != dst:
        shutil.move(str(src), str(dst))
    return {"data": {"ok": True, "song_count": len(_scan_music_folder(folder))}}

@app.delete("/api/music/playlists/{playlist_id}/songs/{filename}")
async def api_music_playlist_remove_song(playlist_id: str, filename: str):
    """从歌单移除歌曲（删除文件）"""
    file_path = MUSIC_DIR / playlist_id / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="歌曲不存在")
    file_path.unlink()
    return {"data": {"ok": True, "song_count": len(_scan_music_folder(MUSIC_DIR / playlist_id))}}


# ========== 余额查询 ==========

@app.get("/api/balance")
async def get_balance():
    """查询各 API 服务商余额"""
    cfg = load_config()
    providers = cfg.get("providers", [])
    result = {}
    for p in providers:
        pid = p.get("id", "")
        ptype = p.get("provider", "")
        label = p.get("label", pid)
        api_key = p.get("api_key", "")
        if not api_key:
            result[pid] = {"label": label, "balance": None, "currency": None, "status": "not_configured", "message": "未配置"}
            continue
        if ptype == "deepseek":
            try:
                async with aiohttp.ClientSession() as session:
                    async with session.get(
                        "https://api.deepseek.com/user/balance",
                        headers={"Authorization": f"Bearer {api_key}"},
                        timeout=aiohttp.ClientTimeout(total=10)
                    ) as resp:
                        if resp.status == 200:
                            data = await resp.json()
                            infos = data.get("balance_infos", [])
                            if infos:
                                info = infos[0]
                                result[pid] = {
                                    "label": label,
                                    "balance": float(info.get("total_balance", 0)),
                                    "currency": info.get("currency", "CNY"),
                                    "granted": float(info.get("granted_balance", 0)),
                                    "topped_up": float(info.get("topped_up_balance", 0)),
                                    "status": "ok",
                                    "message": "",
                                }
                            else:
                                result[pid] = {"label": label, "balance": None, "currency": None, "status": "unknown", "message": "无余额数据"}
                        else:
                            result[pid] = {"label": label, "balance": None, "currency": None, "status": "error", "message": f"查询失败 HTTP {resp.status}"}
            except Exception as e:
                logger.warning(f"查询 DeepSeek 余额失败 ({pid}): {e}")
                result[pid] = {"label": label, "balance": None, "currency": None, "status": "error", "message": "查询失败"}
        else:
            # OpenAI 等无官方余额 API
            result[pid] = {"label": label, "balance": None, "currency": None, "status": "unsupported", "message": "不支持查询"}
    return {"data": result}


# ========== 静态文件（前端页面）==========

from fastapi.staticfiles import StaticFiles

# 前端文件放在 web/ 目录
web_dir = Path(__file__).parent / "web"
if web_dir.exists():
    app.mount("/", StaticFiles(directory=str(web_dir), html=True), name="web")

# ========== 入口 ==========

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=HOST, port=PORT)
