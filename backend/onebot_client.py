"""
Chat Copilot - OneBot API Client
通过NapCat的OneBot v11 HTTP接口调用QQ功能
"""
import asyncio
import json
import logging
from typing import Any, Optional

import aiohttp

logger = logging.getLogger(__name__)


class OneBotClient:
    """OneBot v11 HTTP API 客户端，用于主动调用NapCat接口"""

    def __init__(self, base_url: str = "http://127.0.0.1:3000"):
        self.base_url = base_url.rstrip("/")
        self.session: Optional[aiohttp.ClientSession] = None

    async def start(self):
        self.session = aiohttp.ClientSession()
        logger.info(f"OneBot API客户端已启动: {self.base_url}")

    async def close(self):
        if self.session:
            await self.session.close()
            self.session = None

    async def _call(self, action: str, timeout: int = 10, **params) -> dict:
        """调用OneBot HTTP API"""
        if not self.session:
            raise RuntimeError("OneBot客户端未启动")
        url = f"{self.base_url}/{action}"
        try:
            async with self.session.post(url, json=params, timeout=aiohttp.ClientTimeout(total=timeout)) as resp:
                data = await resp.json()
                if data.get("retcode") != 0:
                    logger.warning(f"API调用失败 [{action}]: {data.get('message', 'unknown')}")
                return data
        except asyncio.TimeoutError:
            logger.error(f"API调用超时 [{action}]")
            return {"status": "failed", "retcode": -1, "message": "timeout"}
        except Exception as e:
            logger.error(f"API调用异常 [{action}]: {e}")
            return {"status": "failed", "retcode": -1, "message": str(e)}

    # ========== 登录信息 ==========

    async def get_login_info(self) -> dict:
        """获取登录号信息"""
        return await self._call("get_login_info")

    # ========== 好友/群列表 ==========

    async def get_friend_list(self) -> list:
        """获取好友列表"""
        result = await self._call("get_friend_list")
        return result.get("data", [])

    async def get_group_list(self) -> list:
        """获取群列表"""
        result = await self._call("get_group_list")
        return result.get("data", [])

    # ========== 消息相关 ==========

    async def get_msg(self, message_id: int) -> dict:
        """获取消息详情"""
        result = await self._call("get_msg", message_id=message_id)
        return result.get("data", {})

    async def get_friend_msg_history(self, user_id: int, count: int = 20, message_seq: Optional[int] = None) -> dict:
        """获取私聊历史消息"""
        params = {"user_id": user_id, "count": count}
        if message_seq is not None:
            params["message_seq"] = message_seq
        result = await self._call("get_friend_msg_history", **params)
        data = result.get("data", {"messages": []})
        msgs = data.get("messages", []) if isinstance(data, dict) else []
        logger.info(f"[翻页] get_friend_msg_history user_id={user_id} count={count} message_seq={message_seq} → 返回{len(msgs)}条, retcode={result.get('retcode')}")
        if msgs:
            first = msgs[0]
            logger.info(f"[翻页] 首条: message_seq={first.get('message_seq')}, seq={first.get('seq')}, message_id={first.get('message_id')}, keys={list(first.keys())[:10]}")
        return data

    async def get_group_msg_history(self, group_id: int, count: int = 20, message_seq: Optional[int] = None) -> dict:
        """获取群聊历史消息"""
        params = {"group_id": group_id, "count": count}
        if message_seq is not None:
            params["message_seq"] = message_seq
        result = await self._call("get_group_msg_history", **params)
        data = result.get("data", {"messages": []})
        msgs = data.get("messages", []) if isinstance(data, dict) else []
        logger.info(f"[翻页] get_group_msg_history group_id={group_id} count={count} message_seq={message_seq} → 返回{len(msgs)}条, retcode={result.get('retcode')}")
        if msgs:
            first = msgs[0]
            logger.info(f"[翻页] 首条: message_seq={first.get('message_seq')}, seq={first.get('seq')}, message_id={first.get('message_id')}, keys={list(first.keys())[:10]}")
        return data

    # ========== 发送消息 ==========

    async def send_private_msg(self, user_id: int, message: list, group_id: Optional[int] = None) -> dict:
        """发送私聊消息，group_id用于临时会话（临时会话需指定来源群）"""
        params = {"user_id": user_id, "message": message}
        if group_id is not None:
            params["group_id"] = group_id
        return await self._call("send_private_msg", **params)

    async def send_group_msg(self, group_id: int, message: list) -> dict:
        """发送群消息"""
        return await self._call("send_group_msg", group_id=group_id, message=message)

    async def send_msg(self, message_type: str, **params) -> dict:
        """通用发送消息"""
        return await self._call("send_msg", message_type=message_type, **params)

    # ========== 撤回/回复 ==========

    async def delete_msg(self, message_id: int) -> dict:
        """撤回消息"""
        return await self._call("delete_msg", message_id=message_id)

    # ========== 群操作 ==========

    async def get_group_member_list(self, group_id: int) -> list:
        """获取群成员列表"""
        result = await self._call("get_group_member_list", group_id=group_id)
        return result.get("data", [])

    async def get_group_member_info(self, group_id: int, user_id: int) -> dict:
        """获取群成员信息"""
        result = await self._call("get_group_member_info", group_id=group_id, user_id=user_id)
        return result.get("data", {})

    # ========== 戳一戳 ==========

    async def send_poke(self, user_id: Optional[int] = None, group_id: Optional[int] = None) -> dict:
        """发送戳一戳（尝试多种API名称兼容不同NapCat版本）"""
        params = {}
        if user_id:
            params["user_id"] = user_id
        if group_id:
            params["group_id"] = group_id
        
        # 尝试1: send_poke（OneBot v11扩展标准）
        result = await self._call("send_poke", **params)
        if result.get("retcode") == 0:
            return result
        
        # 尝试2: group_poke / friend_poke（部分NapCat版本）
        if group_id:
            result2 = await self._call("group_poke", **params)
            if result2.get("retcode") == 0:
                return result2
        else:
            result2 = await self._call("friend_poke", **params)
            if result2.get("retcode") == 0:
                return result2
        
        # 全部失败，返回最后一次的结果
        logger.warning(f"戳一戳所有API均失败: user_id={user_id}, group_id={group_id}")
        return result

    # ========== 好友信息 ==========

    async def get_stranger_info(self, user_id: int) -> dict:
        """获取陌生人/好友信息"""
        result = await self._call("get_stranger_info", user_id=user_id)
        return result.get("data", {})

    async def get_group_info(self, group_id: int) -> dict:
        """获取群信息"""
        result = await self._call("get_group_info", group_id=group_id)
        return result.get("data", {})

    # ========== 图片/文件 ==========

    async def get_image(self, file: str) -> dict:
        """获取图片信息"""
        result = await self._call("get_image", file=file)
        return result.get("data", {})

    async def get_record(self, file: str, out_format: str = "mp3") -> dict:
        """获取语音信息"""
        result = await self._call("get_record", file=file, out_format=out_format)
        return result.get("data", {})

    async def get_file(self, file_id: str) -> dict:
        """获取文件信息"""
        return await self._call("get_file", file_id=file_id)

    # ========== 转发 ==========

    async def forward_friend_single_msg(self, user_id: int, message_id: int) -> dict:
        """转发单条消息给好友"""
        return await self._call("forward_friend_single_msg", user_id=user_id, message_id=message_id)

    async def forward_group_single_msg(self, group_id: int, message_id: int) -> dict:
        """转发单条消息到群"""
        return await self._call("forward_group_single_msg", group_id=group_id, message_id=message_id)

    async def send_group_forward_msg(self, group_id: int, messages: list) -> dict:
        """发送合并转发消息到群"""
        return await self._call("send_group_forward_msg", group_id=group_id, messages=messages)

    async def send_private_forward_msg(self, user_id: int, messages: list) -> dict:
        """发送合并转发消息给好友"""
        return await self._call("send_private_forward_msg", user_id=user_id, messages=messages)

    # ========== 合并转发 ==========

    async def get_forward_msg(self, message_id: str) -> dict:
        """获取合并转发消息内容"""
        result = await self._call("get_forward_msg", message_id=message_id)
        return result.get("data", {})

    # ========== 自定义表情 ==========

    async def fetch_custom_face(self, count: int = 48) -> list:
        """获取收藏的自定义表情列表（NapCat扩展API）"""
        result = await self._call("fetch_custom_face", count=count)
        return result.get("data", [])

    async def get_user_status(self, user_id: int) -> dict:
        """获取用户在线状态（NapCat扩展API nc_get_user_status）"""
        result = await self._call("nc_get_user_status", timeout=5, user_id=user_id)
        return result.get("data", {})

    async def get_group_notice(self, group_id: int) -> list:
        """获取群公告列表（NapCat扩展API _get_group_notice）"""
        result = await self._call("_get_group_notice", timeout=8, group_id=group_id)
        return result.get("data", [])
