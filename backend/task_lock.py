"""
Chat Copilot - 任务互斥锁
基于文件系统的简单锁，避免并发写文件冲突。
"""
import json
import os
import time
from datetime import datetime

LOCK_FILE = os.path.join(os.path.dirname(__file__), "task_lock.json")
LOCK_TIMEOUT = 60  # 超时释放（秒）


def acquire_lock(lock_file: str = LOCK_FILE, timeout: int = LOCK_TIMEOUT) -> bool:
    """尝试获取锁。返回 True 表示获取成功。"""
    try:
        if os.path.exists(lock_file):
            with open(lock_file, "r", encoding="utf-8") as f:
                lock_data = json.load(f)
            locked_at = lock_data.get("locked_at", 0)
            if time.time() - locked_at < timeout:
                return False  # 锁仍在有效期内
            # 锁已超时，强制释放
            release_lock(lock_file)

        with open(lock_file, "w", encoding="utf-8") as f:
            json.dump({
                "locked": True,
                "locked_at": time.time(),
                "locked_by": str(os.getpid()),
                "locked_time": datetime.now().isoformat()
            }, f)
        return True
    except Exception:
        return False


def release_lock(lock_file: str = LOCK_FILE):
    """释放锁。"""
    try:
        if os.path.exists(lock_file):
            os.remove(lock_file)
    except Exception:
        pass


def is_locked(lock_file: str = LOCK_FILE) -> bool:
    """检查锁是否被持有。"""
    try:
        if not os.path.exists(lock_file):
            return False
        with open(lock_file, "r", encoding="utf-8") as f:
            lock_data = json.load(f)
        return time.time() - lock_data.get("locked_at", 0) < LOCK_TIMEOUT
    except Exception:
        return False