"""
Chat Copilot - 启动入口
启动前自动关闭已运行的旧实例（同端口进程），保证单实例运行。
如果旧页面仍存在（通过WS重连检测），不打开新浏览器页面。
"""
import asyncio
import json
import logging
import os
import signal
import subprocess
import sys
import threading
import webbrowser

# 确保能找到同目录模块
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def kill_existing(port):
    """关闭占用同端口的旧进程"""
    import platform
    import tempfile
    import time
    system = platform.system()
    try:
        if system == "Windows":
            for attempt in range(3):
                result = subprocess.run(
                    f'netstat -ano | findstr ":{port} " | findstr "LISTENING"',
                    shell=True, capture_output=True, text=True
                )
                pids = set()
                for line in result.stdout.strip().splitlines():
                    parts = line.strip().split()
                    if parts:
                        pids.add(parts[-1])
                if not pids:
                    print(f"  端口 {port} 已释放")
                    return
                for pid in pids:
                    if pid and pid != str(os.getpid()):
                        print(f"  关闭旧进程 PID={pid}")
                        # 沿进程树向上遍历找到所有 cmd.exe 窗口并先关掉
                        try:
                            ps_script = (
                                f'$id = {pid}\n'
                                'while ($id -and $id -ne 0) {\n'
                                '  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id" | Select-Object ProcessId, ParentProcessId, Name\n'
                                "  if ($p.Name -eq 'cmd.exe') { Stop-Process -Id $p.ProcessId -Force; Write-Host 'closed cmd window PID=' $p.ProcessId }\n"
                                '  $id = $p.ParentProcessId\n'
                                '}'
                            )
                            ps_file = os.path.join(tempfile.gettempdir(), f'_cc_kill_{pid}.ps1')
                            with open(ps_file, 'w', encoding='utf-8') as f:
                                f.write(ps_script)
                            ps_result = subprocess.run(
                                ['powershell', '-NoProfile', '-File', ps_file],
                                capture_output=True, text=True, timeout=10
                            )
                            try:
                                os.remove(ps_file)
                            except Exception:
                                pass
                            if ps_result.stdout.strip():
                                print(f"  {ps_result.stdout.strip()}")
                            if ps_result.stderr.strip():
                                print(f"  [ps stderr] {ps_result.stderr.strip()}")
                        except Exception as e:
                            print(f"  关闭CMD窗口失败: {e}")
                        subprocess.run(f'taskkill /F /T /PID {pid}', shell=True, capture_output=True)
                time.sleep(1.5)
            result = subprocess.run(
                f'netstat -ano | findstr ":{port} " | findstr "LISTENING"',
                shell=True, capture_output=True, text=True
            )
            if result.stdout.strip():
                print(f"  [警告] 端口 {port} 仍被占用，启动可能失败")
        else:
            result = subprocess.run(
                f'lsof -ti tcp:{port}',
                shell=True, capture_output=True, text=True
            )
            pids = set()
            for line in result.stdout.strip().splitlines():
                pid = line.strip()
                if pid and pid != str(os.getpid()):
                    pids.add(pid)
            for pid in pids:
                print(f"  关闭旧进程 PID={pid}")
                try:
                    os.kill(int(pid), signal.SIGTERM)
                except ProcessLookupError:
                    pass
    except Exception as e:
        print(f"  检测旧进程时出错: {e}")


def check_frontend_and_open(host, port):
    """等待旧页面WS重连，如果重连成功则不开新页面"""
    import time
    import urllib.request

    url = f"http://{host}:{port}"
    try:
        print(f"  正在等待后端就绪：{url}", flush=True)
        # 先等 uvicorn 就绪。首次安装或低性能机器上导入依赖可能偏慢，所以多等一会。
        for i in range(15):
            try:
                urllib.request.urlopen(f"{url}/api/status", timeout=2)
                print("  后端已就绪", flush=True)
                break
            except Exception as e:
                print(f"  [{i+1}/15] 等待后端启动中... {e}", flush=True)
                time.sleep(1)
        else:
            print("  后端暂未响应，仍尝试打开浏览器", flush=True)
            open_browser(url)
            return

        # 轮询等待旧页面 WS 重连（最多 8 秒）
        for i in range(8):
            time.sleep(1)
            try:
                req = urllib.request.urlopen(f"{url}/api/status", timeout=2)
                data = json.loads(req.read())
                fc = data.get("frontend_connected", False)
                print(f"  [{i+1}s] frontend_connected={fc}", flush=True)
                if fc:
                    print("  检测到旧页面已重连，不打开新页面", flush=True)
                    print(f"  如需新开页面，请手动访问：{url}", flush=True)
                    return
            except Exception as e:
                print(f"  [{i+1}s] 检查失败: {e}", flush=True)

        print("  超时未检测到旧页面，打开浏览器", flush=True)
        open_browser(url)
    except Exception as e:
        print(f"  [WARN] 自动打开浏览器线程异常：{e}", flush=True)
        print(f"  请手动访问：{url}", flush=True)


def open_browser(url):
    """打开浏览器；webbrowser 失败时用 Windows start 兜底。"""
    print(f"  正在打开浏览器：{url}", flush=True)
    opened = False
    try:
        opened = bool(webbrowser.open(url, new=2))
        print(f"  webbrowser.open 返回：{opened}", flush=True)
    except Exception as e:
        print(f"  webbrowser.open 失败：{e}", flush=True)

    if opened:
        return

    if os.name == "nt":
        try:
            subprocess.Popen(['cmd', '/c', 'start', '', url], shell=False)
            print("  已使用 Windows start 命令打开浏览器", flush=True)
            return
        except Exception as e:
            print(f"  Windows start 打开失败：{e}", flush=True)

    print(f"  自动打开失败，请手动访问：{url}", flush=True)


if __name__ == "__main__":
    # Configure logging
    logging.basicConfig(
        level=logging.INFO,
        format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
        filename='debug.log',
        filemode='w'
    )
    host = os.getenv("COPILOT_HOST", "127.0.0.1")
    port = int(os.getenv("COPILOT_PORT", "8765"))

    print("=" * 50)
    print("  Chat Copilot 后端服务")
    print(f"  地址: http://{host}:{port}")
    print(f"  API文档: http://{host}:{port}/docs")
    print("  如果浏览器没有自动打开，请手动复制上面的地址访问")
    print("=" * 50)

    # 关闭旧实例
    kill_existing(port)

    # 等旧页面重连后再决定是否开浏览器
    threading.Thread(target=check_frontend_and_open, args=(host, port), daemon=True).start()

    from chat_api import app
    import uvicorn
    uvicorn.run(app, host=host, port=port)
