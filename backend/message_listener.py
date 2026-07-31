"""
Chat Copilot - 消息监听器
通过WebSocket连接NapCat，实时接收消息并推送给前端
"""
import asyncio
import json
import logging
import os
from typing import Callable, Optional

import websockets

logger = logging.getLogger(__name__)


def _load_debug_config():
    """加载debug配置"""
    try:
        config_path = os.path.join(os.path.dirname(__file__), "debug_config.json")
        with open(config_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"debug_mode": False, "listen_ids": []}


DEBUG_CONFIG = _load_debug_config()


def _should_debug(target_id):
    """判断是否需要输出debug日志"""
    if not DEBUG_CONFIG.get("debug_mode", False):
        return False
    listen_ids = DEBUG_CONFIG.get("listen_ids", [])
    if not listen_ids:
        return False
    return int(target_id) in [int(x) for x in listen_ids]


class MessageListener:
    """OneBot WebSocket 消息监听器"""

    def __init__(self, ws_url: str = "ws://127.0.0.1:3001", token: str = ""):
        self.ws_url = ws_url
        self.token = token
        self.self_id: Optional[int] = None
        self._ws: Optional[websockets.WebSocketClientProtocol] = None
        self._running = False
        self._reconnect_delay = 2
        # 前端消息推送回调
        self.on_message: Optional[Callable] = None
        # 事件处理器
        self._handlers = {
            "message": [],
            "message_sent": [],
            "notice": [],
            "meta_event": [],
        }

    def on(self, event_type: str, handler: Callable):
        """注册事件处理器"""
        if event_type in self._handlers:
            self._handlers[event_type].append(handler)

    async def start(self):
        """启动监听"""
        self._running = True
        asyncio.create_task(self._listen_loop())
        logger.info(f"消息监听已启动: {self.ws_url}")

    async def stop(self):
        """停止监听"""
        self._running = False
        if self._ws:
            await self._ws.close()
        logger.info("消息监听已停止")

    async def _listen_loop(self):
        """监听循环（自动重连）"""
        while self._running:
            try:
                async with websockets.connect(self.ws_url) as ws:
                    self._ws = ws
                    self._reconnect_delay = 2
                    logger.info(f"已连接到NapCat: {self.ws_url}")
                    # 重连后推送连接状态给前端
                    if self.on_message:
                        await self.on_message({"type": "status", "napcat_connected": True, "self_id": self.self_id})

                    async for raw in ws:
                        try:
                            event = json.loads(raw)
                            await self._handle_event(event)
                        except json.JSONDecodeError:
                            logger.warning(f"无法解析消息: {raw[:100]}")

            except websockets.exceptions.ConnectionClosed:
                logger.info("WebSocket连接已关闭")
                # 断连后推送状态给前端
                if self.on_message:
                    await self.on_message({"type": "status", "napcat_connected": False, "self_id": self.self_id})
            except ConnectionRefusedError:
                logger.warning(f"无法连接NapCat，{self._reconnect_delay}秒后重试...")
            except Exception as e:
                logger.error(f"WebSocket异常: {e}")
                if self.on_message:
                    await self.on_message({"type": "status", "napcat_connected": False, "self_id": self.self_id})

            if self._running:
                await asyncio.sleep(self._reconnect_delay)
                self._reconnect_delay = min(self._reconnect_delay * 1.5, 30)

    async def _handle_event(self, event: dict):
        """处理接收到的OneBot事件"""
        post_type = event.get("post_type")
        
        # 戳一戳调试：记录所有notice事件的原始数据
        if post_type == "notice":
            logger.info(f"[notice-raw] notice_type={event.get('notice_type')} sub_type={event.get('sub_type')} "
                       f"keys={list(event.keys())}")
            # 戳一戳时打印raw_info内容（可能包含个性化后缀）
            if event.get("sub_type") == "poke" or event.get("notice_type") == "poke":
                raw_info = event.get("raw_info")
                if raw_info:
                    logger.info(f"[poke-raw_info] {json.dumps(raw_info, ensure_ascii=False)}")
                else:
                    logger.info(f"[poke-raw_info] 无raw_info字段")
                # 也打印完整事件（排除过长的字段）
                safe_event = {k: v for k, v in event.items() if k != "raw_info"}
                logger.info(f"[poke-full] {json.dumps(safe_event, ensure_ascii=False)}")

        # 首次连接获取self_id
        if post_type == "meta_event" and event.get("sub_type") == "connect":
            self.self_id = event.get("self_id")
            logger.info(f"NapCat已连接 (QQ号: {self.self_id})")
            for handler in self._handlers["meta_event"]:
                await handler(event)
            return

        # 心跳
        if post_type == "meta_event" and event.get("sub_type") == "heartbeat":
            return

        # 消息事件
        if post_type in ("message", "message_sent"):
            processed = self._process_message(event)
            for handler in self._handlers[post_type]:
                await handler(processed)
            # 推送给前端
            if self.on_message:
                await self.on_message(processed)
            return

        # 通知事件（戳一戳等）
        if post_type == "notice":
            processed = self._process_notice(event)
            logger.info(f"[notice] type={processed.get('notice_type')} sub={processed.get('sub_type')} "
                       f"sender={processed.get('sender_id')} target={processed.get('target_id')} "
                       f"group={processed.get('group_id')}")
            for handler in self._handlers["notice"]:
                await handler(processed)
            if self.on_message:
                await self.on_message(processed)
            return

        # 未知事件类型，也推送给前端（防止漏掉）
        logger.debug(f"未知事件类型: {post_type}, 原始: {event}")
        if self.on_message:
            event["_type"] = "unknown"
            await self.on_message(event)

    def _process_message(self, event: dict) -> dict:
        """处理消息事件，统一格式输出"""
        post_type = event.get("post_type")
        message_type = event.get("message_type")  # private / group
        sub_type = event.get("sub_type")  # friend / group / normal / anonymous
        user_id = event.get("user_id")
        self_id = event.get("self_id")
        group_id = event.get("group_id")
        target_id = event.get("target_id")  # message_sent时有
        message_id = event.get("message_id")
        raw_message = event.get("raw_message", "")
        message = event.get("message", [])
        time = event.get("time")
        sender = event.get("sender", {})

        # 判断是否是自己发的
        is_self = (post_type == "message_sent") or (user_id == self_id)

        # 确定对话peer
        if message_type == "private":
            peer_id = target_id if is_self and target_id else user_id
            if peer_id == self_id:
                peer_id = target_id
        else:
            peer_id = group_id

        # 解析消息段
        segments = self._parse_segments(message)

        # 发送者信息
        sender_info = {
            "user_id": user_id,
            "nickname": sender.get("nickname", ""),
            "card": sender.get("card", ""),  # 群名片
            "role": sender.get("role", ""),  # 群角色 owner/admin/member
        }

        return {
            "type": "message",
            "post_type": post_type,
            "message_type": message_type,
            "sub_type": sub_type,
            "is_self": is_self,
            "message_id": message_id,
            "user_id": user_id,
            "self_id": self_id,
            "peer_id": peer_id,
            "group_id": group_id,
            "sender": sender_info,
            "raw_message": raw_message,
            "segments": segments,
            "time": time,
        }

    def _parse_segments(self, message: list) -> list:
        """解析消息段为统一格式"""
        segments = []
        for seg in message:
            seg_type = seg.get("type")
            data = seg.get("data", {})

            if seg_type == "text":
                segments.append({"type": "text", "text": data.get("text", "")})

            elif seg_type == "image":
                segments.append({
                    "type": "image",
                    "file": data.get("file", ""),
                    "url": data.get("url", ""),
                    "sub_type": data.get("sub_type", 0),  # 0=普通图 1=表情
                    "width": data.get("width", 0),
                    "height": data.get("height", 0),
                })

            elif seg_type == "face":
                segments.append({"type": "face", "id": data.get("id", "")})

            elif seg_type == "at":
                segments.append({"type": "at", "qq": data.get("qq", ""), "text": data.get("text", "")})

            elif seg_type == "reply":
                # 兼容嵌套(data.text)和扁平(seg.text)两种格式
                text = data.get("text", "") or seg.get("text", "")
                segments.append({"type": "reply", "id": data.get("id", "") or seg.get("id", ""), "text": text})

            elif seg_type == "record":
                segments.append({
                    "type": "record",
                    "file": data.get("file", ""),
                    "url": data.get("url", ""),
                })

            elif seg_type == "video":
                video_name = data.get("name", "")
                if not video_name:
                    f = data.get("file", "")
                    if "." in f:
                        video_name = f.split("/")[-1].split("\\")[-1]
                    else:
                        video_name = "视频.mp4"
                segments.append({
                    "type": "video",
                    "file": data.get("file", ""),
                    "url": data.get("url", ""),
                    "name": video_name,
                })

            elif seg_type == "file":
                file_name = data.get("name", data.get("file", ""))
                # 如果file字段本身就像文件名（有扩展名），优先用file
                f_val = data.get("file", "")
                if "." in f_val and not f_val.startswith("/"):
                    file_name = f_val
                segments.append({
                    "type": "file",
                    "file": data.get("file", ""),
                    "name": file_name,
                    "file_id": data.get("file_id", ""),
                    "url": data.get("url", ""),
                    "file_size": data.get("file_size", data.get("size", "")),
                })

            elif seg_type == "forward":
                segments.append({"type": "forward", "id": data.get("id", "")})

            elif seg_type == "json":
                segments.append({"type": "json", "data": data.get("data", "")})

            elif seg_type == "mface":
                segments.append({
                    "type": "mface",
                    "emoji_id": data.get("emoji_id", ""),
                    "url": data.get("url", ""),
                    "summary": data.get("summary", ""),
                })

            else:
                # 未知类型保留原始数据
                segments.append({"type": seg_type or "unknown", "data": data})

        return segments

    def _process_notice(self, event: dict) -> dict:
        """处理通知事件"""
        notice_type = event.get("notice_type")
        sub_type = event.get("sub_type")

        result = {
            "type": "notice",
            "notice_type": notice_type,
            "sub_type": sub_type,
            "self_id": event.get("self_id"),
            "time": event.get("time"),
        }

        # 戳一戳（两种格式：notify+poke 或 直接poke）
        if (notice_type == "notify" and sub_type == "poke") or notice_type == "poke":
            result.update({
                "sender_id": event.get("sender_id") or event.get("user_id"),
                "target_id": event.get("target_id"),
                "group_id": event.get("group_id"),
            })
            # 从 raw_info 解析戳一戳动作文字和个性化后缀
            # raw_info 结构: [sender(qq), anim(img), action(nor), target(qq), suffix(nor)]
            raw_info = event.get("raw_info")
            if raw_info and isinstance(raw_info, list):
                action_text = ""  # 如 "戳了戳"、"拍了拍"
                suffix_text = ""  # 个性化后缀
                for i, seg in enumerate(raw_info):
                    if isinstance(seg, dict) and seg.get("type") == "nor":
                        txt = seg.get("txt", "")
                        if i == 2 and txt:  # 第3个nor段是动作文字
                            action_text = txt
                        elif i >= 4 and txt:  # 第5个及之后的nor段是后缀
                            suffix_text += txt
                if action_text:
                    result["action"] = action_text
                if suffix_text:
                    result["suffix"] = suffix_text
            result["notice_type"] = "notify"
            result["sub_type"] = "poke"

        # 群消息撤回
        elif notice_type == "group_recall":
            result.update({
                "group_id": event.get("group_id"),
                "user_id": event.get("user_id"),
                "message_id": event.get("message_id"),
            })

        # 好友消息撤回
        elif notice_type == "friend_recall":
            result.update({
                "user_id": event.get("user_id"),
                "message_id": event.get("message_id"),
            })

        else:
            result.update({k: v for k, v in event.items() if k not in result})

        return result

    @property
    def connected(self) -> bool:
        if self._ws is None:
            return False
        # websockets>=13 用 state，<13 用 open
        try:
            from websockets.protocol import State
            return self._ws.state is State.OPEN
        except (AttributeError, ImportError):
            return getattr(self._ws, 'open', False)
