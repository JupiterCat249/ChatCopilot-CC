"""
Chat Copilot - Knowledge Card System
知识卡片存储层：cache/knowledge/ 下每张卡片一个 .md，index.json 索引
"""
import json
import logging
import os
import time
import uuid
from pathlib import Path
from typing import Optional

logger = logging.getLogger("knowledge")

# ========== 配置 ==========
KNOWLEDGE_DIR = Path(__file__).parent / "cache" / "knowledge"
INDEX_FILE = KNOWLEDGE_DIR / "index.json"
PENDING_FILE = KNOWLEDGE_DIR / "pending_actions.json"
CARD_ID_PREFIX = "k"  # 卡片 ID 前缀，如 k001, k002
INDEX_VERSION = 2     # 数据结构版本号

# ========== 内部工具 ==========

def _ensure_dir():
    """确保 knowledge 目录存在"""
    KNOWLEDGE_DIR.mkdir(parents=True, exist_ok=True)
    if not INDEX_FILE.exists():
        INDEX_FILE.write_text('{"cards": [], "version": 2}', encoding="utf-8")


def _load_index() -> dict:
    """加载索引，自动执行数据迁移"""
    _ensure_dir()
    try:
        index = json.loads(INDEX_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, FileNotFoundError):
        return {"cards": [], "version": INDEX_VERSION}

    # v1 → v2 迁移：将 tags 中的 @联系人:xxx / @用户 提取到独立 contact 字段
    if index.get("version", 1) < 2:
        modified = False
        for c in index.get("cards", []):
            if "contact" in c:
                continue
            contact = None
            clean_tags = []
            for t in c.get("tags", []):
                if t.startswith("@联系人:"):
                    contact = t.split(":", 1)[1]
                    modified = True
                elif t == "@用户":
                    contact = "user"
                    modified = True
                elif t.startswith("联系人-"):
                    # 老格式「联系人-xxx」也提取
                    contact = t[4:]
                    modified = True
                else:
                    clean_tags.append(t)
            c["tags"] = clean_tags
            if contact:
                c["contact"] = contact
        index["version"] = 2
        if modified:
            _save_index(index)
    return index


def _save_index(index: dict):
    """保存索引"""
    _ensure_dir()
    index.setdefault("version", INDEX_VERSION)
    INDEX_FILE.write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")


def _generate_id() -> str:
    """生成唯一卡片 ID"""
    index = _load_index()
    existing = {c["id"] for c in index.get("cards", [])}
    for i in range(1, 10000):
        cid = f"{CARD_ID_PREFIX}{i:03d}"
        if cid not in existing:
            return cid
    return f"{CARD_ID_PREFIX}{uuid.uuid4().hex[:8]}"


def _card_path(card_id: str) -> Path:
    """卡片 .md 文件路径"""
    return KNOWLEDGE_DIR / f"{card_id}.md"


def _parse_frontmatter(content: str) -> tuple:
    """解析卡片 .md 文件，返回 (frontmatter_dict, body_text)"""
    fm = {}
    body = content
    if content.startswith("---"):
        parts = content.split("---", 2)
        if len(parts) >= 3:
            for line in parts[1].strip().split("\n"):
                line = line.strip()
                if ":" in line:
                    key, val = line.split(":", 1)
                    fm[key.strip()] = val.strip()
            body = parts[2].strip()
    return fm, body


def _write_card_file(card_id: str, title: str, content: str, tags: list,
                     contact: Optional[str] = None, ttl: Optional[int] = None,
                     permanent: bool = False, project_id: Optional[str] = None):
    """写入卡片 .md 文件（含 frontmatter）"""
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    fm_lines = [
        "---",
        f"title: {title}",
        f"tags: {', '.join(tags)}",
        f"created_at: {now}",
        f"updated_at: {now}",
    ]
    if project_id:
        fm_lines.append(f"project_id: {project_id}")
    elif contact:
        fm_lines.append(f"contact: {contact}")
    if ttl is not None:
        fm_lines.append(f"ttl: {ttl}")
    if permanent:
        fm_lines.append("permanent: true")
    fm_lines.append("---")
    fm_lines.append("")
    fm_lines.append(content)

    _card_path(card_id).write_text("\n".join(fm_lines), encoding="utf-8")


# ========== CRUD ==========

def create_card(title: str, content: str, tags: list, ttl: Optional[int] = None,
                permanent: bool = False, contact: Optional[str] = None,
                project_id: Optional[str] = None) -> dict:
    """创建知识卡片。tags 仅存用户标签，contact 和 project_id 互斥。"""
    # 互斥校验
    if project_id and contact:
        raise ValueError("project_id 和 contact 互斥，不能同时传入")

    index = _load_index()
    card_id = _generate_id()
    now = time.time()

    _write_card_file(card_id, title, content, tags, contact, ttl, permanent, project_id)

    card_entry = {
        "id": card_id,
        "title": title,
        "tags": tags,
        "file_path": f"{card_id}.md",
        "created_at": now,
        "updated_at": now,
        "ttl": ttl,
        "permanent": permanent,
    }
    if project_id:
        card_entry["project_id"] = project_id
    elif contact:
        card_entry["contact"] = contact
    index["cards"].append(card_entry)
    _save_index(index)

    logger.info(f"[knowledge] created card {card_id}: {title}")
    return card_entry


def get_card(card_id: str) -> Optional[dict]:
    """读取完整卡片（含正文）"""
    index = _load_index()
    entry = next((c for c in index["cards"] if c["id"] == card_id), None)
    if not entry:
        return None

    path = _card_path(card_id)
    if not path.exists():
        return None

    raw = path.read_text(encoding="utf-8")
    fm, body = _parse_frontmatter(raw)

    return {
        **entry,
        "content": body,
        "frontmatter": fm,
    }


def update_card(card_id: str, title: str = None, content: str = None,
                tags: list = None, ttl: Optional[int] = None,
                permanent: bool = None, contact: Optional[str] = None,
                project_id: Optional[str] = None) -> Optional[dict]:
    """更新卡片。tags、contact、project_id 独立管理。
    切换 project_id 时自动清空 contact，切换 contact 时自动清空 project_id（互斥）。
    永久卡片降级为临时时，需要用户确认——创建 pending action。
    """
    # 互斥校验
    if project_id and contact:
        raise ValueError("project_id 和 contact 互斥，不能同时传入")

    index = _load_index()
    entry = next((c for c in index["cards"] if c["id"] == card_id), None)
    if not entry:
        return None

    # 永久卡片降级保护：创建 pending action 而非直接修改
    if permanent is not None and not permanent and entry.get("permanent"):
        logger.info(
            f"[knowledge] 永久卡片 {card_id} 降级为临时，创建待确认事项")
        add_pending_action(
            card_id=card_id,
            action_type="downgrade",
            details=f"永久卡片「{entry['title']}」降级为临时卡片"
        )
        return entry  # 暂不修改，等待用户确认

    if title is not None:
        entry["title"] = title
    if tags is not None:
        entry["tags"] = tags
    if project_id is not None:
        if project_id:
            entry["project_id"] = project_id
            entry.pop("contact", None)  # 互斥：清空 contact
        else:
            entry.pop("project_id", None)
    if contact is not None:
        if contact:
            entry["contact"] = contact
            entry.pop("project_id", None)  # 互斥：清空 project_id
        else:
            entry.pop("contact", None)
    if ttl is not None:
        entry["ttl"] = ttl
    if permanent is not None:
        entry["permanent"] = permanent
    entry["updated_at"] = time.time()

    # 更新 .md 文件
    if content is not None:
        _write_card_file(card_id, entry["title"], content, entry["tags"],
                         entry.get("contact"), entry.get("ttl"),
                         entry.get("permanent", False),
                         entry.get("project_id"))
    else:
        existing = get_card(card_id)
        if existing:
            _write_card_file(card_id, entry["title"], existing["content"],
                             entry["tags"], entry.get("contact"),
                             entry.get("ttl"), entry.get("permanent", False),
                             entry.get("project_id"))

    _save_index(index)
    logger.info(f"[knowledge] updated card {card_id}")
    return entry


def delete_card(card_id: str, force: bool = False) -> bool:
    """删除卡片。永久卡片必须传 force=True 才能删除。"""
    index = _load_index()
    entry = next((c for c in index["cards"] if c["id"] == card_id), None)
    if not entry:
        return False

    # 永久卡片保护：必须 force=True
    if entry.get("permanent") and not force:
        logger.warning(
            f"[knowledge] 拒绝删除永久卡片 {card_id}（需要 force=True）")
        return False

    path = _card_path(card_id)
    if path.exists():
        path.unlink()

    index["cards"] = [c for c in index["cards"] if c["id"] != card_id]
    _save_index(index)
    logger.info(f"[knowledge] deleted card {card_id}")
    return True


def list_cards(tag_filter: str = None, contact_filter: str = None,
               project_filter: str = None) -> list:
    """列出所有卡片（摘要），可选按标签、联系人、项目筛选。
    自动清理索引中文件已被手动删除的孤儿条目。"""
    clean_expired_cards()
    index = _load_index()
    cards = index.get("cards", [])

    # 清理孤儿条目
    existing = []
    orphans = []
    for c in cards:
        if _card_path(c["id"]).exists():
            existing.append(c)
        else:
            orphans.append(c["id"])
    if orphans:
        index["cards"] = existing
        _save_index(index)
        logger.info(f"[knowledge] 清理了 {len(orphans)} 个孤儿卡片: {orphans}")
        cards = existing

    if tag_filter:
        cards = [c for c in cards if tag_filter in c.get("tags", [])]
    if contact_filter:
        cards = [c for c in cards if c.get("contact") == contact_filter]
    if project_filter:
        cards = [c for c in cards if c.get("project_id") == project_filter]

    cards.sort(key=lambda c: c.get("updated_at", 0), reverse=True)
    return cards


def search_cards(query: str) -> list:
    """全文搜索（grep 关键词匹配）"""
    index = _load_index()
    results = []

    for entry in index.get("cards", []):
        path = _card_path(entry["id"])
        if not path.exists():
            continue
        try:
            content = path.read_text(encoding="utf-8")
            if query.lower() in content.lower():
                fm, body = _parse_frontmatter(content)
                results.append({**entry, "content": body, "snippet": _snippet(body, query)})
        except Exception:
            continue

    return results


def _snippet(text: str, query: str, context: int = 40) -> str:
    """提取关键词周围文本片段"""
    idx = text.lower().find(query.lower())
    if idx == -1:
        return text[:context * 2]
    start = max(0, idx - context)
    end = min(len(text), idx + len(query) + context)
    snip = text[start:end]
    if start > 0:
        snip = "…" + snip
    if end < len(text):
        snip = snip + "…"
    return snip


def clean_expired_cards(expire_days: int = 30) -> int:
    """清理过期临时卡片。卡片 ttl 按天计算；未设置时使用默认 expire_days。"""
    index = _load_index()
    now = time.time()
    to_delete = []

    for c in index.get("cards", []):
        if c.get("permanent"):
            continue
        ttl_days = c.get("ttl")
        try:
            ttl_days = int(ttl_days) if ttl_days is not None else expire_days
        except (TypeError, ValueError):
            ttl_days = expire_days
        if ttl_days <= 0:
            to_delete.append(c["id"])
            continue
        expire_seconds = ttl_days * 86400
        updated = c.get("updated_at", c.get("created_at", now))
        if now - updated > expire_seconds:
            to_delete.append(c["id"])

    for cid in to_delete:
        delete_card(cid)

    if to_delete:
        logger.info(f"[knowledge] cleaned {len(to_delete)} expired cards")
    return len(to_delete)


def _lookup_contact_identity(contact_name: str) -> Optional[str]:
    """根据联系人名称查找其身份信息（QQ号、用户名、昵称、惯用称呼）"""
    if contact_name == "user":
        return "用户本人"
    ai_memory_dir = Path(__file__).parent / "cache" / "ai_memories"
    for p in ai_memory_dir.glob("*.json"):
        if p.name == "user.json":
            continue
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            perm = data.get("permanent", {})
            name = (perm.get("name") or "").strip()
            nicknames = (perm.get("nicknames") or "").strip()
            all_names = [n.strip() for n in (name + "," + nicknames).split(",") if n.strip()]
            if contact_name in all_names:
                parts = []
                if perm.get("name"):
                    parts.append(f"QQ:{perm['name']}")
                if perm.get("nicknames"):
                    parts.append(f"称呼:{perm['nicknames']}")
                if perm.get("relationship"):
                    parts.append(f"关系:{perm['relationship']}")
                return "，".join(parts) if parts else None
        except Exception:
            pass
    return None


def get_knowledge_context() -> str:
    """构建知识卡片上下文块。contact 和 project_id 自动展开为身份信息。"""
    cards = list_cards()
    if not cards:
        return ""

    lines = ["## 知识卡片"]
    for c in cards:
        tag_parts = []
        project_id = c.get("project_id")
        if project_id:
            tag_parts.append(f"#项目:{project_id}")
        contact = c.get("contact")
        if contact:
            identity = _lookup_contact_identity(contact)
            if identity:
                tag_parts.append(f"#联系人:{contact}({identity})")
            else:
                tag_parts.append(f"#联系人:{contact}")
        for t in c.get("tags", []):
            tag_parts.append(f"#{t}")
        tags_str = " ".join(tag_parts)
        lines.append(f"- `{c['id']}` {c['title']}  {tags_str}")

    return "\n".join(lines)


def get_card_content(card_id: str) -> Optional[str]:
    """获取卡片正文内容"""
    card = get_card(card_id)
    if not card:
        return None
    return card.get("content", "")


def get_cards_content_by_ids(card_ids: list[str]) -> str:
    """根据卡片 ID 列表，获取所有卡片的内容并拼接成一个字符串。"""
    if not card_ids:
        return ""
    
    content_parts = []
    for card_id in card_ids:
        card = get_card(card_id)
        if card and card.get("content"):
            title = card.get('title', card_id)
            content = card.get('content', '')
            content_parts.append(f"### 卡片: {title} (`{card_id}`)\n\n{content}")

    return "\n\n---\n\n".join(content_parts)

def get_card_identities(card_ids: list[str]) -> set[str]:
    """根据卡片 ID 列表，获取所有卡片的身份标签 (owner_id)"""
    if not card_ids:
        return set()
    
    identities = set()
    for card_id in card_ids:
        card = get_card(card_id)
        if card and card.get("owner_id"):
            identities.add(card.get("owner_id"))
    return identities
def build_knowledge_index() -> str:
    """构建知识卡片轻量索引，用于 CC 第一遍扫描。
    只含标题、标签、ID、归属，不含正文。
    项目卡片用「项目:」，联系人卡片用「归属:」，无归属卡片只显示标签。
    """
    cards = list_cards()
    if not cards:
        return ""

    lines = ["## 知识卡片索引", ""]
    for c in cards:
        parts = [f"- [{c['id']}] {c['title']}"]
        meta = []
        if c.get("project_id"):
            meta.append(f"项目: {c['project_id']}")
        elif c.get("contact"):
            identity = _lookup_contact_identity(c["contact"])
            if identity:
                meta.append(f"归属: {c['contact']}({identity})")
            else:
                meta.append(f"归属: {c['contact']}")
        if c.get("tags"):
            meta.append(f"标签: {', '.join(c['tags'])}")
        if meta:
            parts.append(" | " + " | ".join(meta))
        lines.append("".join(parts))

    lines.append("")
    lines.append(f"共 {len(cards)} 张卡片")
    return "\n".join(lines)
# ========== 待确认操作（卡片权限分层） ==========

def _load_pending() -> dict:
    """加载待确认操作和拒绝历史"""
    _ensure_dir()
    if not PENDING_FILE.exists():
        return {"pending": [], "reject_history": []}
    try:
        return json.loads(PENDING_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, FileNotFoundError):
        return {"pending": [], "reject_history": []}


def _save_pending(data: dict):
    """保存待确认操作"""
    _ensure_dir()
    PENDING_FILE.write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def get_pending_actions() -> list:
    """返回待确认操作列表"""
    return _load_pending().get("pending", [])


def add_pending_action(card_id: str, action_type: str, details: str,
                       extra: dict = None) -> bool:
    """添加待确认操作。返回 True 表示添加成功，False 表示已被拒绝过（相同操作）。"""
    data = _load_pending()

    # 检查拒绝历史：相同卡片+相同操作类型，7天内不重复建议
    cutoff = time.time() - 7 * 24 * 3600
    for r in data.get("reject_history", []):
        if (r.get("card_id") == card_id and
                r.get("action_type") == action_type and
                r.get("rejected_at", 0) > cutoff):
            logger.info(
                f"[knowledge] 跳过重复建议: {card_id} {action_type}（7天内已被拒绝）")
            return False

    # 检查是否已有相同 pending
    for p in data["pending"]:
        if p.get("card_id") == card_id and p.get("action_type") == action_type:
            return True  # 已存在，不重复添加

    action = {
        "id": uuid.uuid4().hex[:8],
        "card_id": card_id,
        "action_type": action_type,
        "details": details,
        "created_at": time.time(),
        "status": "pending",
        "extra": extra or {},
    }
    data["pending"].append(action)
    _save_pending(data)
    logger.info(f"[knowledge] 新增待确认: {card_id} {action_type}")
    return True


def confirm_action(action_id: str) -> Optional[dict]:
    """确认待处理操作。执行实际操作并返回结果。"""
    data = _load_pending()
    action = next(
        (a for a in data["pending"] if a["id"] == action_id), None)
    if not action or action["status"] != "pending":
        return None

    card_id = action["card_id"]
    action_type = action["action_type"]
    result = {"action_id": action_id, "card_id": card_id,
              "action_type": action_type, "success": True}

    if action_type == "upgrade":
        # 升格：临时 → 永久
        update_card(card_id, permanent=True)
        result["detail"] = f"卡片 {card_id} 已升格为永久"
    elif action_type == "downgrade":
        # 降级：永久 → 临时
        # 直接修改 index.json 中的 permanent 字段（绕过 update_card 的降级保护）
        index = _load_index()
        entry = next(
            (c for c in index["cards"] if c["id"] == card_id), None)
        if entry:
            entry["permanent"] = False
            entry["updated_at"] = time.time()
            _save_index(index)
            # 更新 .md 文件
            existing = get_card(card_id)
            if existing:
                _write_card_file(card_id, existing["title"], existing["content"],
                                 existing["tags"], existing.get("contact"),
                                 existing.get("ttl"), False)
            result["detail"] = f"卡片 {card_id} 已降级为临时"
        else:
            result["success"] = False
            result["detail"] = f"卡片 {card_id} 不存在"
    elif action_type == "merge":
        # 合并：源卡片 → 目标卡片
        target_id = action.get("extra", {}).get("target_card_id")
        if target_id:
            source = get_card(card_id)
            target = get_card(target_id)
            if source and target:
                merged = target["content"] + "\n\n---\n\n" + \
                    source["content"]
                update_card(target_id, content=merged)
                delete_card(card_id, force=True)
                result["detail"] = f"卡片 {card_id} 已合并到 {target_id}"
            else:
                result["success"] = False
                result["detail"] = "源卡片或目标卡片不存在"
        else:
            result["success"] = False
            result["detail"] = "缺少目标卡片 ID"
    else:
        result["success"] = False
        result["detail"] = f"未知操作类型: {action_type}"

    # 标记为已完成
    action["status"] = "confirmed" if result["success"] else "failed"
    action["resolved_at"] = time.time()
    _save_pending(data)
    return result


def reject_action(action_id: str) -> bool:
    """拒绝待处理操作。记录到拒绝历史，7天内不再重复建议。"""
    data = _load_pending()
    action = next(
        (a for a in data["pending"] if a["id"] == action_id), None)
    if not action or action["status"] != "pending":
        return False

    action["status"] = "rejected"
    action["resolved_at"] = time.time()

    # 记录拒绝历史
    data["reject_history"].append({
        "card_id": action["card_id"],
        "action_type": action["action_type"],
        "rejected_at": time.time(),
        "details": action.get("details", ""),
    })

    # 清理 30 天前的拒绝记录
    cutoff = time.time() - 30 * 24 * 3600
    data["reject_history"] = [
        r for r in data["reject_history"] if r.get("rejected_at", 0) > cutoff]

    _save_pending(data)
    logger.info(f"[knowledge] 已拒绝: {action['card_id']} {action['action_type']}")
    return True


def get_pending_count() -> int:
    """返回待确认操作数（用于导航栏小红点）"""
    return len([a for a in get_pending_actions() if a.get("status") == "pending"])
