"""
Chat Copilot - AI 服务模块
提供表达转译、意图解读、对话记忆等功能
支持 OpenAI 兼容接口（DeepSeek / OpenAI / 其他）
"""
import asyncio
import json
import logging
from logging.handlers import RotatingFileHandler
import re
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Optional
from zoneinfo import ZoneInfo

import shutil

import aiohttp

from knowledge import create_card, get_card, update_card, delete_card, list_cards, search_cards, clean_expired_cards, build_knowledge_index, get_cards_content_by_ids, get_card_identities

logger = logging.getLogger("ai_service")
_logs_dir = Path(__file__).parent / "logs"
_logs_dir.mkdir(parents=True, exist_ok=True)
_fh = RotatingFileHandler(
    _logs_dir / "ai_service.log",
    maxBytes=2 * 1024 * 1024,
    backupCount=3)
_fh.setFormatter(logging.Formatter('%(asctime)s [%(levelname)s] %(message)s'))
logger.addHandler(_fh)
logger.setLevel(logging.DEBUG)

# 缓存文件读写锁：防止 cache_message / replace_message_cache / _resolve_reply_texts 并发写冲突
_cache_lock = threading.Lock()

# ========== 配置 ==========
AI_CONFIG_FILE = Path(__file__).parent / "cache" / "ai_config.json"
AI_MEMORY_DIR = Path(__file__).parent / "cache" / "ai_memories"
AI_MEMORY_DIR.mkdir(parents=True, exist_ok=True)

# 记忆系统升级：全局用户记忆 + 消息缓存
USER_MEMORY_PATH = AI_MEMORY_DIR / "user.json"
APP_CACHE_FILE = Path(__file__).parent / "cache" / "app_cache.json"
MSG_CACHE_DIR = Path(__file__).parent / "cache" / "msg_cache"
MSG_CACHE_DIR.mkdir(parents=True, exist_ok=True)
IMAGE_CACHE_DIR = Path(__file__).parent / "cache" / "images"
IMAGE_CACHE_DIR.mkdir(parents=True, exist_ok=True)
IMAGE_CACHE_META_FILE = IMAGE_CACHE_DIR / "_meta.json"
AI_CTX_CACHE_DIR = Path(__file__).parent / "cache" / "ai_ctx_cache"
AI_CTX_CACHE_DIR.mkdir(parents=True, exist_ok=True)
DEBUG_LOG_DIR = Path(__file__).parent / "cache" / "debug"
DEBUG_LOG_DIR.mkdir(parents=True, exist_ok=True)
MEMORY_CONV_DEBUG_LOG = DEBUG_LOG_DIR / "memory-conv.jsonl"
CC_CHAT_DEBUG_LOG = DEBUG_LOG_DIR / "cc-chat.jsonl"
CC_SCAN_DEBUG_LOG = DEBUG_LOG_DIR / "cc-scan.jsonl"
SCAN_DEBUG_LOG = DEBUG_LOG_DIR / "scan.jsonl"
CC_CHAT_MEMORY_DEBUG_LOG = DEBUG_LOG_DIR / "memory-cc.jsonl"
AGENT_CHAT_MEMORY_DEBUG_LOG = DEBUG_LOG_DIR / "agent-chat-memory.jsonl"
MEMORY_AGENT_CHAT_DEBUG_LOG = DEBUG_LOG_DIR / "memory-agent-chat.jsonl"
DEBUG_LOG_FILES = {
    "memory-conv": MEMORY_CONV_DEBUG_LOG,
    "memory-cc": CC_CHAT_MEMORY_DEBUG_LOG,
    "assist": DEBUG_LOG_DIR / "assist.jsonl",
    "cc-chat": CC_CHAT_DEBUG_LOG,
    "cc-scan": CC_SCAN_DEBUG_LOG,
    "scan": SCAN_DEBUG_LOG,
}


def _ensure_cache_dirs():
    """确保 cache 子目录存在，兼容用户清空 cache 后继续运行。"""
    AI_CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    AI_MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    MSG_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    IMAGE_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    AI_CTX_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    DEBUG_LOG_DIR.mkdir(parents=True, exist_ok=True)

# All configurable keys that can be saved to config.json
CONFIG_KEYS = [
    "providers", "memory_scan_model", "assist_model", "memory_model", "cc_model", "system_prompt",
    "user_profile", "contact_profile", "language_sample",
    "priv_cache_max", "priv_upload_count", "priv_trigger_threshold", "priv_summary_count",
    "group_cache_max", "group_upload_count", "group_trigger_threshold", "group_summary_count",
    "cc_cache_max", "cc_upload_count", "cc_trigger_threshold", "cc_summary_count",
    "memory_read_contact_recent_count", "memory_read_cc_recent_count", "speech_samples_limit",
]

MEMORY_LOG_FILES = [
    MEMORY_CONV_DEBUG_LOG,
    CC_CHAT_MEMORY_DEBUG_LOG,
    AGENT_CHAT_MEMORY_DEBUG_LOG,
    MEMORY_AGENT_CHAT_DEBUG_LOG]
# ===== 三场景参数默认值：好友 / 群聊 / CC =====
# 每个场景 4 个参数：缓存上限 / 上下文上传数 / 记忆整理阈值 / 记忆整理上传数
PRIV_CACHE_MAX = 500
PRIV_UPLOAD_COUNT = 20
PRIV_TRIGGER = 40
PRIV_SUMMARY = 80

GROUP_CACHE_MAX = 500
GROUP_UPLOAD_COUNT = 20
GROUP_TRIGGER = 100
GROUP_SUMMARY = 200

AI_CACHE_MAX = 100
AI_UPLOAD_COUNT = 20
AI_TRIGGER = 20
AI_SUMMARY = 40

CC_CACHE_MAX = 500
CC_UPLOAD_COUNT = 50
CC_TRIGGER = 50
CC_SUMMARY = 100
MEMORY_READ_CONTACT_RECENT = 20
MEMORY_READ_CC_RECENT = 20

MSG_CACHE_THRESHOLD = 50  # 攒够多少条触发自动更新（旧常量保留兼容）


def _memory_log_path(source: str) -> Path:
    """根据 source 返回对应的记忆日志文件路径"""
    if source == "cc_chat":
        return CC_CHAT_MEMORY_DEBUG_LOG
    return MEMORY_CONV_DEBUG_LOG


def add_memory_debug_log(entry: dict):
    """追加一条记忆整理调试日志，按 source 路由到对应文件"""
    entry["_time"] = int(time.time())
    log_path = _memory_log_path(entry.get("source", ""))
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def get_last_consolidation_debug():
    """获取最近一条记忆整理调试日志（遍历两个文件）"""
    last = None
    for log_path in MEMORY_LOG_FILES:
        if not log_path.exists():
            continue
        with open(log_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        entry = json.loads(line)
                        if last is None or entry.get(
                                "_time",
                                0) > last.get(
                                "_time",
                                0):
                            last = entry
                    except BaseException:
                        pass
    return last


def get_memory_debug_logs(limit: int = 50, conv_key: str = ""):
    """读取最近的记忆整理调试日志（合并两个文件），可按 conv_key 过滤"""
    lines = []
    for log_path in MEMORY_LOG_FILES:
        if not log_path.exists():
            continue
        with open(log_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        entry = json.loads(line)
                        if not conv_key or entry.get("conv_key") == conv_key:
                            lines.append(entry)
                    except json.JSONDecodeError:
                        pass
    lines.sort(key=lambda x: x.get("_time", 0))
    return lines[-limit:]


def add_debug_log(log_type: str, entry: dict):
    """追加一条通用调试日志到对应类型的 jsonl 文件
    log_type: chat / assist
    """
    log_path = DEBUG_LOG_FILES.get(log_type)
    if not log_path:
        return
    entry["_time"] = int(time.time())
    entry["_type"] = log_type
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def get_debug_logs(log_type: str = "", limit: int = 50):
    """读取通用调试日志，可按类型过滤（chat/assist，不含 memory 类）"""
    result = []
    types = [log_type] if log_type else [
        k for k in DEBUG_LOG_FILES if k not in (
            "memory-conv", "memory-cc")]
    for t in types:
        log_path = DEBUG_LOG_FILES.get(t)
        if not log_path or not log_path.exists():
            continue
        with open(log_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        entry = json.loads(line)
                        entry.setdefault("_type", t)
                        result.append(entry)
                    except json.JSONDecodeError:
                        pass
    result.sort(key=lambda x: x.get("_time", 0), reverse=True)
    return result[:limit]


DEFAULT_PROVIDER = {
    "id": "default",
    "label": "DeepSeek",
    "provider": "deepseek",
    "api_key": "",
    "base_url": "https://api.deepseek.com/v1",
    "models": [
        {"id": "deepseek-v4-flash", "label": "DeepSeek V4 Flash"},
        {"id": "deepseek-v4-pro", "label": "DeepSeek V4 Pro"},
    ],
}

DEFAULT_CONFIG = {
    "providers": [],
    "memory_scan_model": "",
    "assist_model": "",
    "memory_model": "",
    "cc_model": "",
    "system_prompt": "你是 Chat Copilot 的 AI 助手，帮助用户更好地理解和表达。你的原则是「向导而非替代」——不是替用户说话，而是帮用户把想说的话说得更得体、更清楚。回复要简洁，直接给出结果，不要过度解释。",
    # 私聊参数
    "priv_cache_max": PRIV_CACHE_MAX,
    "priv_upload_count": PRIV_UPLOAD_COUNT,
    "priv_trigger_threshold": PRIV_TRIGGER,
    "priv_summary_count": PRIV_SUMMARY,
    # 群聊参数
    "group_cache_max": GROUP_CACHE_MAX,
    "group_upload_count": GROUP_UPLOAD_COUNT,
    "group_trigger_threshold": GROUP_TRIGGER,
    "group_summary_count": GROUP_SUMMARY,
    # CC参数
    "cc_cache_max": CC_CACHE_MAX,
    "cc_upload_count": CC_UPLOAD_COUNT,
    "cc_trigger_threshold": CC_TRIGGER,
    "cc_summary_count": CC_SUMMARY,
    # 记忆读取补充上下文
    "memory_read_contact_recent_count": MEMORY_READ_CONTACT_RECENT,
    "memory_read_cc_recent_count": MEMORY_READ_CC_RECENT,
    "speech_samples_limit": 20,

}

# 服务商 ID 计数器
_NEXT_PROVIDER_ID = 1

# 预设服务商定义（provider_type → {label, base_url, models}）
PROVIDERS = {
    "deepseek": {
        "label": "DeepSeek",
        "base_url": "https://api.deepseek.com/v1",
        "models": [
            {"id": "deepseek-v4-flash", "label": "DeepSeek V4 Flash"},
            {"id": "deepseek-v4-pro", "label": "DeepSeek V4 Pro"},
        ],
    },
    "openai": {
        "label": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "models": [
            {"id": "gpt-4o", "label": "GPT-4o"},
            {"id": "gpt-4o-mini", "label": "GPT-4o Mini"},
        ],
    },
    "custom": {
        "label": "自定义",
        "base_url": "",
        "models": [
            {"id": "custom", "label": "自定义模型"},
        ],
    },
}

# ========== 配置管理 ==========


# 旧 provider 名 → 新 provider_type 映射
_OLD_PROVIDER_MAP = {
    "deepseek-fast": "deepseek",
    "deepseek-pro": "deepseek",
    "openai": "openai",
}

# 旧模型 ID → 新模型 ID 映射
_OLD_MODEL_ID_MAP = {
    "deepseek-chat": "deepseek-v4-flash",
    "deepseek-reasoner": "deepseek-v4-pro",
}


def _first_available_model_ref(cfg: dict) -> str:
    """返回配置中的第一个可用 provider_id:model_id。"""
    for p in cfg.get("providers", []):
        models = p.get("models") or []
        if p.get("id") and models:
            return f"{p['id']}:{models[0]['id']}"
    return ""


def _migrate_config(old: dict) -> dict:
    """将旧版配置迁移为新版 providers 列表格式"""
    if "providers" in old:
        cfg = {**DEFAULT_CONFIG, **old}
        fallback = _first_available_model_ref(cfg) or old.get("general_model") or old.get("cc_model", "")
        old_general = old.get("general_model") or fallback
        old_cc = old.get("cc_model") or old_general
        cfg["memory_scan_model"] = old.get("memory_scan_model") or old_general
        cfg["assist_model"] = old.get("assist_model") or old_general
        cfg["memory_model"] = old.get("memory_model") or old_general
        cfg["cc_model"] = old.get("cc_model") or old_cc
        cfg.pop("general_model", None)
        return cfg

    def _keep_keys(cfg):
        for k in ["system_prompt", "priv_cache_max", "priv_upload_count",
                  "priv_trigger_threshold", "priv_summary_count",
                  "group_cache_max", "group_upload_count",
                  "group_trigger_threshold", "group_summary_count",
                  "cc_cache_max", "cc_upload_count",
                  "cc_trigger_threshold", "cc_summary_count",
                  "memory_read_contact_recent_count", "memory_read_cc_recent_count",
                  "speech_samples_limit",
                  "memory_scan_model", "assist_model", "memory_model", "cc_model"]:
            if k in old:
                cfg[k] = old[k]

    # 旧 models 列表格式 → 新版 providers
    if "models" in old:
        providers = []
        model_id_to_ref = {}
        seen = {}

        for m in old.get("models", []):
            old_provider = m.get("provider", "deepseek-fast")
            ptype = _OLD_PROVIDER_MAP.get(old_provider, "custom")
            api_key = m.get("api_key", "")
            key = (ptype, api_key)

            if key in seen:
                pid = seen[key]
            else:
                pdef = PROVIDERS.get(ptype, PROVIDERS["custom"])
                pid = f"p{_NEXT_PROVIDER_ID}"
                _NEXT_PROVIDER_ID += 1
                providers.append({
                    "id": pid,
                    "label": pdef["label"],
                    "provider": ptype,
                    "api_key": api_key,
                    "base_url": m.get("base_url") or pdef["base_url"],
                    "models": [dict(md) for md in pdef["models"]],
                })
                seen[key] = pid

            old_model = m.get("model", "")
            # 先尝试旧模型 ID 映射
            new_model_id = _OLD_MODEL_ID_MAP.get(old_model, old_model)
            pmodels = providers[-1]["models"]
            matched = next((pm for pm in pmodels if pm["id"] == new_model_id), None)
            if matched:
                model_id_to_ref[m["id"]] = f"{pid}:{matched['id']}"
            elif pmodels:
                model_id_to_ref[m["id"]] = f"{pid}:{pmodels[0]['id']}"

        gm = old.get("general_model", "default")
        cm = old.get("cc_model", "default")
        # 如果旧值直接是模型名（非 ID），也用映射转换
        gm_mapped = _OLD_MODEL_ID_MAP.get(gm, gm)
        cm_mapped = _OLD_MODEL_ID_MAP.get(cm, cm)
        cfg = {**DEFAULT_CONFIG}
        cfg["providers"] = providers
        general_ref = model_id_to_ref.get(gm) or model_id_to_ref.get(gm_mapped, "default:deepseek-v4-flash")
        cc_ref = model_id_to_ref.get(cm) or model_id_to_ref.get(cm_mapped, general_ref)
        cfg["memory_scan_model"] = general_ref
        cfg["assist_model"] = general_ref
        cfg["memory_model"] = general_ref
        cfg["cc_model"] = cc_ref
        _keep_keys(cfg)
        save_config(cfg)
        logger.info("[Config] 已从旧 models 格式迁移为 providers 格式")
        return cfg

    # 最旧格式：单 key
    provider = old.get("provider", "deepseek-fast")
    ptype = _OLD_PROVIDER_MAP.get(provider, "custom")
    pdef = PROVIDERS.get(ptype, PROVIDERS["custom"])
    cfg = {**DEFAULT_CONFIG}
    cfg["providers"] = [{
        "id": "default",
        "label": pdef["label"],
        "provider": ptype,
        "api_key": old.get("api_key", ""),
        "base_url": old.get("base_url") or pdef["base_url"],
        "models": [dict(md) for md in pdef["models"]],
    }]
    cfg["memory_scan_model"] = "default:deepseek-v4-flash"
    cfg["assist_model"] = "default:deepseek-v4-flash"
    cfg["memory_model"] = "default:deepseek-v4-flash"
    cfg["cc_model"] = "default:deepseek-v4-flash"
    _keep_keys(cfg)
    save_config(cfg)
    logger.info("[Config] 已从旧单 key 格式迁移为 providers 格式")
    return cfg


def load_config() -> dict:
    _ensure_cache_dirs()
    if AI_CONFIG_FILE.exists():
        try:
            saved = json.loads(AI_CONFIG_FILE.read_text(encoding="utf-8"))
            cfg = _migrate_config(saved)
            for k, v in DEFAULT_CONFIG.items():
                if k not in cfg:
                    cfg[k] = v
            return cfg
        except Exception:
            pass
    return {**DEFAULT_CONFIG}


def save_config(cfg: dict):
    AI_CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    AI_CONFIG_FILE.write_text(
        json.dumps(cfg, ensure_ascii=False, indent=2),
        encoding="utf-8")


# ========== 服务商管理 ==========

def _parse_model_ref(ref: str) -> tuple:
    """解析 provider_id:model_id 格式，返回 (pid, mid)"""
    if ":" in ref:
        parts = ref.split(":", 1)
        return parts[0], parts[1]
    return ref, ref


def get_model_config(model_ref: str, cfg: dict = None) -> dict:
    """根据 provider_id:model_id 获取模型配置"""
    if cfg is None:
        cfg = load_config()
    pid, mid = _parse_model_ref(model_ref)
    providers = cfg.get("providers", [])
    for p in providers:
        if p.get("id") == pid:
            return {
                "api_key": p["api_key"],
                "base_url": p["base_url"],
                "model": mid,
                "max_tokens": 8192,
                "temperature": 0.7,
            }
    for p in providers:
        if p.get("models"):
            return {
                "api_key": p["api_key"],
                "base_url": p["base_url"],
                "model": p["models"][0]["id"],
                "max_tokens": 8192,
                "temperature": 0.7,
            }
    raise ValueError("没有可用的服务商配置")


def _is_valid_model_ref(model_ref: str, cfg: dict) -> bool:
    if not model_ref:
        return False
    pid, mid = _parse_model_ref(model_ref)
    for p in cfg.get("providers", []):
        if p.get("id") == pid:
            return any(m.get("id") == mid for m in p.get("models", []))
    return False


def _resolve_feature_model(cfg: dict, key: str, fallback_keys: list = None) -> str:
    """解析指定功能模型，字段失效时回退到其他功能模型或第一个可用模型。"""
    fallback_keys = fallback_keys or []
    candidates = [cfg.get(key, "")]
    candidates.extend(cfg.get(k, "") for k in fallback_keys)
    # 兼容旧配置字段，只作为迁移兜底，不在设置页展示。
    candidates.append(cfg.get("general_model", ""))
    for ref in candidates:
        if _is_valid_model_ref(ref, cfg):
            return ref
    return _first_available_model_ref(cfg)


def _resolve_cc_model(cfg: dict, task_tag: str = "chat") -> str:
    """解析 CC 对话模型。task_tag 保留参数仅为兼容旧调用。"""
    return _resolve_feature_model(cfg, "cc_model", ["assist_model", "memory_model", "memory_scan_model"])


def add_provider(cfg: dict, provider_type: str, api_key: str,
                 base_url: str = "") -> dict:
    """添加服务商"""
    global _NEXT_PROVIDER_ID
    pdef = PROVIDERS.get(provider_type)
    if not pdef:
        raise ValueError(f"未知的服务商类型: {provider_type}")

    providers = cfg.get("providers", [])
    pid = f"p{_NEXT_PROVIDER_ID}"
    _NEXT_PROVIDER_ID += 1
    while any(p.get("id") == pid for p in providers):
        pid = f"p{_NEXT_PROVIDER_ID}"
        _NEXT_PROVIDER_ID += 1

    label = pdef["label"]
    same_count = sum(1 for p in providers if p.get("provider") == provider_type)
    if same_count > 0:
        label = f"{label} ({same_count + 1})"

    new_provider = {
        "id": pid,
        "label": label,
        "provider": provider_type,
        "api_key": api_key,
        "base_url": base_url or pdef["base_url"],
        "models": [dict(md) for md in pdef["models"]],
    }
    providers.append(new_provider)
    cfg["providers"] = providers

    # 首个服务商：自动设为四个功能模型的默认值
    first_model = new_provider["models"][0]["id"] if new_provider["models"] else ""
    if first_model:
        first_ref = f"{pid}:{first_model}"
        for key in ["memory_scan_model", "assist_model", "memory_model", "cc_model"]:
            if not cfg.get(key):
                cfg[key] = first_ref

    return cfg


def update_provider_key(cfg: dict, provider_id: str, api_key: str) -> dict:
    """更新服务商的 API Key"""
    providers = cfg.get("providers", [])
    for p in providers:
        if p.get("id") == provider_id:
            p["api_key"] = api_key
            cfg["providers"] = providers
            return cfg
    raise ValueError(f"服务商 {provider_id} 不存在")


def delete_provider(cfg: dict, provider_id: str) -> dict:
    """删除服务商"""
    providers = cfg.get("providers", [])
    new_providers = [p for p in providers if p.get("id") != provider_id]
    if len(new_providers) == len(providers):
        raise ValueError(f"服务商 {provider_id} 不存在")
    cfg["providers"] = new_providers

    fallback_ref = _first_available_model_ref({"providers": new_providers})
    for key in ["memory_scan_model", "assist_model", "memory_model", "cc_model"]:
        if _parse_model_ref(cfg.get(key, ""))[0] == provider_id:
            cfg[key] = fallback_ref
    cfg.pop("general_model", None)
    return cfg


# ========== 提示词模块 ==========
PROMPTS_DIR = Path(__file__).parent / "prompts"
_prompt_cache: dict = {}   # name -> {"name", "description", "template"}
_prompt_templates: dict = {}  # name -> raw template string
_prompt_system_cache: str = ""  # 基础 system prompt
_prompt_persona_cache: str = ""  # CC 人设 prompt
_prompt_files_signature: tuple = ()  # prompts/*.md 文件状态签名，用于热重载

# Token 计数（tiktoken 可选依赖）
_tokenizer = None


def _get_tokenizer():
    global _tokenizer
    if _tokenizer is None:
        try:
            import tiktoken
            _tokenizer = tiktoken.get_encoding("cl100k_base")
        except ImportError:
            return None
    return _tokenizer


def count_tokens(text: str) -> int:
    if not text:
        return 0
    enc = _get_tokenizer()
    if enc is None:
        return 0
    return len(enc.encode(text))


def _get_prompt_category(name: str) -> str:
    """按文件名前缀归类"""
    if name in ("system", "persona"):
        return "基础设定"
    if name.startswith("scan-") or name.endswith("-scan"):
        return "扫描/检索"
    if name.startswith("memory-"):
        return "记忆整理"
    return "对话功能"


def _get_prompt_files_signature() -> tuple:
    """返回提示词文件签名，便于直接编辑 md 后自动刷新缓存。"""
    try:
        return tuple(sorted(
            (p.name, p.stat().st_mtime_ns, p.stat().st_size)
            for p in PROMPTS_DIR.glob("*.md")
        ))
    except OSError:
        return ()


def ensure_prompts_loaded():
    """提示词为空或文件变化时重新加载，避免运行中继续使用旧 md。"""
    if not _prompt_templates or _get_prompt_files_signature() != _prompt_files_signature:
        load_prompts()


def load_prompts():
    """从 prompts/ 目录加载所有提示词文件（惰性加载，缓存结果）"""
    global _prompt_cache, _prompt_templates, _prompt_system_cache, _prompt_persona_cache, _prompt_files_signature

    _prompt_cache = {}
    _prompt_templates = {}
    _prompt_system_cache = ""
    _prompt_persona_cache = ""
    PROMPTS_DIR.mkdir(parents=True, exist_ok=True)

    # 加载每个 .md 文件
    for md_file in PROMPTS_DIR.glob("*.md"):
        name = md_file.stem  # "system", "intent" ...
        try:
            content = md_file.read_text(encoding="utf-8")
            # 解析：# 标题\n\n## 说明\n...\n\n## 提示词模板\n```\n...\n```
            lines = content.splitlines()
            title = lines[0].lstrip("# ").strip() if lines else name
            desc_lines = []
            in_template = False
            template_lines = []
            for line in lines[1:]:
                if line.startswith("## 说明"):
                    in_template = False
                    continue
                if line.startswith("## 提示词模板"):
                    in_template = True
                    continue
                if in_template:
                    if line.startswith("```"):
                        continue  # 跳过代码块标记
                    template_lines.append(line)
                else:
                    desc_lines.append(line.strip())

            template = "\n".join(template_lines).strip()
            full_text = content  # 完整文件内容用于 token 计数
            _prompt_templates[name] = template
            _prompt_cache[name] = {
                "name": name,
                "title": title,
                "description": "\n".join(
                    d for d in desc_lines if d).strip(),
                "template": template,
                "file": str(
                    md_file.relative_to(
                        Path(__file__).parent).as_posix()),
                "tokens": count_tokens(full_text),
                "category": _get_prompt_category(name),
            }
            if name == "system":
                _prompt_system_cache = template
            if name == "persona":
                _prompt_persona_cache = template
        except Exception as e:
            logger.warning(f"加载提示词文件失败 {md_file}: {e}")
    _prompt_files_signature = _get_prompt_files_signature()


def get_system_prompt(config: dict) -> str:
    """返回实际使用的系统提示词：优先用配置文件，fallback 到 prompts/system.md"""
    if config.get("system_prompt", "").strip():
        return config["system_prompt"].strip()
    if _prompt_system_cache:
        return _prompt_system_cache
    return DEFAULT_CONFIG["system_prompt"]


_last_prompt_titles = []  # 最近一次 build_system_msg 使用的提示词标题列表


def _resolve_includes(template: str) -> str:
    """解析 prompt 模板中的 {{include: path/to/file.md}} 标记，支持嵌套。"""
    PROMPTS_DIR = Path(__file__).parent / "prompts"
    pattern = r"\{\{include:\s*([^}]+)\}\}"

    def replacer(match):
        file_path = PROMPTS_DIR / match.group(1).strip()
        try:
            return file_path.read_text(encoding="utf-8")
        except FileNotFoundError:
            logger.warning(f"include 文件不存在: {file_path}")
            return f"[无法加载: {match.group(1).strip()}]"

    # 循环替换直到没有更多 include 标记，支持嵌套
    prev = None
    while prev != template:
        prev = template
        template = re.sub(pattern, replacer, template)
    return template


def build_system_msg(endpoint: str, config: dict, **kwargs) -> str:
    """根据 endpoint 构建完整的 system 消息内容"""
    global _last_prompt_titles

    ensure_prompts_loaded()

    # endpoint → 模板名映射
    template_map = {
        "cc-chat": "cc-chat",
        "memory/contact/private": "memory-contact",
        "memory/contact/group": "memory-contact",
        "memory/cc": "memory-cc",
        "scan/references": "scan-references",
        "assist": "assist",
    }
    name = template_map.get(endpoint, None)
    if not name or name not in _prompt_templates:
        _last_prompt_titles = []
        return get_system_prompt(config)

    template = _prompt_templates[name]
    # 解析 {{include: ...}} 标记
    includes = re.findall(r'\{\{include:\s*([^}]+)\}\}', template)
    template = _resolve_includes(template)

    # 收集实际使用的提示词标题（先检查占位符，再决定）
    titles = [name + ".md"] + [inc.replace("prompts/", "") for inc in includes]

    if "{{PERSONA}}" in template:
        titles.append("persona.md")
    if "{{SYSTEM_PROMPT}}" in template:
        titles.append("system.md")

    if "{{MEMORY_BASE}}" in template:
        titles.append("memory-base.md")

    _last_prompt_titles = titles

    # 从 system.md 和 persona.md 获取缓存内容
    system = _prompt_system_cache
    persona = _prompt_persona_cache

    # 替换占位符
    result = template.replace("{{SYSTEM_PROMPT}}", system)
    result = result.replace("{{PERSONA}}", persona)
    memory_base = _prompt_templates.get("memory-base", "")
    result = result.replace("{{MEMORY_BASE}}", memory_base)
    for k, v in kwargs.items():
        result = result.replace(f"{{{{{k}}}}}", str(v))

    # 再次解析 include，处理 {{CC_BASE}} 等占位符替换后引入的嵌套 include
    result = _resolve_includes(result)

    return result


def update_provider(
        provider: str,
        custom_base_url: str = "",
        custom_model: str = ""):
    cfg = load_config()
    cfg["provider"] = provider
    if provider in PROVIDERS and provider != "custom":
        cfg["base_url"] = PROVIDERS[provider]["base_url"]
        cfg["model"] = PROVIDERS[provider]["model"]
    else:
        cfg["base_url"] = custom_base_url
        cfg["model"] = custom_model
    save_config(cfg)
    return cfg


# ========== 提示词初始化 ==========
load_prompts()

# ========== 对话记忆管理 ==========
# ========== 记忆数据层（升级版）==========

# --- 默认结构 ---


def _default_user_memory() -> dict:
    return {
        "permanent": {
            "nicknames": "",
            "timezone": "Asia/Shanghai",
            "background": "",
            "goals": [],
            "preferences": [],
            "updated_by_user_at": 0,
        },
        "speech_samples": [],
    }


def _default_contact_memory() -> dict:
    return {
        "permanent": {
            "nicknames": "",
            "name": "",
            "timezone": "Asia/Shanghai",
            "relationship": "",
            "notes": "",
            "updated_by_user_at": 0,
        },
        "meta": {
            "message_count": 0,
            "messages_since_update": 0,
            "last_update_at": 0,
            "created_at": int(time.time()),
        },
    }


# --- 用户记忆（全局）---


def load_user_memory() -> dict:
    """加载全局用户记忆"""
    if USER_MEMORY_PATH.exists():
        try:
            data = json.loads(USER_MEMORY_PATH.read_text(encoding="utf-8"))
            legacy_dynamic = data.get("dynamic", {}) if isinstance(data.get("dynamic"), dict) else {}
            if "speech_samples" not in data and legacy_dynamic.get("speech_samples"):
                data["speech_samples"] = legacy_dynamic.get("speech_samples", [])
            data.pop("dynamic", None)
            # 确保各字段存在
            for key in _default_user_memory():
                data.setdefault(key, _default_user_memory()[key])
            return data
        except Exception:
            pass
    return _default_user_memory()


def save_user_memory(data: dict):
    """保存全局用户记忆"""
    AI_MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    legacy_dynamic = data.pop("dynamic", None)
    if "speech_samples" not in data and isinstance(legacy_dynamic, dict):
        data["speech_samples"] = legacy_dynamic.get("speech_samples", [])
    data.setdefault("speech_samples", [])
    cfg = load_config()
    sample_limit = max(5, min(100, int(cfg.get("speech_samples_limit", 20) or 20)))
    trimmed = []
    seen_texts = set()
    for sample in data.get("speech_samples", []):
        if not isinstance(sample, dict):
            continue
        text = str(sample.get("text", "")).strip()
        if not text or text in seen_texts:
            continue
        seen_texts.add(text)
        trimmed.append({**sample, "text": text})
    if len(trimmed) > sample_limit:
        trimmed = trimmed[-sample_limit:]
    data["speech_samples"] = trimmed
    USER_MEMORY_PATH.write_text(
        json.dumps(
            data,
            ensure_ascii=False,
            indent=2),
        encoding="utf-8")

# --- 联系人记忆（每个会话）---


def _memory_path(conv_key: str) -> Path:
    return AI_MEMORY_DIR / f"{conv_key}.json"


def load_memory(conv_key: str) -> dict:
    """加载联系人记忆（含 permanent / meta，兼容旧 dynamic 字段）"""
    p = _memory_path(conv_key)
    if p.exists():
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            return data
        except Exception:
            pass
    return _default_contact_memory()


def save_memory(conv_key: str, data: dict):
    """保存联系人记忆"""
    AI_MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    data.setdefault("meta", _default_contact_memory()["meta"])
    data["meta"]["last_update_at"] = int(time.time())
    _memory_path(conv_key).write_text(
        json.dumps(
            data,
            ensure_ascii=False,
            indent=2),
        encoding="utf-8")


def list_memories() -> list:
    """列出所有有记忆的会话（含用户记忆）"""
    result = []
    for p in AI_MEMORY_DIR.glob("*.json"):
        if p.name == "user.json":
            continue  # 用户记忆单独处理
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            permanent = data.get("permanent", {})
            meta = data.get("meta", {})
            result.append({
                "conv_key": p.stem,
                "name": permanent.get("name", ""),
                "nicknames": permanent.get("nicknames", ""),
                "relationship": permanent.get("relationship", ""),
                "summary": permanent.get("impression", "") or permanent.get("notes", ""),
                "updated_at": meta.get("last_update_at", 0),
            })
        except Exception:
            pass
    return sorted(result, key=lambda x: x["updated_at"], reverse=True)


def delete_memory(conv_key: str):
    """删除联系人记忆"""
    p = _memory_path(conv_key)
    if p.exists():
        p.unlink()

async def _memory_scan_cards(msgs_text: str, config: dict, conv_key: str = "") -> list:
    """记忆整理第一阶段：扫描卡片索引，返回需要读取的卡片 ID 列表。
    返回空列表表示无相关卡片或扫描失败。"""
    result = await _scan_references(
        task="记忆整理：判断后续整理需要读取哪些已有知识卡片。",
        context=f"## 对话消息\n{msgs_text[:2000]}",
        config=config,
        conv_key=conv_key or "__memory__",
        include_knowledge=True,
        include_contacts=False,
        log_type="memory",
        debug_source="memory_scan",
    )
    return result["cards_to_read"]


def _build_existing_cards_text(contact: str = None, card_ids: list = None) -> str:
    """构建已有知识卡片摘要文本，供 LLM 判断是否需要合并。
    card_ids: 可选，指定只加载这些 ID 的卡片；不传则加载全部。"""
    if card_ids is not None:
        # 两阶段模式：只加载指定卡片
        existing = []
        for cid in card_ids:
            full = get_card(cid)
            if full:
                existing.append(full)
    else:
        existing = list_cards(contact_filter=contact) if contact else list_cards()
    if not existing:
        return "暂无"
    lines = []
    for c in existing:
        title = c.get("title", "")
        cid = c.get("id", "")
        # 如果已有 content（从 get_card 直接获取），跳过二次加载
        content = c.get("content", "")
        if not content:
            full = get_card(cid) if cid else None
            content = full.get("content", "") if full else ""
        summary = content[:500].replace(
            "\n", " ") + ("..." if len(content) > 500 else "")
        tags = ",".join(c.get("tags", []))
        lines.append(f"- [{cid}] {title} [{tags}]：{summary}")
    return "\n".join(lines)


def _content_is_duplicate(old_content: str, new_content: str) -> bool:
    """检查新内容是否与已有内容高度重复（基于字符级相似度）。
    返回 True 表示重复，应跳过合并。"""
    if not new_content or not old_content:
        return False
    # 归一化：去掉空白差异
    old_norm = "".join(old_content.split())
    new_norm = "".join(new_content.split())
    if not old_norm or not new_norm:
        return False
    # 计算最长公共子序列占比
    shorter = min(len(old_norm), len(new_norm))
    if shorter == 0:
        return False
    # 简化的相似度：新内容中去掉已在旧内容中出现的字符块
    # 如果新内容 80% 以上是旧内容的子串，视为重复
    overlap = 0
    i = 0
    while i < len(new_norm):
        # 找从 i 开始的最长匹配子串
        best = 0
        for j in range(i + 1, len(new_norm) + 1):
            if new_norm[i:j] in old_norm:
                best = j - i
            else:
                break
        overlap += best
        i += max(best, 1)
    ratio = overlap / len(new_norm) if new_norm else 0
    return ratio > 0.8


_GENERIC_CARD_TOPIC_UNITS = {
    "相关", "信息", "内容", "背景", "状态", "事件", "讨论", "记录",
    "项目", "企划", "活动", "计划", "阶段", "成员", "团队", "联系人",
}


def _card_topic_units(*values) -> set:
    """提取宽泛主题特征，用于同一归属下的卡片自动合并兜底。"""
    text = " ".join(str(v or "") for v in values)
    units = set(re.findall(r"[a-z0-9]{2,}", text.lower()))
    for chunk in re.findall(r"[\u4e00-\u9fff]{2,}", text):
        if chunk not in _GENERIC_CARD_TOPIC_UNITS and len(chunk) <= 8:
            units.add(chunk)
        max_n = min(4, len(chunk))
        for n in range(2, max_n + 1):
            for i in range(0, len(chunk) - n + 1):
                unit = chunk[i:i + n]
                if unit not in _GENERIC_CARD_TOPIC_UNITS:
                    units.add(unit)
    return units


def _unit_coverage(left: set, right: set) -> float:
    if not left or not right:
        return 0.0
    return len(left & right) / max(1, min(len(left), len(right)))


def _full_card_for_merge(card: dict) -> dict:
    full = get_card(card.get("id", "")) if card.get("id") else None
    return full or card


def _find_related_existing_card(card: dict, existing: list) -> Optional[dict]:
    """当 AI 未指定 merge_with_existing 时，按宽泛主题寻找可合并卡片。"""
    title = card.get("title", "")
    new_tags = set(card.get("tags", []) or [])
    title_units = _card_topic_units(title)
    context_units = _card_topic_units(title, " ".join(new_tags), card.get("content", ""))
    best = None
    best_score = 0.0

    for old in existing:
        old_full = _full_card_for_merge(old)
        old_title = old_full.get("title", "")
        if not old_title or old_title == title:
            continue
        old_tags = set(old_full.get("tags", []) or [])
        old_title_units = _card_topic_units(old_title)
        old_context_units = _card_topic_units(
            old_title,
            " ".join(old_tags),
            (old_full.get("content", "") or "")[:800],
        )
        tag_overlap = len(new_tags & old_tags)
        title_score = _unit_coverage(title_units, old_title_units)
        context_score = _unit_coverage(context_units, old_context_units)

        score = max(title_score, context_score * 0.75) + min(tag_overlap, 2) * 0.08
        if title_score >= 0.35 and (tag_overlap or title_score >= 0.5):
            pass
        elif context_score >= 0.28 and tag_overlap:
            pass
        else:
            continue
        if score > best_score:
            best = old_full
            best_score = score
    return best


def _process_consolidation_cards(
        cards: list,
        contact: str = None,
        log_prefix: str = "consolidate"):
    """统一的卡片创建/合并逻辑：支持 merge_with_existing 指令 + 同名去重 + 内容去重
    返回操作摘要：{created: [标题], merged: [标题], skipped: [标题], errors: [标题]}"""
    result = {"created": [], "merged": [], "skipped": [], "errors": []}
    if not cards:
        return result
    existing = list_cards(contact_filter=contact) if contact else list_cards()
    existing_titles = {c["title"]: c for c in existing}
    for card in cards:
        # 优先处理 merge_with_existing：AI 主动标记应合并到已有卡片
        merge_target = card.get("merge_with_existing", "")
        if merge_target and merge_target in existing_titles:
            old = _full_card_for_merge(existing_titles[merge_target])
            new_content = card.get("content", "")
            new_tags = card.get("tags", [])
            old_tags = old.get("tags", [])
            merged_tags = list(dict.fromkeys(old_tags + new_tags))
            # 内容去重：如果新内容与已有内容相似度 > 80%，跳过
            if _content_is_duplicate(old.get("content", ""), new_content):
                logger.info(f"[{log_prefix}] skipped duplicate: {merge_target}")
                result["skipped"].append(merge_target)
                # 仍更新标签
                if set(new_tags) - set(old_tags):
                    update_card(old["id"], tags=merged_tags)
                continue
            merged = old.get("content", "") + "\n\n---\n\n" + \
                new_content if new_content else old.get("content", "")
            update_card(
                old["id"],
                content=merged,
                tags=merged_tags)
            logger.info(
                f"[{log_prefix}] merged into existing card: {merge_target}")
            result["merged"].append(merge_target)
            continue

        title = card.get("title", "")
        if not title:
            continue
        try:
            if title in existing_titles:
                old = _full_card_for_merge(existing_titles[title])
                new_content = card.get("content", "")
                new_tags = card.get("tags", [])
                old_tags = old.get("tags", [])
                merged_tags = list(dict.fromkeys(old_tags + new_tags))
                if _content_is_duplicate(old.get("content", ""), new_content):
                    logger.info(f"[{log_prefix}] skipped duplicate: {title}")
                    result["skipped"].append(title)
                    if set(new_tags) - set(old_tags):
                        update_card(old["id"], tags=merged_tags)
                    continue
                merged = old.get("content", "") + "\n\n---\n\n" + \
                    new_content if new_content else old.get("content", "")
                update_card(old["id"], content=merged, tags=merged_tags)
                logger.info(f"[{log_prefix}] merged card: {title}")
                result["merged"].append(title)
            else:
                related = _find_related_existing_card(card, existing)
                if related:
                    new_content = card.get("content", "")
                    new_tags = card.get("tags", [])
                    old_tags = related.get("tags", [])
                    merged_tags = list(dict.fromkeys(old_tags + new_tags))
                    related_title = related.get("title", "")
                    if _content_is_duplicate(related.get("content", ""), new_content):
                        logger.info(f"[{log_prefix}] skipped related duplicate: {title} -> {related_title}")
                        result["skipped"].append(related_title)
                        if set(new_tags) - set(old_tags):
                            update_card(related["id"], tags=merged_tags)
                        continue
                    merged = related.get("content", "") + "\n\n---\n\n" + \
                        new_content if new_content else related.get("content", "")
                    update_card(related["id"], content=merged, tags=merged_tags)
                    logger.info(f"[{log_prefix}] auto merged related card: {title} -> {related_title}")
                    result["merged"].append(related_title)
                    continue
                create_card(
                    title=title,
                    content=card.get("content", ""),
                    tags=card.get("tags", []),
                    permanent=card.get("permanent", False),
                    contact=contact,
                )
                result["created"].append(title)
        except Exception as e:
            logger.warning(f"[{log_prefix}] card failed: {e}")
            result["errors"].append(title)
    return result


# --- 消息缓存（触发自动更新用）---

def _cache_path(conv_key: str) -> Path:
    return MSG_CACHE_DIR / f"{conv_key}.json"


def cleanup_orphaned_image_cache():
    """删除不再被消息缓存引用的聊天图片缓存。头像缓存使用独立目录，不在这里清理。"""
    try:
        meta = {}
        if IMAGE_CACHE_META_FILE.exists():
            meta = json.loads(IMAGE_CACHE_META_FILE.read_text(encoding="utf-8"))
        live_message_ids = set()
        for cache_file in MSG_CACHE_DIR.glob("*.json"):
            try:
                messages = json.loads(cache_file.read_text(encoding="utf-8"))
            except Exception:
                continue
            for msg in messages:
                mid = msg.get("message_id")
                if mid is not None:
                    live_message_ids.add(str(mid))

        changed = False
        now = int(time.time())
        for filename, info in list(meta.items()):
            path = IMAGE_CACHE_DIR / filename
            mid = str(info.get("message_id", "") or "")
            # 没有关联消息的旧缓存保留 7 天，避免卡片封面等非消息图片无限增长。
            if mid:
                should_delete = mid not in live_message_ids
            else:
                should_delete = now - int(info.get("ts", 0) or 0) > 7 * 86400
            if should_delete:
                try:
                    if path.exists():
                        path.unlink()
                except Exception:
                    pass
                meta.pop(filename, None)
                changed = True
        if changed:
            IMAGE_CACHE_META_FILE.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        tracked_files = set(meta.keys())
        for path in IMAGE_CACHE_DIR.iterdir():
            if not path.is_file() or path.name == IMAGE_CACHE_META_FILE.name or path.name in tracked_files:
                continue
            try:
                if now - int(path.stat().st_mtime) > 7 * 86400:
                    path.unlink()
            except Exception:
                pass
    except Exception:
        pass


def cache_message(conv_key: str, msg: dict):
    """缓存一条消息。msg: {sender_id, sender_name, text, time, type}"""
    import logging as _logmod
    _l = _logmod.getLogger("chat_copilot")
    with _cache_lock:
        cache = []
        p = _cache_path(conv_key)
        if p.exists():
            try:
                cache = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                pass

        msg_id = msg.get("message_id")
        cache_ids = [str(m.get("message_id", "")) for m in cache]
        _l.info(f"[cache-msg] ENTER conv={conv_key} msg_id={msg_id} text={msg.get('text', '')[:60]} "
                f"time={msg.get('time')} cache_len={len(cache)} cache_ids={cache_ids[-5:]}")

        # 去重1：如果缓存已有相同 message_id 则跳过
        if msg_id is not None:
            for m in cache:
                if str(m.get("message_id")) == str(msg_id):
                    _l.info(f"[cache-msg] DEDUP1 msg_id={msg_id} 已存在，跳过")
                    return len(cache)
        cache.append(msg)
        _l.info(f"[cache-msg] APPEND msg_id={msg_id} new_len={len(cache)}")
        # 从配置读取上限（按会话类型）
        cfg = load_config()
        max_msgs = cfg.get(
            "group_cache_max",
            GROUP_CACHE_MAX) if conv_key.startswith("group_") else cfg.get(
            "priv_cache_max",
            PRIV_CACHE_MAX)
        if len(cache) > max_msgs + 10:
            cache = cache[-max_msgs:]
        p.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        cleanup_orphaned_image_cache()
        return len(cache)


def replace_message_cache(conv_key: str, messages: list):
    """合并去重：按 message_id 合并，并用新同步结果刷新消息状态。"""
    import logging
    _logger = logging.getLogger("chat_copilot")
    with _cache_lock:
        old_cache = get_message_cache(conv_key)

        # 旧缓存只按 message_id 去重；重复文本在 QQ 中是正常行为，不能用内容合并。
        # 注意：统一转为字符串，避免前端 string vs 后端 int 类型不匹配
        id_index = {}  # message_id_str → cache index
        for i, m in enumerate(old_cache):
            mid = m.get("message_id")
            if mid is not None:
                id_index[str(mid)] = i

        merged = list(old_cache)
        updated_by_id = 0
        appended = 0
        for m in messages:
            mid = m.get("message_id")
            if mid is not None and str(mid) in id_index:
                idx = id_index[str(mid)]
                old_item = merged[idx]
                merged_item = {**old_item, **m}
                if old_item.get("consolidated") is True and m.get("consolidated") is False:
                    merged_item["consolidated"] = True
                merged[idx] = merged_item
                updated_by_id += 1
                continue
            merged.append(m)
            if mid is not None:
                id_index[str(mid)] = len(merged) - 1
            appended += 1

        old_ids = [str(m.get("message_id", "")) for m in old_cache]
        new_ids = [str(m.get("message_id", "")) for m in messages]
        _logger.info(f"[replace-cache] conv={conv_key} old={len(old_cache)} new={len(messages)} "
                     f"update_id={updated_by_id} append={appended} merged={len(merged)} "
                     f"old_ids={old_ids[-5:]} new_ids={new_ids[-5:]}")

        # 按 time 升序排列
        merged.sort(key=lambda x: x.get("time", 0))

        cfg = load_config()
        max_msgs = cfg.get(
            "group_cache_max",
            GROUP_CACHE_MAX) if conv_key.startswith("group_") else cfg.get(
            "priv_cache_max",
            PRIV_CACHE_MAX)
        if len(merged) > max_msgs:
            merged = merged[-max_msgs:]
        p = _cache_path(conv_key)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(merged, ensure_ascii=False), encoding="utf-8")
        cleanup_orphaned_image_cache()


def get_message_cache(conv_key: str) -> list:
    """读取消息缓存"""
    p = _cache_path(conv_key)
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            pass
    return []


def clear_message_cache(conv_key: str):
    """清空消息缓存"""
    with _cache_lock:
        p = _cache_path(conv_key)
        if p.exists():
            p.unlink()
        cleanup_orphaned_image_cache()


def save_message_cache(conv_key: str, cache: list):
    """保存消息缓存（带锁）"""
    with _cache_lock:
        p = _cache_path(conv_key)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        cleanup_orphaned_image_cache()


def get_cc_context() -> list:
    """读取 CC 对话缓存，用于弥补用户记忆整理延迟。"""
    p = AI_CTX_CACHE_DIR / "cc_chat.json"
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            pass
    return []


def clear_cc_context_cache():
    """清空后端 CC 对话缓存，避免清空前端上下文后仍被其他 AI 功能读取。"""
    p = AI_CTX_CACHE_DIR / "cc_chat.json"
    if p.exists():
        p.unlink()


def sync_cc_context_cache(history: list):
    """用前端 CC 历史覆盖后端上下文缓存，用于撤回后保持两端一致。"""
    if not history:
        clear_cc_context_cache()
        return
    cfg = load_config()
    cache_max = cfg.get("cc_cache_max", CC_CACHE_MAX)
    synced = []
    now = int(time.time())
    for msg in history[-cache_max:]:
        text = (msg.get("content") or msg.get("text") or "").strip()
        if not text:
            continue
        synced.append({
            "role": msg.get("role") or "user",
            "text": text,
            "time": msg.get("time") or now,
            "consolidated": bool(msg.get("consolidated", False)),
        })
    p = AI_CTX_CACHE_DIR / "cc_chat.json"
    if not synced:
        clear_cc_context_cache()
        return
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(synced, ensure_ascii=False), encoding="utf-8")


def append_cc_context(messages: list):
    """追加 CC 对话缓存，按 cc_cache_max 截断。"""
    if not messages:
        return
    cfg = load_config()
    cache_max = cfg.get("cc_cache_max", CC_CACHE_MAX)
    cache = get_cc_context()
    now = int(time.time())
    for msg in messages:
        text = (msg.get("content") or msg.get("text") or "").strip()
        if not text:
            continue
        cache.append({
            "role": msg.get("role") or "user",
            "text": text,
            "time": msg.get("time") or now,
            "consolidated": False,
        })
    if len(cache) > cache_max:
        cache = cache[-cache_max:]
    p = AI_CTX_CACHE_DIR / "cc_chat.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")


def _build_cc_recent_context_block(max_msgs: int = None) -> str:
    cfg = load_config()
    if max_msgs is None:
        max_msgs = cfg.get("memory_read_cc_recent_count", MEMORY_READ_CC_RECENT)
    if not max_msgs:
        return ""
    msgs = get_cc_context()[-max_msgs:]
    if not msgs:
        return ""
    lines = []
    for m in msgs:
        role = "用户" if m.get("role") == "user" else "CC"
        t = m.get("time", 0)
        time_str = time.strftime("%m-%d %H:%M", time.localtime(t)) if t else ""
        lines.append(f"[{time_str}] {role}: {m.get('text', '')}")
    return f"【最近和 CC 的对话（{len(lines)}条）】\n" + "\n".join(lines)


def _build_qq_context_block(conv_key: str, max_msgs: int = None) -> str:
    """构建 QQ 上下文文本块（指定会话的最近消息）。max_msgs 为 None 时从配置读取 priv_upload_count"""
    if not conv_key:
        return ""
    if max_msgs is None:
        cfg = load_config()
        max_msgs = cfg.get("priv_upload_count", PRIV_UPLOAD_COUNT)
    msgs = get_message_cache(conv_key)
    if not msgs:
        return ""
    recent = [m for m in msgs if not m.get("is_recalled") and (m.get("text") or m.get("raw_message"))][-max_msgs:]
    lines = []
    for m in recent:
        sender_id = str(m.get("sender_id", "") or "")
        sender_name = m.get("sender_name", "") or sender_id or "?"
        sender = "我" if sender_id == "me" or sender_name == "我" else sender_name
        if sender_id and sender_id != "me" and sender_id not in sender:
            sender = f"{sender} ({sender_id})"
        t = m.get("time", 0)
        time_str = time.strftime("%m/%d %H:%M", time.localtime(t)) if t else "??/?? ??:??"
        text = m.get("text", "")
        if text:
            lines.append(f"[{time_str}] {sender}: {text}")
    if not lines:
        return ""
    return "【QQ 会话上下文 - " + conv_key + "】\n" + "\n".join(lines)


def update_message_in_cache(conv_key: str, msg_id, updater) -> bool:
    """原子读-改-写：读取缓存，用 updater(cache) 修改，写回。返回是否找到并更新了目标消息。
    updater 签名: (cache: list) -> bool （返回是否成功修改）"""
    with _cache_lock:
        cache = []
        p = _cache_path(conv_key)
        if p.exists():
            try:
                cache = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                pass
        result = updater(cache)
        if result:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(
                json.dumps(
                    cache,
                    ensure_ascii=False),
                encoding="utf-8")
        return result


def mark_message_recalled_in_cache(conv_key: str, msg_id) -> bool:
    """将缓存消息标记为已撤回并清空文本，避免后续进入会话记忆上下文。"""
    target_id = str(msg_id)
    def updater(cache: list) -> bool:
        for msg in cache:
            if str(msg.get("message_id", "")) == target_id:
                msg["is_recalled"] = True
                msg["text"] = ""
                msg["raw_message"] = ""
                msg["segments"] = []
                msg["consolidated"] = True
                return True
        return False
    return update_message_in_cache(conv_key, msg_id, updater)


def get_cache_count(conv_key: str) -> int:
    """获取缓存条数"""
    return len(get_message_cache(conv_key))


def get_unconsolidated_count(conv_key: str) -> int:
    """获取未整理的消息条数"""
    cache = get_message_cache(conv_key)
    return sum(1 for m in cache if not m.get("is_recalled") and not m.get("consolidated"))

# --- 自动记忆更新 ---


async def auto_update_memory(conv_key: str):
    """记忆整理：从最早的未整理消息到最新消息（含中间已整理），全量传入LLM整理知识卡片和语言样本
    触发时机由前端控制（退出会话/打开记忆卡片），不再由消息缓存阈值自动触发
    """
    cache = get_message_cache(conv_key)
    total_cached = len(cache)
    # 找到第一条未整理消息的位置
    first_unconsolidated_idx = None
    unconsolidated_count = 0
    for i, m in enumerate(cache):
        if m.get("is_recalled"):
            continue
        if not m.get("consolidated"):
            unconsolidated_count += 1
            if first_unconsolidated_idx is None:
                first_unconsolidated_idx = i
    if first_unconsolidated_idx is None:
        first_unconsolidated_idx = max(0, total_cached - 1)

    cfg = load_config()
    conv_type = "private" if conv_key.startswith("private_") else "group"
    summary_count = cfg.get(
        "group_summary_count",
        GROUP_SUMMARY) if conv_type == "group" else cfg.get(
        "priv_summary_count",
        PRIV_SUMMARY)
    if unconsolidated_count:
        window_start = first_unconsolidated_idx or 0
        window_end = total_cached
    else:
        window_end = total_cached
        window_start = max(0, window_end - summary_count)
    msgs_for_llm = [m for m in cache[window_start:window_end] if not m.get("is_recalled") and (m.get("text") or m.get("raw_message"))]

    # 诊断日志：记录缓存状态
    logger.info(f"[记忆诊断] conv={conv_key} total_cached={total_cached} unconsolidated={unconsolidated_count} "
                f"first_unconsolidated_idx={first_unconsolidated_idx} summary_count={summary_count} "
                f"window={window_start}:{window_end} msgs_for_llm_count={len(msgs_for_llm)}")

    # 加载当前记忆
    memory = load_memory(conv_key)
    user_mem = load_user_memory()

    # 构造提示词
    config = load_config()
    # 根据会话类型选择对应的提示词模板
    endpoint = "memory/contact/private" if conv_type == "private" else "memory/contact/group"
    system_msg = build_system_msg(
        endpoint,
        config,
        CONTACT_KIND="群聊" if conv_type == "group" else "联系人")
    _conv_prompt_titles = list(_last_prompt_titles)  # 保存 Phase 2 的提示词标题，避免被 Phase 1 覆盖

    # 构建输入：已有记忆 + 全量消息（最早未整理到最新）
    existing_perm = memory.get("permanent", {})
    # 联系人基础信息
    perm_parts = []
    if existing_perm.get("name"):
        perm_parts.append(f"姓名：{existing_perm['name']}")
    if existing_perm.get("nicknames"):
        perm_parts.append(f"常用称呼：{existing_perm['nicknames']}")
    if existing_perm.get("relationship"):
        perm_parts.append(f"关系：{existing_perm['relationship']}")
    if existing_perm.get("notes"):
        perm_parts.append(f"备注：{existing_perm['notes']}")
    if existing_perm.get("description"):
        perm_parts.append(f"描述：{existing_perm['description']}")
    if existing_perm.get("goal"):
        perm_parts.append(f"目标：{existing_perm['goal']}")
    # 群聊专用字段
    if existing_perm.get("intro"):
        perm_parts.append(f"简介：{existing_perm['intro']}")
    if existing_perm.get("positioning"):
        perm_parts.append(f"定位：{existing_perm['positioning']}")
    existing_perm_text = "；".join(perm_parts) if perm_parts else "暂无"

    # 用户当前记忆
    user_perm = user_mem.get("permanent", {})
    user_current = ""
    if user_perm.get("nicknames") or user_perm.get("name"):
        nick = user_perm.get("nicknames", "") or user_perm.get("name", "")
        user_current = f"用户：{nick}，{user_perm.get('background', '')}。"

    messages_text = "\n".join(f"[{time.strftime('%m-%d %H:%M',
                                                time.localtime(m.get('time',
                                                                     0))) if m.get('time') else '??-?? ??:??'}] {m.get('sender_name',
                                                                                                                       m.get('sender_id',
                                                                                                                             m.get('sender',
                                                                                                                                   '?'))).replace('me',
                                                                                                                                                  '我')}: {m.get('text',
                                                                                                                                                                '')}" for m in msgs_for_llm)

    # === 第一阶段：扫描需要读取的外部引用 ===
    memory_label = "群聊" if conv_type == "group" else "联系人"
    memory_summary = (
        f"{memory_label}：{existing_perm_text}\n"
        f"用户：{user_current}"
    )
    cards_to_read = []
    memory_model = _resolve_feature_model(config, "memory_model", ["memory_scan_model", "assist_model", "cc_model"])
    try:
        scan_result = await _scan_references(
            task="记忆整理：根据已有记忆摘要和最近消息，判断整理阶段需要读取哪些知识卡片。",
            context=f"## 已有记忆摘要\n{memory_summary}\n\n## 最近 {len(msgs_for_llm)} 条消息\n{messages_text}",
            config=config,
            conv_key=conv_key,
            include_knowledge=True,
            include_contacts=False,
            log_type="memory",
            debug_source="memory_scan",
        )
        cards_to_read = scan_result["cards_to_read"]

        # 加载 Phase 1 指定的卡片
        if cards_to_read:
            existing_cards_text = _build_existing_cards_text(contact=conv_key, card_ids=cards_to_read)
        else:
            existing_cards_text = _build_existing_cards_text(contact=conv_key)
        user_existing_cards_text = _build_existing_cards_text(contact="user")
    except Exception as e:
        logger.warning(f"[Phase1 Scan] 扫描失败 [{conv_key}]: {e}")
        cards_to_read = []
        existing_cards_text = _build_existing_cards_text(contact=conv_key)
        user_existing_cards_text = _build_existing_cards_text(contact="user")
        add_memory_debug_log({
            "conv_key": conv_key,
            "status": "error",
            "source": "memory_scan",
            "error": str(e),
            "messages_count": len(msgs_for_llm),
        })

    user_prompt = (
        f"## 已有联系人记忆\n"
        f"- 基础信息：{existing_perm_text}\n"
        f"## 用户当前记忆\n"
        f"- {user_current}\n"
        f"## 已有联系人/群聊知识卡片\n{existing_cards_text}\n\n"
        f"## 已有用户知识卡片\n{user_existing_cards_text}\n\n"
        f"## 最近 {len(msgs_for_llm)} 条消息\n{messages_text}\n\n"
        f"请根据以上信息，输出 JSON 更新联系人/群聊知识卡片、用户知识卡片和用户语言样本。"
    )

    messages = [
        {"role": "system", "content": system_msg},
        {"role": "user", "content": user_prompt},
    ]

    result_text = ""
    llm_ok = False
    try:
        # 记忆整理需要更大的 max_tokens，防止 JSON 截断
        mem_config = {**config, "max_tokens": 4096}
        async for chunk in _call_llm(messages, stream=False, config=mem_config, model_id=memory_model):
            result_text += chunk
        llm_ok = True
    except Exception as e:
        logger.warning(f"记忆自动更新失败 [{conv_key}]: {e}")
        add_memory_debug_log({"conv_key": conv_key,
                              "status": "error",
                              "source": "conversation",
                              "error": str(e),
                              "messages_count": len(msgs_for_llm)})
        return None

    try:
        # 解析 AI 返回的 JSON
        json_str = result_text.strip()
        if "```json" in json_str:
            json_str = json_str.split("```json")[1].split("```")[0].strip()
        elif "```" in json_str:
            json_str = json_str.split("```")[1].split("```")[0].strip()
        update = json.loads(json_str)

        # 如果 AI 返回了用户记忆更新，也保存
        user_update = update.get("user_memory")
        if user_update and isinstance(user_update, dict):
            user_mem_updated = False
            # 合并语言样本：只按原文去重，数量由提示词和用户管理控制。
            if "speech_samples" in user_update and isinstance(
                    user_update["speech_samples"], list):
                new_samples = user_update["speech_samples"]
                existing = user_mem.get("speech_samples", [])
                merged = list(existing)
                existing_texts = {s.get("text", "") for s in merged if isinstance(s, dict)}
                for ns in new_samples:
                    if not isinstance(ns, dict):
                        continue
                    text = ns.get("text", "")
                    if text and text not in existing_texts:
                        merged.append(ns)
                        existing_texts.add(text)
                user_mem["speech_samples"] = merged
                user_mem_updated = True
            if user_mem_updated:
                save_user_memory(user_mem)

        # 处理知识卡片
        card_results = _process_consolidation_cards(
            update.get("contact_cards", []),
            contact=conv_key,
            log_prefix="consolidate_contact")
        user_card_results = _process_consolidation_cards(
            update.get("user_cards", []),
            contact="user",
            log_prefix="consolidate_user")

        memory["meta"]["message_count"] = memory["meta"].get(
            "message_count", 0) + len(msgs_for_llm)
        memory["meta"]["messages_since_update"] = 0
        save_memory(conv_key, memory)

        # 标记已整理：只标记本次传给 LLM 的消息窗口
        for m in cache[window_start:window_end]:
            if not m.get("consolidated"):
                m["consolidated"] = True
        save_message_cache(conv_key, cache)

        # 构建上下文摘要
        msg_times = [m.get("time", 0) for m in msgs_for_llm if m.get("time")]
        time_range = ""
        if msg_times:
            time_range = f"{time.strftime('%m-%d %H:%M', time.localtime(min(msg_times)))} ~ {time.strftime('%m-%d %H:%M', time.localtime(max(msg_times)))}"

        # 记录整理日志
        debug_entry = {
            "conv_key": conv_key,
            "status": "ok",
            "source": "conversation",
            "messages_count": len(msgs_for_llm),
            "system_prompt": system_msg,
            "user_prompt": user_prompt,
            "messages": messages,
            "prompt_titles": _conv_prompt_titles,
            "response": result_text,
            "parsed_keys": list(
                update.keys()) if isinstance(
                update,
                dict) else [],
            "usage": getattr(
                _call_llm,
                '_last_usage',
                None),
            "model": memory_model,
            "context": {
                "existing_memory": {
                    "perm": existing_perm_text[:80] if existing_perm_text else "暂无",
                    "cards": len(existing_cards_text.split("\n")) if existing_cards_text != "暂无" else 0,
                },
                "user_memory": {
                    "cards": len(user_existing_cards_text.split("\n")) if user_existing_cards_text != "暂无" else 0,
                },
                "time_range": time_range,
            },
            "card_results": card_results,
            "user_card_results": user_card_results,
        }
        add_memory_debug_log(debug_entry)

        return memory
    except (json.JSONDecodeError, Exception) as e:
        logger.warning(
            f"记忆更新解析失败 [{conv_key}]: {e} - raw: {result_text[:200]}")
        add_memory_debug_log({"conv_key": conv_key,
                              "status": "parse_error",
                              "source": "conversation",
                              "error": str(e),
                              "raw": result_text[:500]})
        return None


# ========== AI 错误分类 ==========

class AIError(Exception):
    """结构化 AI 错误"""
    def __init__(self, error_code: str, user_message: str, raw_error: str = ""):
        super().__init__(user_message)
        self.error_code = error_code      # missing_api_key | invalid_api_key | no_quota | network | unknown
        self.user_message = user_message  # 用户可读的中文指引
        self.raw_error = raw_error        # 原始 API 错误（调试用）


def _parse_error_body(body: str) -> dict:
    """尝试从 API 错误响应中提取 JSON"""
    try:
        return json.loads(body)
    except (json.JSONDecodeError, TypeError):
        return {}


def _classify_http_error(status: int, body: str) -> tuple:
    """根据 HTTP 状态码和响应体分类错误。
    返回 (error_code, user_message)
    """
    # 401: 认证失败（所有服务商通用）
    if status == 401:
        return ("invalid_api_key", "API Key 无效或已过期")

    # 402: DeepSeek 余额不足
    if status == 402:
        return ("no_quota", "API 额度不足，请前往服务商充值")

    # 429: 频率限制或额度不足（OpenAI 两者都用 429）
    if status == 429:
        data = _parse_error_body(body)
        error_obj = data.get("error", {})
        combined = ""
        if isinstance(error_obj, dict):
            combined = f"{(error_obj.get('type') or '').lower()} {(error_obj.get('message') or '').lower()}"
        if "insufficient_quota" in combined:
            return ("no_quota", "API 额度不足，请前往服务商充值")
        if "rate_limit" in combined:
            return ("rate_limit", "API 请求太频繁，请稍后重试")
        return ("rate_limit", "API 请求太频繁，请稍后重试")

    data = _parse_error_body(body)

    # 检查 error 字段（OpenAI 格式 + DeepSeek 格式）
    error_obj = data.get("error", {})
    if isinstance(error_obj, dict):
        error_type = (error_obj.get("type") or "").lower()
        error_msg = (error_obj.get("message") or "").lower()
        combined = f"{error_type} {error_msg}"

        # 额度相关（DeepSeek: "insufficient_balance" / OpenAI: "insufficient_quota"）
        if any(kw in combined for kw in ["insufficient_balance", "insufficient_quota",
                                          "quota_exceeded", "billing",
                                          "超出额度", "余额不足", "欠费"]):
            return ("no_quota", "API 额度不足，请前往服务商充值")

        # API Key 相关
        if any(kw in combined for kw in ["invalid_api_key", "invalid key",
                                          "authentication", "unauthorized",
                                          "incorrect api key", "invalid x-api-key"]):
            return ("invalid_api_key", "API Key 无效或已过期")

    # 检查 message 字段（部分服务商返回顶层的 message）
    msg = (data.get("message") or "").lower()
    if msg:
        if any(kw in msg for kw in ["insufficient balance", "insufficient_balance",
                                     "not enough quota", "quota exceeded"]):
            return ("no_quota", "API 额度不足，请前往服务商充值")
        if any(kw in msg for kw in ["invalid api key", "authentication failed",
                                     "invalid token", "unauthorized"]):
            return ("invalid_api_key", "API Key 无效或已过期")

    # 400: DeepSeek 余额不足也走 400
    if status == 400 and ("insufficient_balance" in str(data).lower()
                          or "insufficient balance" in body.lower()):
        return ("no_quota", "API 额度不足，请前往服务商充值")

    # 网络/服务端错误
    if status >= 500 or status == 0:
        return ("network", f"AI 服务暂时不可用（HTTP {status}），请稍后重试")

    return ("unknown", f"AI 调用失败（{status}）: {body[:80]}")


def get_provider_recharge_url(provider_type: str) -> str:
    """返回各服务商的充值/控制台链接"""
    urls = {
        "deepseek": "https://platform.deepseek.com/top_up",
        "openai": "https://platform.openai.com/settings/organization/billing",
    }
    return urls.get(provider_type, "")


def _get_provider_type_from_config(config: dict, model_id: str = None) -> str:
    """从配置中获取当前使用的 provider_type"""
    if model_id:
        pid = model_id.split(":")[0] if ":" in model_id else model_id
        cfg = load_config()
        for p in cfg.get("providers", []):
            if p.get("id") == pid:
                return p.get("provider", "unknown")
    if "providers" in config:
        gm = _resolve_feature_model(config, "assist_model", ["memory_scan_model", "memory_model", "cc_model"])
        pid = gm.split(":")[0] if ":" in gm else "default"
        for p in config["providers"]:
            if p.get("id") == pid:
                return p.get("provider", "unknown")
    return "unknown"


def classify_ai_error(error_text: str, status_code: int = 0,
                       provider_type: str = "unknown") -> AIError:
    """分类 AI 错误，返回结构化 AIError"""
    error_code, user_message = _classify_http_error(status_code, error_text)

    # 附加上下文指引
    if error_code == "no_quota":
        recharge_url = get_provider_recharge_url(provider_type)
        if recharge_url:
            user_message += f"。充值链接：{recharge_url}"
        else:
            user_message += "。请前往服务商官网充值"

    return AIError(error_code, user_message, error_text)


# ========== AI 核心调用 ==========
def _log_ai_completion(log_type: str, messages: list, response_text: str):
    """记录一次完整的 AI 调用（请求+响应）到对应的调试日志文件"""
    log_file = DEBUG_LOG_FILES.get(log_type)
    if not log_file:
        return

    # 从 messages 中分离 system 和 user prompt
    system_prompt = ""
    user_content = ""
    if messages:
        if messages[0]["role"] == "system":
            system_prompt = messages[0]["content"]
            user_content = messages[-1]["content"] if len(messages) > 1 and messages[-1]["role"] == "user" else ""
        else:
            user_content = messages[0]["content"]

    entry = {
        "_time": int(time.time()),
        "type": "completion",
        "system_prompt": system_prompt,
        "user_content": user_content,
        "response": response_text
    }
    try:
        with open(log_file, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except Exception as e:
        logger.error(f"[_log_ai_completion] 写入调试日志失败: {e}")


async def _call_llm(messages: list, stream: bool = False, config: dict = None,
                    model_id: str = None):
    """
    统一的 LLM 调用接口，作为异步生成器。
    - stream=True: 产生多个块 (chunks)
    - stream=False: 产生单个块 (the full response)
    """
    if stream:
        async for chunk in _call_llm_stream(messages, config, model_id):
            yield chunk
    else:
        full_response = await _call_llm_once(messages, config, model_id)
        yield full_response

# ========== AI 功能 ==========

def build_memory_block(
        conv_key: str = "",
        skip_recent_messages: bool = False,
        include_project_context: bool = True,
        include_cc_recent: bool = False,
        include_contact_recent: bool = False,
        include_speech_samples: bool = True) -> str:
    """构建结构化记忆上下文块，包含用户记忆和联系人记忆。"""
    context_parts = []

    def _format_timezone(tz_name: str) -> str:
        """显示 IANA 时区名，同时追加当前 UTC 偏移。"""
        if not tz_name:
            return ""
        fallback_offsets = {
            "Pacific/Kwajalein": "-12:00",
            "Pacific/Midway": "-11:00",
            "Pacific/Honolulu": "-10:00",
            "America/Anchorage": "-09:00",
            "America/Los_Angeles": "-08:00",
            "America/Denver": "-07:00",
            "America/Chicago": "-06:00",
            "America/New_York": "-05:00",
            "America/Halifax": "-04:00",
            "America/Sao_Paulo": "-03:00",
            "Atlantic/South_Georgia": "-02:00",
            "Atlantic/Azores": "-01:00",
            "Europe/London": "+00:00",
            "Europe/Paris": "+01:00",
            "Europe/Athens": "+02:00",
            "Europe/Moscow": "+03:00",
            "Asia/Dubai": "+04:00",
            "Asia/Karachi": "+05:00",
            "Asia/Kolkata": "+05:30",
            "Asia/Dhaka": "+06:00",
            "Asia/Bangkok": "+07:00",
            "Asia/Shanghai": "+08:00",
            "Asia/Tokyo": "+09:00",
            "Australia/Sydney": "+10:00",
            "Pacific/Guadalcanal": "+11:00",
            "Pacific/Auckland": "+12:00",
            "Pacific/Apia": "+13:00",
        }
        try:
            now = datetime.now(ZoneInfo(tz_name))
            offset = now.strftime("%z")
            if len(offset) == 5:
                offset = f"{offset[:3]}:{offset[3:]}"
            return f"{tz_name} (UTC{offset})" if offset else tz_name
        except Exception:
            offset = fallback_offsets.get(tz_name)
            return f"{tz_name} (UTC{offset})" if offset else tz_name

    def _format_local_time(tz_name: str) -> str:
        """显示当前当地时间，帮助模型判断节奏。"""
        if not tz_name:
            return ""
        try:
            now = datetime.now(ZoneInfo(tz_name))
            hour = now.hour
            if 0 <= hour < 6:
                period = "凌晨"
            elif hour < 9:
                period = "早晨"
            elif hour < 12:
                period = "上午"
            elif hour < 14:
                period = "中午"
            elif hour < 18:
                period = "下午"
            elif hour < 22:
                period = "晚上"
            else:
                period = "深夜"
            return f"{now.strftime('%Y-%m-%d %H:%M')}（{period}）"
        except Exception:
            return ""

    # 1. 用户全局记忆
    user_mem = load_user_memory()
    user_perm = user_mem.get("permanent", {})
    if user_perm.get("nicknames") or user_perm.get("name"):
        nick = user_perm.get("nicknames", "") or user_perm.get("name", "")
        context_parts.append(
            f"【用户档案】{nick}，"
            f"背景：{user_perm.get('background', '')}，"
            f"目标：{'，'.join(user_perm.get('goals', []))}"
        )
    if user_perm.get("preferences"):
        context_parts.append(f"【用户偏好】{'，'.join(user_perm['preferences'])}")
    if user_perm.get("timezone"):
        context_parts.append(f"【用户时区】{_format_timezone(user_perm['timezone'])}")
        current_user_local_time = _format_local_time(user_perm["timezone"])
        if current_user_local_time:
            context_parts.append(f"【当前用户当地时间】{current_user_local_time}")
    # 语言样本只在需要代用户拟写文本时注入，CC 自身对话不使用。
    speech_samples = user_mem.get("speech_samples", [])
    if include_speech_samples and speech_samples:
        sample_lines = []
        for s in speech_samples:
            tags = s.get("tags") or s.get("context_tags") or []
            tags_text = " ".join(f"#{tag}" for tag in tags if tag)
            extra = f" {tags_text}" if tags_text else ""
            sample_lines.append(f"- 「{s.get('text', '')}」{extra}")
        context_parts.append(
            f"【用户语言样本】以下是用户本人近期在不同场合的说话原文，仅用于生成用户可直接发送的文本：\n" +
            "\n".join(sample_lines))

    if include_cc_recent:
        cc_recent_block = _build_cc_recent_context_block()
        if cc_recent_block:
            context_parts.append(cc_recent_block)

    # 2. 联系人记忆（当前会话）
    if conv_key:
        memory = load_memory(conv_key)
        perm = memory.get("permanent", {})
        # 联系人信息
        contact_parts = []
        if perm.get("name"):
            contact_parts.append(f"姓名：{perm['name']}")
        if perm.get("nicknames"):
            contact_parts.append(f"常用称呼：{perm['nicknames']}")
        if perm.get("relationship"):
            contact_parts.append(f"关系：{perm['relationship']}")
        if perm.get("notes"):
            contact_parts.append(f"备注：{perm['notes']}")
        if perm.get("timezone"):
            contact_parts.append(f"时区：{_format_timezone(perm['timezone'])}")
        if contact_parts:
            context_parts.append("【关于对方】" + "；".join(contact_parts))

        # 3. 最近消息上下文（取自缓存）
        if include_contact_recent:
            cfg = load_config()
            ctx_count = cfg.get("memory_read_contact_recent_count", MEMORY_READ_CONTACT_RECENT)
            recent_block = _build_qq_context_block(conv_key, ctx_count)
            if recent_block:
                context_parts.append(recent_block)

        if not skip_recent_messages:
            cfg = load_config()
            ctx_count = cfg.get("memory_read_contact_recent_count", MEMORY_READ_CONTACT_RECENT)
            cached = get_message_cache(conv_key)
            if cached:
                recent = cached[-ctx_count:]
                msg_lines = []
                for m in recent:
                    sn = m.get("sender_name", m.get("sender_id", "?"))
                    txt = m.get("text", "")
                    t = m.get("time", 0)
                    time_str = time.strftime(
                        "%m-%d %H:%M", time.localtime(t)) if t else ""
                    msg_lines.append(f"[{time_str}] {sn}: {txt}" if sn !=
                                     "我" and sn != "me" else f"[{time_str}] 我: {txt}")
                context_parts.append(
                    f"【最近消息（{
                        len(recent)}条）】\n" +
                    "\n".join(msg_lines))

    return "\n\n".join(context_parts) if context_parts else ""


async def _collect_from_generator(generator):
    """从异步生成器中收集所有块并拼接成字符串"""
    result = ""
    async for chunk in generator:
        result += chunk
    return result


def _clean_json_text(text: str) -> str:
    """清理 AI 返回的 JSON 文本，兼容 ```json 包裹。"""
    text = (text or "").strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    return text.strip()


def _normalize_reference_scan_response(data: dict) -> dict:
    """标准化统一扫描结果。"""
    if not isinstance(data, dict):
        return {"cards_to_read": [], "contacts_to_read": []}
    cards = data.get("cards_to_read") or data.get("card_ids") or data.get("cards") or []
    contacts = data.get("contacts_to_read") or data.get("contact_names") or data.get("contacts") or []
    cards = [str(x).strip() for x in cards if str(x).strip().startswith("k")] if isinstance(cards, list) else []
    contacts = [str(x).strip() for x in contacts if str(x).strip().startswith(("private_", "group_"))] if isinstance(contacts, list) else []
    return {
        "cards_to_read": list(dict.fromkeys(cards)),
        "contacts_to_read": list(dict.fromkeys(contacts)),
    }


def _strip_index_heading(text: str, heading: str) -> str:
    """去掉索引内容自带的一级标题，避免嵌入扫描提示词时重复标题。"""
    if not text:
        return ""
    pattern = rf"^\s*##\s*{re.escape(heading)}\s*\n+"
    return re.sub(pattern, "", text.strip(), count=1)


async def _scan_references(
        task: str,
        context: str,
        config: dict,
        conv_key: str = "",
        include_knowledge: bool = True,
        include_contacts: bool = False,
        model_id: str = None,
        log_type: str = "memory",
        debug_source: str = "reference_scan") -> dict:
    """统一扫描知识卡片和联系人记忆引用。"""
    knowledge_index = ""
    if include_knowledge:
        try:
            from knowledge import build_knowledge_index
            knowledge_index = _strip_index_heading(build_knowledge_index(), "知识卡片索引")
        except Exception as e:
            logger.warning(f"[Reference Scan] 知识卡片索引构建失败: {e}")
    contact_index = _strip_index_heading(build_contact_identity_index(), "联系人索引") if include_contacts else ""
    if not knowledge_index and not contact_index:
        return {"cards_to_read": [], "contacts_to_read": []}

    scan_prompt = build_system_msg(
        "scan/references",
        config,
        SCAN_TASK=task,
        SCAN_CONTEXT=context,
        KNOWLEDGE_INDEX=knowledge_index or "（无）",
        CONTACT_INDEX=contact_index or "（无）",
    )
    scan_messages = [
        {"role": "system", "content": scan_prompt},
        {"role": "user", "content": "请根据系统提示词中的任务、上下文和索引，严格输出 JSON。"},
    ]
    scan_model = model_id or _resolve_feature_model(config, "memory_scan_model", ["assist_model", "memory_model", "cc_model"])
    scan_result = ""
    try:
        async for chunk in _call_llm(scan_messages, stream=False, config=config, model_id=scan_model):
            scan_result += chunk
        parsed = json.loads(_clean_json_text(scan_result))
        normalized = _normalize_reference_scan_response(parsed)
        debug_entry = {
            "conv_key": conv_key or "__scan__",
            "status": "ok",
            "source": debug_source,
            "system_prompt": scan_prompt,
            "user_prompt": scan_messages[-1]["content"],
            "messages": scan_messages,
            "prompt_titles": list(_last_prompt_titles),
            "response": scan_result,
            "parsed_keys": list(normalized.keys()),
            "usage": getattr(_call_llm, '_last_usage', None),
            "model": scan_model,
            "context": {
                "task": task,
                "knowledge_index_size": len(knowledge_index),
                "contact_index_size": len(contact_index),
                "cards_to_read": normalized["cards_to_read"],
                "contacts_to_read": normalized["contacts_to_read"],
            },
        }
        add_debug_log("scan", {"endpoint": "/api/ai/scan-references", "body": {"conv_key": conv_key, "source": debug_source}, "_debug": debug_entry, "response": scan_result})
        return normalized
    except Exception as e:
        logger.warning(f"[Reference Scan] 扫描失败 [{debug_source}]: {e}")
        if log_type == "memory":
            add_memory_debug_log({"conv_key": conv_key or "__scan__", "status": "error", "source": debug_source, "error": str(e)})
        return {"cards_to_read": [], "contacts_to_read": []}


def _normalize_assist_response(data: dict) -> dict:
    """把模型可能返回的近义字段标准化为前端期望字段。"""
    if not isinstance(data, dict):
        return {"analysis": "", "interpretation": "", "suggestions": []}
    if not data.get("analysis") and data.get("interpretation"):
        data["analysis"] = data.get("interpretation")
    if not data.get("interpretation") and data.get("analysis"):
        data["interpretation"] = data.get("analysis")

    suggestions_value = data.get("suggestions")
    if isinstance(suggestions_value, str):
        suggestion_text = suggestions_value.strip()
    elif not suggestions_value and data.get("suggestion"):
        suggestion_text = str(data.get("suggestion") or "").strip()
    elif isinstance(suggestions_value, list) and len(suggestions_value) == 1:
        suggestion_text = str(suggestions_value[0] or "").strip()
    else:
        suggestion_text = ""

    if suggestion_text:
        split_items = [
            item.strip()
            for item in re.split(r"(?:^|\n)\s*\d+[\.、]\s*", suggestion_text)
            if item.strip()
        ]
        data["suggestions"] = split_items if len(split_items) > 1 else [suggestion_text]

    data.setdefault("analysis", "")
    data.setdefault("interpretation", "")
    data.setdefault("suggestions", [])
    return data


async def conversation_assist(
        input_text: str = "",
        conv_key: str = "",
        context: str = ""):
    """对话辅助（理解+表达合并）：分析对话并给出回复建议
    (重构为多重调用)
    1. scan/references: 分析对话，选择知识卡片和联系人记忆
    2. assist: 结合引用内容，生成最终建议
    """
    config = load_config()
    model_choice = _resolve_feature_model(config, "assist_model", ["memory_scan_model", "cc_model", "memory_model"])
    _last_prompt_titles.clear()

    # a. 截取最近消息作为上下文
    cfg = load_config()
    summary_count = cfg.get("priv_summary_count", 10)
    context_lines = context.split('\n')
    truncated_context = "\n".join(context_lines[-summary_count:])
    logger.info(f"[assist] 上下文已截取。原始长度: {len(context_lines)}行, 截取后: {len(truncated_context.split('\n'))}行 (summary_count={summary_count})")

    # ========== 1. 记忆扫描 ==========
    cards_to_read = []
    contacts_to_read = []
    try:
        scan_result = await _scan_references(
            task="沟通辅助：根据当前 QQ 对话和用户输入，判断生成回复建议前需要读取哪些知识卡片和联系人记忆。",
            context=f"## 最近对话\n{truncated_context}\n\n## 用户输入框\n{input_text or '（空）'}",
            config=config,
            conv_key=conv_key,
            include_knowledge=True,
            include_contacts=True,
            model_id=model_choice,
            log_type="assist",
            debug_source="assist_scan",
        )
        cards_to_read = scan_result["cards_to_read"]
        contacts_to_read = scan_result["contacts_to_read"]
        if conv_key:
            contacts_to_read = [c for c in contacts_to_read if c != conv_key]
        logger.info(f"[reference-scan] 沟通辅助读取卡片: {cards_to_read}, 联系人: {contacts_to_read}")

    except Exception as e:
        logger.error(f"[reference-scan] 沟通辅助扫描失败: {e}", exc_info=True)
        cards_to_read = []
        contacts_to_read = []

    # ========== 2. 生成建议 ==========
    try:
        cards_content = get_cards_content_by_ids(cards_to_read) if cards_to_read else ""
        assist_memory_block = build_memory_block(
            conv_key,
            skip_recent_messages=True,
            include_project_context=False,
            include_cc_recent=False)
        if cards_content:
            assist_memory_block = (
                (assist_memory_block + "\n\n") if assist_memory_block else ""
            ) + "【相关知识卡片】\n" + cards_content
        if contacts_to_read:
            contact_blocks = []
            for contact_id in contacts_to_read:
                block = _load_contact_memory_block(contact_id)
                if block:
                    contact_blocks.append(f"【相关联系人记忆 - {contact_id}】\n{block}")
            if contact_blocks:
                assist_memory_block = (
                    (assist_memory_block + "\n\n") if assist_memory_block else ""
                ) + "\n\n".join(contact_blocks)
        
        # 构建最终的 system_msg
        final_system_msg = build_system_msg(
            "assist",
            config,
            # conv_key=conv_key,  # 移除此行，避免用户记忆覆盖assist.md模板
            input_text=input_text,
            RECENT_MESSAGES=truncated_context,
            MEMORY_BLOCK=assist_memory_block,
            KNOWLEDGE_CONTEXT=cards_content
        )
        final_prompt_titles = list(_last_prompt_titles)

        final_user_content = f"## 最近对话\n\n{truncated_context}\n\n"
        if input_text.strip():
            final_user_content += f"用户输入框已有文字：「{input_text}」\n请分析当前对话，并严格按照系统指令要求的JSON格式返回围绕已有文字的分析结果和建议。"
        else:
            final_user_content += "请分析当前对话，并严格按照系统指令要求的JSON格式返回分析结果和建议。"

        final_messages = [
            {"role": "system", "content": final_system_msg},
            {"role": "user", "content": final_user_content}
        ]

        logger.info(f"[assist-gen] 准备生成建议。system_msg长度: {len(final_system_msg)}, user_content长度: {len(final_user_content)}")

        response_raw = ""
        async for chunk in _call_llm(final_messages, stream=False, model_id=model_choice, config=config):
            response_raw += chunk

        add_debug_log("assist", {
            "endpoint": "/api/ai/assist",
            "body": {"input_text": input_text, "conv_key": conv_key, "context": context},
            "_debug": {
                "model": model_choice,
                "system_prompt": final_system_msg,
                "user_prompt": final_user_content,
                "messages": final_messages,
                "prompt_titles": final_prompt_titles,
                "memory_block": assist_memory_block,
                "loaded_card_ids": cards_to_read,
                "loaded_contact_ids": contacts_to_read,
                "card_contents": cards_content,
            },
            "response": response_raw,
        })
        response_raw = _clean_json_text(response_raw)
        
        # 尝试直接解析
        parsed_response = _normalize_assist_response(json.loads(response_raw))
        return json.dumps(parsed_response, ensure_ascii=False)

    except json.JSONDecodeError:
        logger.warning(f"[assist] AI响应不是有效的JSON，尝试后备解析: {response_raw}")
        # Fallback: treat the raw response as a list of suggestions if it looks like a list
        suggestions = [s.strip() for s in re.split(r'\d+\.\s*', response_raw) if s.strip()]
        if suggestions:
            return json.dumps({"suggestions": suggestions, "analysis": "AI未能返回标准格式，已尝试解析。", "interpretation": "AI未能返回标准格式，已尝试解析。"}, ensure_ascii=False)
        else:
            return json.dumps({"suggestions": [], "analysis": response_raw, "interpretation": response_raw}, ensure_ascii=False)
    except Exception as e:
        logger.error(f"[assist] 生成建议时发生未知错误: {e}", exc_info=True)
        return json.dumps({"suggestions": [], "analysis": f"调用AI时出错: {e}", "interpretation": f"调用AI时出错: {e}"}, ensure_ascii=False)


async def update_conversation_memory(conv_key: str, recent_messages: list):
    """手动刷新：根据最近消息整理知识卡片和语言样本
    recent_messages: [{sender, text, time}, ...]
    """
    # 复用 auto_update_memory 逻辑，但强制使用传入的消息
    cache = get_message_cache(conv_key)
    # 合并消息：缓存中的 + 传入的
    all_msgs = recent_messages + cache
    # 临时写入缓存再触发更新
    for m in all_msgs:
        cache_message(conv_key, m)
    return await auto_update_memory(conv_key)


def _any_name_in_keyword(search_texts: list, kw_lower: str) -> bool:
    """检查记忆中的名称片段是否出现在关键词中（反向匹配）
    例如：记忆有"汉斯, 汉斯猫"，关键词"还记得汉斯猫" → True
    """
    import re
    for text in search_texts:
        # 按分隔符拆成独立名称片段
        fragments = re.split(r'[,，、\s/]+', text)
        for frag in fragments:
            frag = frag.strip().lower()
            if frag and len(frag) >= 2 and frag in kw_lower:
                return True
    return False


def _search_contacts_by_keywords(keywords: list) -> list:
    """根据关键词从所有联系人/群聊记忆中匹配，返回匹配到的记忆摘要列表
    关键词可以是昵称、备注名、群名等
    返回: [{"conv_key": str, "name": str, "type": "private"|"group", "match_keyword": str}, ...]
    """
    if not keywords:
        return []
    results = []
    seen = set()
    for p in AI_MEMORY_DIR.glob("*.json"):
        if p.name == "user.json":
            continue
        conv_key = p.stem
        try:
            mem = json.loads(p.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, IOError):
            continue
        perm = mem.get("permanent", {})
        # 收集可匹配的文本
        search_texts = []
        nicknames = perm.get("nicknames", "")
        if nicknames:
            search_texts.append(nicknames)
        if perm.get("name"):
            search_texts.append(perm["name"])
        if perm.get("group_about"):
            search_texts.append(perm["group_about"])

        combined = " ".join(search_texts).lower()
        for kw in keywords:
            kw_lower = kw.lower()
            # 双向匹配：关键词在记忆中出现 OR 记忆中的名称片段在关键词中出现
            if kw_lower in combined or _any_name_in_keyword(
                    search_texts, kw_lower):
                conv_type = "group" if "group_about" in perm else "private"
                name = perm.get(
                    "nicknames",
                    "") or perm.get(
                    "name",
                    "") or conv_key
                key = f"{conv_key}:{kw_lower}"
                if key not in seen:
                    seen.add(key)
                    results.append({
                        "conv_key": conv_key,
                        "name": name.split(",")[0].strip(),
                        "type": conv_type,
                        "match_keyword": kw,
                    })
    return results


def _build_matched_memory_block(
        matched_contacts: list,
        conv_key: str = "",
        skip_recent: bool = True) -> str:
    """根据匹配到的联系人列表构建记忆块，不含当前会话和用户记忆（由调用方拼接）"""
    if not matched_contacts:
        return ""
    parts = []
    for mc in matched_contacts[:10]:  # 最多10个
        ck = mc["conv_key"]
        memory = load_memory(ck)
        perm = memory.get("permanent", {})
        label = "群聊" if mc["type"] == "group" else "联系人"

        lines = [f"【{label}：{mc['name']}】"]
        contact_parts = []
        if perm.get("nicknames"):
            contact_parts.append(f"称呼：{perm['nicknames']}")
        if perm.get("relationship"):
            contact_parts.append(f"关系：{perm['relationship']}")
        if perm.get("impression"):
            contact_parts.append(f"印象：{perm['impression']}")
        if perm.get("group_about"):
            contact_parts.append(f"简介：{perm['group_about']}")
        if contact_parts:
            lines.append("；".join(contact_parts))

        parts.append("\n".join(lines))

    return "\n\n".join(parts)


def _extract_keywords(text: str) -> list:
    """从用户消息中提取可能的人名/群名关键词
    简单策略：按标点/空格分词，取2-6字的连续中文字段
    """
    import re
    # 提取连续中文
    words = re.findall(r'[\u4e00-\u9fff]{2,6}', text)
    # 去重保序
    seen = set()
    result = []
    for w in words:
        if w not in seen:
            seen.add(w)
            result.append(w)
    return result


async def _do_cc_scan(user_message: str, task_tag: str, config: dict,
                      include_knowledge: bool = True,
                      model_id: str = None) -> dict:
    """执行 CC 第一遍扫描，返回 {files: [...], card_ids: [...], contact_names: [...]}"""
    result = {"files": [], "card_ids": [], "contact_names": []}
    try:
        scan_result = await _scan_references(
            task="CC 对话：根据用户消息，判断回复前需要读取哪些知识卡片和联系人记忆。",
            context=f"## 用户消息\n{user_message}",
            config=config,
            conv_key="__cc_chat__",
            include_knowledge=include_knowledge,
            include_contacts=True,
            model_id=model_id,
            log_type="cc-scan",
            debug_source="cc_scan",
        )
        result["card_ids"] = scan_result["cards_to_read"]
        result["contact_names"] = scan_result["contacts_to_read"]
        logger.info(
            f"[CC Scan] 卡片: {len(result['card_ids'])} 张, 联系人: {len(result['contact_names'])} 个")
    except Exception as e:
        logger.warning(f"[CC Scan] 扫描失败: {e}，回退到无文件/卡片模式")

    return result


def _load_contact_memory_block(contact_name: str) -> str:
    """根据联系人名称，从 ai_memories 中加载基础信息，返回格式化文本块。
    联系人名称需匹配 permanent.name 或 permanent.nicknames 中的任一值。"""
    if not contact_name or contact_name == "user":
        return ""
    if contact_name.startswith(("private_", "group_")):
        memory = load_memory(contact_name)
        perm = memory.get("permanent", {})
        lines = [f"### 📇 联系人记忆：{contact_name}"]
        parts = []
        if perm.get("name"):
            parts.append(f"姓名：{perm['name']}")
        if perm.get("nicknames"):
            parts.append(f"称呼：{perm['nicknames']}")
        if perm.get("relationship"):
            parts.append(f"关系：{perm['relationship']}")
        if perm.get("notes"):
            parts.append(f"备注：{perm['notes']}")
        if perm.get("timezone"):
            parts.append(f"时区：{perm['timezone']}")
        if parts:
            lines.append("；".join(parts))
        recent_block = _build_qq_context_block(contact_name, load_config().get("memory_read_contact_recent_count", MEMORY_READ_CONTACT_RECENT))
        if recent_block:
            lines.append(recent_block)
        return "\n".join(lines) + "\n\n" if len(lines) > 1 else ""
    for p in AI_MEMORY_DIR.glob("*.json"):
        if p.name == "user.json":
            continue
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            perm = data.get("permanent", {})
            name = (perm.get("name") or "").strip()
            nicknames = (perm.get("nicknames") or "").strip()
            all_names = [n.strip() for n in (name + "," + nicknames).split(",") if n.strip()]
            if contact_name not in all_names:
                continue
            lines = [f"### 📇 联系人记忆：{contact_name}"]
            parts = []
            if perm.get("nicknames"):
                parts.append(f"称呼：{perm['nicknames']}")
            if perm.get("relationship"):
                parts.append(f"关系：{perm['relationship']}")
            if perm.get("notes"):
                parts.append(f"备注：{perm['notes']}")
            if perm.get("impression"):
                parts.append(f"印象：{perm['impression']}")
            if parts:
                lines.append("；".join(parts))

            recent_block = _build_qq_context_block(p.stem, load_config().get("memory_read_contact_recent_count", MEMORY_READ_CONTACT_RECENT))
            if recent_block:
                lines.append(recent_block)
            return "\n".join(lines) + "\n\n"
        except Exception:
            pass
    return ""


def build_contact_identity_index(limit: int = 500) -> str:
    """构建轻量联系人索引，供 CC 扫描从姓名/昵称映射到稳定 conv_key。"""
    rows = []
    conv_aliases = {}
    nick_cache = {}

    try:
        app_cache = json.loads(APP_CACHE_FILE.read_text(encoding="utf-8-sig")) if APP_CACHE_FILE.exists() else {}
        nick_cache = app_cache.get("nick_cache", {}) if isinstance(app_cache, dict) else {}
        for c in app_cache.get("conversations", []) if isinstance(app_cache, dict) else []:
            typ = c.get("type")
            cid = c.get("id")
            if typ not in {"private", "group"} or cid is None:
                continue
            conv_key = f"{typ}_{cid}" if typ == "private" else f"group_{cid}"
            conv_aliases[conv_key] = {
                "name": str(c.get("name") or "").strip(),
                "remark": str(c.get("remark") or "").strip(),
            }
    except Exception:
        conv_aliases = {}
        nick_cache = {}

    def _message_names(conv_key: str) -> list[str]:
        path = MSG_CACHE_DIR / f"{conv_key}.json"
        if not path.exists():
            return []
        try:
            messages = json.loads(path.read_text(encoding="utf-8-sig"))
        except Exception:
            return []
        names = []
        for msg in reversed(messages if isinstance(messages, list) else []):
            name = str(msg.get("sender_name") or "").strip()
            sender_id = str(msg.get("sender_id") or "").strip()
            cached_name = str(nick_cache.get(sender_id) or "").strip() if sender_id else ""
            if not name or sender_id == "me" or name.lower() in {"me", "我"}:
                name = ""
            if name and name not in names:
                names.append(name)
            if cached_name and cached_name not in names and sender_id != "me":
                names.append(cached_name)
            if len(names) >= 3:
                break
        return list(reversed(names))

    for p in sorted(AI_MEMORY_DIR.glob("*.json")):
        if p.name == "user.json" or len(rows) >= limit:
            continue
        try:
            data = json.loads(p.read_text(encoding="utf-8-sig"))
            perm = data.get("permanent", {})
            conv_key = p.stem
            if not conv_key.startswith(("private_", "group_")):
                continue
            typ = "群聊" if conv_key.startswith("group_") else "好友"
            name = (perm.get("name") or "").strip()
            nicknames = (perm.get("nicknames") or "").strip()
            relationship = (perm.get("relationship") or "").strip()
            aliases = conv_aliases.get(conv_key, {})
            conv_name = aliases.get("name", "")
            remark = aliases.get("remark", "")
            cache_nick = str(nick_cache.get(conv_key.removeprefix("private_")) or "").strip() if conv_key.startswith("private_") else ""
            parts = [conv_key, typ]
            if name:
                parts.append(f"名称:{name}")
            if conv_name and conv_name != name:
                parts.append(("群名" if conv_key.startswith("group_") else "会话名") + f":{conv_name}")
            if remark and remark not in {name, conv_name}:
                parts.append(f"备注名:{remark}")
            if nicknames:
                parts.append(f"昵称:{nicknames}")
            if cache_nick and cache_nick not in {name, conv_name, remark, nicknames}:
                parts.append(f"昵称缓存:{cache_nick}")
            msg_names = _message_names(conv_key)
            if msg_names:
                parts.append(("群成员名" if conv_key.startswith("group_") else "消息名") + f":{'、'.join(msg_names)}")
            if relationship:
                parts.append(f"关系:{relationship}")
            rows.append(" | ".join(parts))
        except Exception:
            continue
    if not rows:
        return ""
    return "## 联系人索引\n命中联系人时，请在扫描结果的“联系人”下输出最左侧 conv_key。\n" + "\n".join(f"- {r}" for r in rows)


def _load_cards(card_ids: list) -> str:
    """加载多张知识卡片，返回格式化的 Markdown 正文。
    对于带有 contact 字段的卡片，自动附带联系人基础信息。"""
    from knowledge import get_card
    result = ""
    loaded_contacts = set()
    for cid in card_ids:
        card = get_card(cid)
        if card:
            tags_str = ", ".join(card.get("tags", []))
            result += f"### [{cid}] {card['title']}\n"
            if tags_str:
                result += f"标签: {tags_str}\n\n"
            result += f"{card['content']}\n\n"

            # 联系人卡片：自动附带基础信息
            contact = card.get("contact")
            if contact and contact not in loaded_contacts:
                contact_block = _load_contact_memory_block(contact)
                if contact_block:
                    result += contact_block
                    loaded_contacts.add(contact)
    return result


def _parse_more_cards(response: str) -> list | None:
    """解析 AI 回复中的 MORE_CARDS 指令。返回卡片 ID 列表；如果没有指令则返回 None。"""
    pattern = r"---MORE_CARDS---\s*\n(.*?)\n\s*---END---"
    match = re.search(pattern, response, re.DOTALL)
    if not match:
        return None
    ids = [line.strip() for line in match.group(1).split("\n") if line.strip()]
    return [cid for cid in ids if cid.startswith("k")]


def _strip_markers(response: str) -> tuple:
    """从 AI 回复中剥离 MORE_CARDS、FILE 和 CARD 标记块。
    返回 (clean_text, parsed_blocks)
    parsed_blocks = {
        "more_cards": [...],
        "file_patches": [{"file": "...", "raw": "..."}],
        "card_patches": [{"card_id": "k001"|None, "title": "...", "tags": "...", "content": "..."}]
    }
    """
    parsed = {"more_cards": [], "file_patches": [], "card_patches": [], "summary_patches": []}
    clean = response

    # 1. 提取 MORE_CARDS 块
    mc_pattern = r"---MORE_CARDS---\s*\n(.*?)\n\s*---END---"
    for match in re.finditer(mc_pattern, clean, re.DOTALL):
        ids = [line.strip()
               for line in match.group(1).split("\n") if line.strip()]
        parsed["more_cards"].extend(
            [cid for cid in ids if cid.startswith("k")])
    clean = re.sub(mc_pattern, "", clean, flags=re.DOTALL)

    # 2. 提取 CARD 块（必须在 FILE 之前，避免 FILE 块内的路径被误匹配）
    card_pattern = r"---CARD:\s*(\S+?)---\s*\n(.*?)\n---"
    for match in re.finditer(card_pattern, clean, re.DOTALL):
        card_id = match.group(1) if match.group(1) != "NEW" else None
        body = match.group(2)
        title_match = re.search(r"标题:\s*(.+)", body)
        tags_match = re.search(r"标签:\s*(.+)", body)
        content_match = re.search(r"正文:\s*\n(.*)", body, re.DOTALL)
        parsed["card_patches"].append({
            "card_id": card_id,
            "title": title_match.group(1).strip() if title_match else None,
            "tags": tags_match.group(1).strip() if tags_match else "",
            "content": content_match.group(1).strip() if content_match else "",
        })
    clean = re.sub(card_pattern, "", clean, flags=re.DOTALL)

    # 3. 提取 FILE 块
    file_pattern = r"---FILE:\s*(\S+?)---\s*\n?(.*?)(?=\n---FILE:|\n---CARD:|\n---MORE_CARDS|\n---END---|\Z)"
    for match in re.finditer(file_pattern, clean, re.DOTALL):
        parsed["file_patches"].append({
            "file": match.group(1),
            "raw": match.group(0)
        })
    clean = re.sub(file_pattern, "", clean, flags=re.DOTALL)
    if parsed["file_patches"]:
        logger.info(f"[CC Diag] _strip_markers 发现 {len(parsed['file_patches'])} 个 FILE 块: {[p['file'] for p in parsed['file_patches']]}")
    elif "---FILE:" in response:
        logger.warning(f"[CC Diag] _strip_markers: 原始响应含 ---FILE: 但未匹配到任何块! 响应前200字符: {response[:200]}")

    # 4. 提取 [summary:path:摘要内容] 标记
    summary_pattern = r"\[summary:\s*(\S+?)\s*:\s*(.+?)\]"
    for match in re.finditer(summary_pattern, clean):
        parsed["summary_patches"].append({
            "path": match.group(1),
            "summary": match.group(2).strip()
        })
    clean = re.sub(summary_pattern, "", clean)

    # 5. 清理残留标记行和多余空行
    clean = re.sub(r"---(?:FILE|CARD|MORE_CARDS|END)---.*", "", clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()

    return clean, parsed


def _apply_card_patches(card_patches: list) -> list:
    """应用 CARD 补丁块。返回修改结果列表 [{card_id, status, error}]。"""
    from knowledge import create_card, update_card, get_card
    results = []

    for patch in card_patches:
        card_id = patch.get("card_id")
        title = patch.get("title")
        tags = [
            t.strip() for t in patch.get(
                "tags",
                "").split(",") if t.strip()]
        content = patch.get("content", "")

        try:
            if card_id is None:
                # NEW: 创建新卡片
                if not title:
                    results.append(
                        {"card_id": None, "status": "error", "error": "缺少标题"})
                    continue
                new_card = create_card(
                    title=title,
                    content=content,
                    tags=tags,
                    permanent=False)
                results.append(
                    {"card_id": new_card["id"], "status": "created"})
                logger.info(f"[CC Card] 创建卡片: {new_card['id']} — {title}")
            else:
                # 更新已有卡片
                existing = get_card(card_id)
                if not existing:
                    results.append(
                        {"card_id": card_id, "status": "error", "error": "卡片不存在"})
                    continue
                update_kwargs = {}
                if title:
                    update_kwargs["title"] = title
                if tags:
                    update_kwargs["tags"] = tags
                if content:
                    update_kwargs["content"] = content
                if update_kwargs:
                    update_card(card_id, **update_kwargs)
                    results.append({"card_id": card_id, "status": "updated"})
                    logger.info(f"[CC Card] 更新卡片: {card_id}")
                else:
                    results.append(
                        {"card_id": card_id, "status": "skip", "error": "无变更"})
        except Exception as e:
            results.append(
                {"card_id": card_id, "status": "error", "error": str(e)})
            logger.error(f"[CC Card] 失败: {card_id} — {e}")

    return results


async def _do_cc_chat_round(user_message: str, system_msg: str, history: list,
                            config: dict, ctx_count: int, model_id: str = None) -> str:
    """执行单轮 cc-chat 调用，返回完整响应文本。"""
    messages = [{"role": "system", "content": system_msg}]

    # 加入历史
    if history:
        history_lines = []
        for h in history[-ctx_count:]:
            role_label = "我" if h.get("role") == "user" else "CC"
            t = h.get("time", 0)
            time_str = time.strftime(
                "%m-%d %H:%M", time.localtime(t)) if t else ""
            prefix = f"[{time_str}] " if time_str else ""
            history_lines.append(
                f"{prefix}{role_label}: {h.get('content', '')}")
        if history_lines:
            user_message = f"## 对话历史\n\n" + \
                "\n".join(history_lines) + f"\n\n## 当前消息\n\n{user_message}"

    messages.append({"role": "user", "content": user_message})

    full_response = ""
    mood_buffer = ""
    mood_done = False
    mood_debug = None
    valid_moods = {
        "neutral",
        "happy",
        "thinking",
        "confused",
        "serious",
        "shy"}
    async for chunk in _call_llm(messages, stream=True, config=config, model_id=model_id):
        full_response += chunk
        if not mood_done:
            mood_buffer += chunk
            m = re.match(r'^\s*\[mood:\s*(\w+)\]\s*', mood_buffer)
            if m:
                mood = m.group(1)
                mood_done = True
                if mood in valid_moods:
                    mood_debug = {"mood": mood, "mood_source": "model"}
                    yield json.dumps({"_debug": mood_debug}, ensure_ascii=False)
                else:
                    mood_debug = {"mood": "neutral", "mood_source": "invalid", "mood_raw": mood}
                    yield json.dumps({"_debug": mood_debug}, ensure_ascii=False)
                rest = mood_buffer[m.end():]
                if rest:
                    yield rest
                continue
            if re.match(
                r'^\s*\[(?:m(?:o(?:o(?:d(?::\s*\w*)?)?)?)?)?$',
                    mood_buffer):
                continue
            mood_done = True
            mood_debug = {"mood": "neutral", "mood_source": "default"}
            yield json.dumps({"_debug": mood_debug}, ensure_ascii=False)
            yield mood_buffer
        else:
            yield chunk

    usage = getattr(_call_llm, '_last_usage', None)
    yield json.dumps({"_debug": {"raw_response": full_response, "mood_debug": mood_debug}}, ensure_ascii=False)
    if usage:
        yield json.dumps({"_debug": {"usage": usage}}, ensure_ascii=False)


async def cc_chat(
        user_message: str,
        history: list = None,
        task_tag: str = "chat",
        project_id: str = None):
    """CC 独立对话（导航栏 Agent 聊天页），不绑定 QQ 会话

    精简版只保留 chat：普通对话 + 知识卡片/联系人记忆扫描。
    """
    config = load_config()
    user_message_original = user_message

    task_tag = "chat"
    cc_model_id = _resolve_cc_model(config, "chat")

    # 任务队列锁：避免并发写文件冲突
    from task_lock import acquire_lock as _acquire_lock, release_lock as _release_lock
    if not _acquire_lock():
        yield json.dumps({"_error": "任务队列繁忙，请稍后重试"}, ensure_ascii=False)
        return

    try:
        async for chunk in _cc_chat_body(
            user_message_original, history, task_tag, project_id,
            config, cc_model_id, user_message
        ):
            yield chunk
    finally:
        _release_lock()


async def _cc_chat_body(
        user_message_original: str,
        history: list,
        task_tag: str,
        project_id: str,
        config: dict,
        cc_model_id: str,
        user_message: str):

    base_memory_block = build_memory_block(
        "",
        skip_recent_messages=True,
        include_project_context=False,
        include_speech_samples=False)
    ctx_count = config.get("cc_upload_count", CC_UPLOAD_COUNT)

    template_name = "cc-chat"
    base_system_msg = build_system_msg(
        template_name, config, MEMORY_BLOCK=base_memory_block)
    # 立即捕获提示词标题，防止后续 build_system_msg 调用（如记忆扫描）覆盖
    _cc_prompt_titles = list(_last_prompt_titles)

    # ========== 双重调用：扫描 + 迭代检索 ==========
    MAX_KNOWLEDGE_ROUNDS = 3
    _knowledge_round = 0
    _loaded_card_ids = set()
    _all_card_contents = ""
    _all_file_contents = ""
    _all_scan_files = []
    _all_scan_cards = []
    _file_patches = []
    _card_patches = []

    # 第一遍扫描
    yield json.dumps({"_status": "scanning", "text": "正在检索相关记忆…"}, ensure_ascii=False)
    scan_result = await _do_cc_scan(user_message_original, "chat", config,
                                    include_knowledge=True,
                                    model_id=cc_model_id)

    _all_scan_files = scan_result.get("files", [])
    _all_scan_cards = scan_result.get("card_ids", [])
    _all_scan_contacts = scan_result.get("contact_names", [])

    # 扫描完成状态
    scan_parts = []
    if _all_scan_cards:
        scan_parts.append(f"{len(_all_scan_cards)} 张知识卡片")
    if scan_parts:
        yield json.dumps({"_status": "scan_done", "text": f"已找到 {'、'.join(scan_parts)}"}, ensure_ascii=False)
    else:
        yield json.dumps({"_status": "scan_done", "text": "未找到相关记忆"}, ensure_ascii=False)

    # 加载第一轮卡片
    if _all_scan_cards:
        yield json.dumps({"_status": "loading", "text": "正在加载知识卡片…"}, ensure_ascii=False)
        _all_card_contents = _load_cards(_all_scan_cards)
        _loaded_card_ids.update(_all_scan_cards)

    # [NEW] 根据卡片身份标签加载关联记忆
    _all_contact_memory = ""
    # _loaded_card_ids 包含本轮迭代中所有已加载的卡片
    if _loaded_card_ids:
        from knowledge import get_card_identities
        card_identities = get_card_identities(list(_loaded_card_ids))
        contact_blocks = []
        _identities_loaded_this_round = set()
        
        for identity_key in card_identities:
            # 不重复加载当前项目/联系人的记忆
            if identity_key and identity_key != project_id and identity_key not in _identities_loaded_this_round:
                block = build_memory_block(
                    identity_key,
                    skip_recent_messages=True,
                    include_project_context=False,
                    include_contact_recent=True,
                    include_speech_samples=False)
                if block:
                    contact_blocks.append(f"\n\n---\n\n【补充参考：关联记忆 - {identity_key}】\n" + block)
                    _identities_loaded_this_round.add(identity_key)
        
        if contact_blocks:
            _all_contact_memory = "".join(contact_blocks)

    if _all_scan_contacts:
        contact_blocks = []
        loaded_contact_names = set()
        for contact_name in _all_scan_contacts:
            if not contact_name or contact_name in loaded_contact_names:
                continue
            block = _load_contact_memory_block(contact_name)
            if block:
                contact_blocks.append(f"\n\n---\n\n【补充参考：提及联系人 - {contact_name}】\n" + block)
                loaded_contact_names.add(contact_name)
        if contact_blocks:
            _all_contact_memory += "".join(contact_blocks)

    # 迭代检索循环
    yield json.dumps({"_status": "generating", "text": "正在组织回复…"}, ensure_ascii=False)
    while _knowledge_round < MAX_KNOWLEDGE_ROUNDS:
        _knowledge_round += 1

        # 构建本轮 system_msg
        system_msg = base_system_msg
        if _all_card_contents:
            system_msg += "\n\n## 知识卡片内容\n\n" + _all_card_contents
        if _all_contact_memory:
            system_msg += "\n\n" + _all_contact_memory

        # 执行对话
        response_chunks = []
        raw_response = None
        mood_debug = None
        async for chunk in _do_cc_chat_round(user_message, system_msg, history if _knowledge_round == 1 else None,
                                             config, ctx_count,
                                             model_id=cc_model_id):
            if isinstance(chunk, str) and chunk.startswith('{"_debug":'):
                try:
                    dbg = json.loads(chunk).get("_debug") or {}
                    if isinstance(dbg, dict):
                        if dbg.get("raw_response") is not None:
                            raw_response = dbg.get("raw_response")
                        if dbg.get("mood_debug") is not None:
                            mood_debug = dbg.get("mood_debug")
                        elif dbg.get("mood") is not None:
                            mood_debug = {
                                "mood": dbg.get("mood"),
                                "mood_source": dbg.get("mood_source"),
                            }
                            if dbg.get("mood_raw") is not None:
                                mood_debug["mood_raw"] = dbg.get("mood_raw")
                except Exception:
                    pass
            response_chunks.append(chunk)
            yield chunk

        stream_response = "".join(c for c in response_chunks if not (
            isinstance(c, str) and c.startswith('{"_debug":')))
        full_response = raw_response if raw_response is not None else stream_response

        # 检查是否需要更多卡片
        more_cards = _parse_more_cards(full_response)
        if not more_cards:
            break

        # 去重
        new_card_ids = [
            cid for cid in more_cards if cid not in _loaded_card_ids]
        if not new_card_ids:
            # 全部已加载，但 AI 仍然请求 → 让它基于已有卡片再试一次
            logger.info(
                f"[CC Iterate] 第{_knowledge_round}轮：AI 请求了已加载的卡片，跳过加载直接重试")
            add_debug_log("cc-iterate", {
                "_debug": {
                    "round": _knowledge_round,
                    "previous_card_ids": list(_loaded_card_ids),
                    "requested_card_ids": more_cards,
                    "actually_loaded": [],
                    "skipped_duplicates": more_cards,
                    "max_rounds": MAX_KNOWLEDGE_ROUNDS,
                    "forced_return": False,
                }
            })
            continue

        # 加载新卡片
        new_contents = _load_cards(new_card_ids)
        _all_card_contents += new_contents
        _loaded_card_ids.update(new_card_ids)

        logger.info(
            f"[CC Iterate] 第{_knowledge_round}轮：加载 {
                len(new_card_ids)} 张新卡片: {new_card_ids}")
        add_debug_log(
            "cc-iterate",
            {
                "_debug": {
                    "round": _knowledge_round,
                    "previous_card_ids": list(
                        _loaded_card_ids -
                        set(new_card_ids)),
                    "requested_card_ids": more_cards,
                    "actually_loaded": new_card_ids,
                    "skipped_duplicates": [
                        cid for cid in more_cards if cid in _loaded_card_ids -
                        set(new_card_ids)],
                    "max_rounds": MAX_KNOWLEDGE_ROUNDS,
                    "forced_return": False,
                }})

    # 达到迭代上限
    if _knowledge_round >= MAX_KNOWLEDGE_ROUNDS and _parse_more_cards(
            full_response):
        add_debug_log("cc-iterate", {
            "_debug": {
                "round": _knowledge_round,
                "max_rounds": MAX_KNOWLEDGE_ROUNDS,
                "forced_return": True,
                "loaded_card_ids": list(_loaded_card_ids),
            }
        })

    # 剥离隐藏检索标记；精简版 CC 不再执行文件/卡片写入补丁
    clean_response, parsed = _strip_markers(stream_response)
    _file_patches = []
    _card_patches = []

    # 写入调试日志
    usage = getattr(_call_llm, '_last_usage', None)
    debug_type = "cc-chat"

    # 推送剥离后的干净回复给前端
    yield json.dumps({"_cc_clean_response": clean_response}, ensure_ascii=False)
    append_cc_context([
        {"role": "user", "content": user_message_original},
        {"role": "assistant", "content": clean_response},
    ])

    add_debug_log(debug_type, {
        "endpoint": "/api/ai/cc-chat",
        "body": {
            "message": user_message_original,
            "history": history,
            "task_tag": task_tag,
        },
        "_debug": {
            "model": cc_model_id,
            "system_prompt": system_msg,
            "user_prompt": user_message,
            "messages": [
                {"role": "system", "content": system_msg},
                {"role": "user", "content": user_message},
            ],
            "prompt_titles": _cc_prompt_titles,
            "memory_block": base_memory_block,
            "loaded_contact_memory": _all_contact_memory,
            "user_message": user_message,
            "knowledge_round": _knowledge_round,
            "loaded_card_ids": list(_loaded_card_ids),
            "card_contents": _all_card_contents,
            "contact_names": _all_scan_contacts,
            "more_cards_requested": bool(parsed["more_cards"]),
            "mood_debug": mood_debug,
            "clean_response": clean_response,
            "usage": usage,
        },
        "response": full_response,
    })
    return


async def consolidate_cc_chat_memory(ai_messages: list):
    """整理 CC 独立对话记忆，更新用户知识卡片"""
    # 任务队列锁：静默跳过，避免与 CC 对话冲突
    from task_lock import acquire_lock as _acquire_lock, release_lock as _release_lock
    if not _acquire_lock():
        logger.info("[Consolidate] 任务队列繁忙，跳过本次整理")
        return {"triggered": False, "error": "任务队列繁忙，跳过本次整理"}

    config = load_config()
    system_msg = build_system_msg("memory/cc", config)
    _cc_mem_prompt_titles = list(_last_prompt_titles)  # 保存，避免被 scan 覆盖

    # 格式化对话
    msg_lines = []
    for m in ai_messages:
        role_label = "我" if m.get("role") == "user" else "CC"
        t = m.get("time", 0)
        time_str = time.strftime("%m-%d %H:%M", time.localtime(t)) if t else ""
        prefix = f"[{time_str}] " if time_str else ""
        hp = m.get("project_id") or ""
        tag = f"【{hp}】" if hp else ""
        msg_lines.append(f"{prefix}{role_label}{tag}: {m.get('content', '')}")

    # 加载已有用户基础信息，让 AI 知道已有什么，才能发现新卡片。
    user_mem = load_user_memory()
    user_perm = user_mem.get("permanent", {})

    user_content = (
        f"## 已有用户记忆\n"
        f"- 背景：{user_perm.get('background', '') or '暂无'}\n"
        f"- 目标：{'，'.join(user_perm.get('goals', [])) or '暂无'}\n"
        f"- 偏好：{'，'.join(user_perm.get('preferences', [])) or '暂无'}\n"
        f"## CC 对话记录\n\n" + "\n".join(msg_lines)
    )
    summary_count = config.get("cc_summary_count", CC_SUMMARY)
    user_content = user_content[:summary_count * 80]  # 按设置截断传给 LLM
    contact_index = build_contact_identity_index()
    if contact_index:
        user_content = f"{contact_index}\n\n" + user_content

    # 两阶段：先扫描卡片索引，再加载相关卡片正文
    card_ids = await _memory_scan_cards(
        "\n".join(msg_lines[:30]), config, "__cc_chat__")
    if card_ids:
        existing_cards_text = _build_existing_cards_text(card_ids=card_ids)
    else:
            existing_cards_text = _build_existing_cards_text(contact="user")
    if existing_cards_text != "暂无":
        user_content = f"## 已有知识卡片\n{existing_cards_text}\n\n" + user_content

    messages = [
        {"role": "system", "content": system_msg},
        {"role": "user", "content": user_content},
    ]

    debug_base = {
        "conv_key": "__cc_chat__",
        "source": "cc_chat",
        "messages_count": len(ai_messages),
        "system_prompt": system_msg,
        "user_prompt": user_content,
        "messages": messages,
        "prompt_titles": _cc_mem_prompt_titles,
        "model": _resolve_feature_model(config, "memory_model", ["memory_scan_model", "assist_model", "cc_model"]),
    }

    try:
        result_text = ""
        async for chunk in _call_llm(messages, stream=False, config=config, model_id=debug_base["model"]):
            result_text += chunk

        # 解析 JSON
        result_text = result_text.strip()
        if result_text.startswith("```json"):
            result_text = result_text[7:]
        if result_text.startswith("```"):
            result_text = result_text[3:]
        if result_text.endswith("```"):
            result_text = result_text[:-3]
        result_text = result_text.strip()

        parsed = json.loads(result_text)

        # 处理知识卡片（CC 聊天不绑定联系人）
        card_results = _process_consolidation_cards(
            parsed.get("user_cards", []),
            contact="user",
            log_prefix="consolidate_cc_chat")

        # CC 对话中如果明确谈到已知联系人/群聊，可把对应卡片保存到该对象。
        valid_contact_keys = {
            p.stem for p in AI_MEMORY_DIR.glob("*.json")
            if p.stem.startswith(("private_", "group_"))
        }
        related_card_results = {}
        related_contact_cards = parsed.get("related_contact_cards", [])
        if isinstance(related_contact_cards, list):
            for item in related_contact_cards:
                if not isinstance(item, dict):
                    continue
                contact_key = str(item.get("contact_key") or item.get("contact") or "").strip()
                contact_cards = item.get("contact_cards", [])
                if contact_key not in valid_contact_keys:
                    if contact_key:
                        related_card_results[contact_key] = {"skipped": "unknown_contact"}
                    continue
                related_card_results[contact_key] = _process_consolidation_cards(
                    contact_cards if isinstance(contact_cards, list) else [],
                    contact=contact_key,
                    log_prefix=f"consolidate_cc_chat:{contact_key}")

        debug_base["status"] = "success"
        debug_base["parsed"] = parsed
        debug_base["parsed_keys"] = {
            "user_cards": len(parsed.get("user_cards", [])) if isinstance(parsed.get("user_cards"), list) else 0,
            "related_contact_cards": len(related_contact_cards) if isinstance(related_contact_cards, list) else 0,
        }
        debug_base["response"] = json.dumps(parsed, ensure_ascii=False)
        debug_base["card_results"] = card_results
        debug_base["related_card_results"] = related_card_results
        debug_base["context"] = {
            "messages_count": len(ai_messages),
            "contact_index_size": len(contact_index),
        }
        add_memory_debug_log(debug_base)
        _release_lock()
        return {"triggered": True, "parsed": parsed}
    except Exception as e:
        debug_base["status"] = "parse_error"
        debug_base["error"] = str(e)
        debug_base["raw"] = result_text[:500] if 'result_text' in dir() else ""
        debug_base["response"] = f"整理失败: {str(e)}"
        add_memory_debug_log(debug_base)
        _release_lock()
        return {"triggered": False, "error": str(e)}


def delete_debug_log(log_type: str, entry_time: int):
    """从指定类型的 jsonl 文件中删除 _time 匹配的单条记录"""
    log_path = DEBUG_LOG_FILES.get(log_type)
    if not log_path or not log_path.exists():
        return False
    lines = []
    found = False
    with open(log_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                entry = json.loads(line)
                if entry.get("_time") == entry_time:
                    found = True
                    continue
                lines.append(line)
            except json.JSONDecodeError:
                lines.append(line)
    if found:
        with open(log_path, "w", encoding="utf-8") as f:
            for line in lines:
                f.write(line + "\n")
    return found


def clear_debug_logs(log_type: str = ""):
    """清空调试日志，不指定类型则清空全部（不含 memory 类，memory 类由 clear_memory_debug_logs 处理）"""
    if log_type:
        types = [log_type]
    else:
        types = [
            k for k in DEBUG_LOG_FILES if k not in (
                "memory-conv",
                "memory-cc")]
    for t in types:
        log_path = DEBUG_LOG_FILES.get(t)
        if log_path and log_path.exists():
            log_path.write_text("", encoding="utf-8")


def delete_memory_debug_log(entry_time: int):
    """删除单条记忆整理日志记录（遍历两个文件）"""
    found = False
    for log_path in MEMORY_LOG_FILES:
        if not log_path.exists():
            continue
        lines = []
        with open(log_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    entry = json.loads(line)
                    if entry.get("_time") == entry_time:
                        found = True
                        continue
                    lines.append(line)
                except json.JSONDecodeError:
                    lines.append(line)
        if found:
            with open(log_path, "w", encoding="utf-8") as f:
                for line in lines:
                    f.write(line + "\n")
            break
    return found


def clear_memory_debug_logs():
    """清空所有记忆整理日志文件"""
    for log_path in MEMORY_LOG_FILES:
        if log_path.exists():
            log_path.write_text("", encoding="utf-8")

async def _call_llm_stream(messages: list, config: dict = None, model_id: str = None):
    """处理流式调用的异步生成器"""
    if model_id:
        config = get_model_config(model_id, config)
    elif config is None:
        config = load_config()
    if "providers" in config:
        gm = _resolve_feature_model(config, "assist_model", ["memory_scan_model", "memory_model", "cc_model"])
        if not gm: raise AIError("missing_api_key", "AI 服务未配置", "")
        model_cfg = get_model_config(gm, config)
        config = {**config, **model_cfg}
    if not config.get("api_key"):
        raise AIError("missing_api_key", "API Key 未配置", "")

    url = f"{config['base_url'].rstrip('/')}/chat/completions"
    headers = {"Authorization": f"Bearer {config['api_key']}", "Content-Type": "application/json"}
    payload = {"model": config["model"], "messages": messages, "max_tokens": config.get("max_tokens", 8192), "temperature": config.get("temperature", 0.7), "stream": True}

    async with aiohttp.ClientSession() as session:
        async with session.post(url, headers=headers, json=payload) as resp:
            if resp.status != 200:
                body = await resp.text()
                provider_type = _get_provider_type_from_config(config, model_id)
                raise classify_ai_error(body, resp.status, provider_type)
            async for line in resp.content:
                line = line.decode("utf-8").strip()
                if line.startswith("data: "):
                    data = line[6:]
                    if data == "[DONE]":
                        break
                    try:
                        j = json.loads(data)
                        if j.get("choices") and j["choices"][0].get("delta"):
                            content = j["choices"][0]["delta"].get("content")
                            if content:
                                yield content
                    except json.JSONDecodeError:
                        logger.warning(f"[_call_llm_stream] 无效的流式JSON: {data}")
                        continue

async def _call_llm_once(messages: list, config: dict = None, model_id: str = None):
    """处理非流式调用的普通异步函数"""
    if model_id:
        config = get_model_config(model_id, config)
    elif config is None:
        config = load_config()
    if "providers" in config:
        gm = _resolve_feature_model(config, "assist_model", ["memory_scan_model", "memory_model", "cc_model"])
        if not gm: raise AIError("missing_api_key", "AI 服务未配置", "")
        model_cfg = get_model_config(gm, config)
        config = {**config, **model_cfg}
    if not config.get("api_key"):
        raise AIError("missing_api_key", "API Key 未配置", "")

    url = f"{config['base_url'].rstrip('/')}/chat/completions"
    headers = {"Authorization": f"Bearer {config['api_key']}", "Content-Type": "application/json"}
    payload = {"model": config["model"], "messages": messages, "max_tokens": config.get("max_tokens", 8192), "temperature": config.get("temperature", 0.7), "stream": False}

    async with aiohttp.ClientSession() as session:
        async with session.post(url, headers=headers, json=payload) as resp:
            if resp.status != 200:
                body = await resp.text()
                provider_type = _get_provider_type_from_config(config, model_id)
                raise classify_ai_error(body, resp.status, provider_type)
            
            result = await resp.json()
            choice = result.get("choices", [{}])[0]
            content = choice.get("message", {}).get("content")
            return content or ""
