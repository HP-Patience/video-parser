"""Lifecycle for Vibe Learning, embedded in the React workspace through an iframe."""
from __future__ import annotations

import http.client
import json
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time
import urllib.request

from video_parser.core.paths import CACHE_DIR, ROOT

DATA_ROOT = CACHE_DIR / 'vibe-learning'
LOG_FILE = DATA_ROOT / 'server.log'
DEFAULT_PORTS = (4178, 4318)

_lock = threading.RLock()
_process: subprocess.Popen | None = None
_url = ''

# 回环探测不走系统代理，否则开着代理时会把本机请求转出去。
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _normalize(url: str) -> str:
    value = url.strip()
    return value if value.endswith('/') else value + '/'


def _probe(url: str) -> str:
    """Return the normalized URL when a Vibe Learning service answers /__vl."""
    base = _normalize(url)
    try:
        with _OPENER.open(base + '__vl', timeout=0.8) as response:
            payload = json.loads(response.read().decode('utf-8'))
    except (OSError, ValueError, http.client.HTTPException):
        return ''
    return base if isinstance(payload, dict) and payload.get('app') in {'vibe-learning', 'visual-learning'} else ''


def _node() -> str:
    executable = shutil.which('node') or shutil.which('node.exe')
    if not executable:
        raise RuntimeError('Vibe Learning 需要 Node.js 18 或更新版本。')
    return executable


def _app_root() -> Path | None:
    configured = os.getenv('VIBE_LEARNING_DIR', '').strip()
    candidates = [Path(configured)] if configured else []
    candidates += [
        ROOT / 'vibe-learning',
        ROOT.parent / 'vibe-learning',
        ROOT.parent.parent / 'vibe-learning',
        Path.home() / '.claude' / 'skills' / 'vibe-learning',
    ]
    for candidate in candidates:
        try:
            folder = candidate.expanduser().resolve()
        except OSError:
            continue
        if (folder / 'serve.mjs').is_file():
            return folder
    return None


def _port() -> int:
    try:
        value = int(os.getenv('VIBE_LEARNING_PORT') or 0)
    except ValueError:
        value = 0
    return value if 0 < value < 65536 else 4178


def _running_url() -> str:
    configured = os.getenv('VIBE_LEARNING_URL', '').strip()
    if configured:
        found = _probe(configured)
        if found:
            return found
    for port in DEFAULT_PORTS:
        found = _probe(f'http://127.0.0.1:{port}')
        if found:
            return found
    return ''


def _terminate() -> None:
    global _process, _url
    process, _process, _url = _process, None, ''
    if process and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()


def _start() -> str:
    global _process, _url
    if _process is not None and _process.poll() is not None:
        _process = None
        _url = ''
    if _process is not None and _url:
        return _url
    found = _running_url()
    if found:
        return found
    folder = _app_root()
    if folder is None:
        raise RuntimeError('没有找到 Vibe Learning 程序；可以用环境变量 VIBE_LEARNING_DIR 指定它的文件夹。')
    node = _node()
    port = _port()
    base = f'http://127.0.0.1:{port}/'
    DATA_ROOT.mkdir(parents=True, exist_ok=True)
    options = {
        'cwd': str(folder), 'env': dict(os.environ, VIBE_LEARNING_PORT=str(port)),
        'stdin': subprocess.DEVNULL, 'stdout': subprocess.DEVNULL, 'close_fds': True,
    }
    if os.name == 'nt':
        options['creationflags'] = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    with open(LOG_FILE, 'ab') as log:
        options['stderr'] = log
        _process = subprocess.Popen([node, str(folder / 'serve.mjs'), 'run'], **options)
    try:
        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            if _process.poll() is not None:
                raise RuntimeError('Vibe Learning 服务未能启动。')
            found = _probe(base)
            if found:
                _url = found
                return found
            time.sleep(0.1)
        raise RuntimeError('Vibe Learning 服务启动超时。')
    except Exception:
        _terminate()
        raise


def entry_url() -> str:
    with _lock:
        return _start()


def stop() -> None:
    with _lock:
        _terminate()
