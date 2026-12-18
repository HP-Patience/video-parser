"""Lifecycle for the full task app embedded by the React workspace."""
from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time

from video_parser.core.paths import CACHE_DIR, ROOT

APP_ROOT = ROOT / 'todo_app'
SERVER = APP_ROOT / 'server.js'
DATA_ROOT = CACHE_DIR / 'todo-app'
DATA_DIR = Path(os.getenv('VIDEO_PARSER_TODO_DIR') or DATA_ROOT / 'data').resolve()
PORT_FILE = DATA_DIR / 'port.txt'
LOG_FILE = DATA_ROOT / 'server.log'

_lock = threading.RLock()
_process: subprocess.Popen | None = None
_url = ''


def _node() -> str:
    executable = shutil.which('node') or shutil.which('node.exe')
    if not executable:
        raise RuntimeError('待办清单需要 Node.js 18 或更新版本。')
    return executable


def _running() -> bool:
    return bool(_process and _process.poll() is None and _url)


def command(action, payload, *, source='cli'):
    if not isinstance(payload, dict):
        raise ValueError('待办参数必须是 JSON 对象。')
    result = subprocess.run([_node(), str(APP_ROOT / 'commands.mjs')], cwd=APP_ROOT,
                            env=dict(os.environ, DIDA_DATA_DIR=str(DATA_DIR)),
                            input=json.dumps({'action': action, 'payload': payload, 'source': source}, allow_nan=False),
                            encoding='utf-8', capture_output=True, timeout=20,
                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if not result.stdout:
        raise RuntimeError('待办命令执行失败，请检查本机 Node.js 和待办文件。')
    response = json.loads(result.stdout)
    if result.returncode:
        if response.get('conflict'):
            raise BlockingIOError(response['error'])
        raise ValueError(response['error'])
    return response


def _start() -> str:
    global _process, _url
    if _running():
        return _url
    if _process and _process.poll() is None:
        _process.terminate()
        try:
            _process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            _process.kill()
        _process = None
    if not SERVER.is_file():
        raise RuntimeError('待办清单应用文件不完整。')
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    DATA_ROOT.mkdir(parents=True, exist_ok=True)
    PORT_FILE.unlink(missing_ok=True)
    env = dict(os.environ, DIDA_DESKTOP_CHILD='1', DIDA_PORT='0',
               DIDA_DATA_DIR=str(DATA_DIR), PYTHONUTF8='1')
    options = {
        'cwd': str(APP_ROOT), 'env': env, 'stdin': subprocess.PIPE,
        'stdout': subprocess.DEVNULL, 'close_fds': True,
    }
    if os.name == 'nt':
        options['creationflags'] = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    with open(LOG_FILE, 'ab') as log:
        options['stderr'] = log
        _process = subprocess.Popen([_node(), str(SERVER)], **options)
    try:
        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            if _process.poll() is not None:
                raise RuntimeError('待办清单服务未能启动。')
            try:
                port = int(PORT_FILE.read_text(encoding='utf-8').strip())
            except (OSError, ValueError):
                time.sleep(.05)
                continue
            _url = f'http://127.0.0.1:{port}/'
            return _url
        raise RuntimeError('待办清单服务启动超时。')
    except Exception:
        if _process.poll() is None:
            _process.terminate()
            try:
                _process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                _process.kill()
        _process = None
        raise


def entry_url() -> str:
    with _lock:
        return _start()


def stop() -> None:
    global _process, _url
    with _lock:
        process, _process, _url = _process, None, ''
        if process and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
