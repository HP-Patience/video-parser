# Vibe Learning 嵌入设计

把 Vibe Learning 学习页作为“学习与计划”里的一个页面嵌进工作台。程序本体放在本仓库的 `vibe-learning/` 里，外层用 iframe 加载它。

## 怎么接

- **前端**：`frontend/src/features/vibe/VibeLearningPage.tsx` 通过 `/api/workspace/vibe-learning/entry` 取到地址，用 iframe 加载。沿用「待办清单」的嵌入方式，外层保留现有侧栏和顶栏，里面是完整的 Vibe Learning 页面。
- **后端**：`backend/video_parser/services/vibe_learning.py` 先探测已经在运行的 Vibe Learning（`VIBE_LEARNING_URL`、4178、4318）；没有再自动启动本机程序（`node serve.mjs run`）。进程归工作台管理，工作台关闭时一起停掉；本来就在运行的实例不动。
- **找程序**：优先用 `VIBE_LEARNING_DIR`，否则先用本仓库的 `vibe-learning/`，再找相邻目录和 `~/.claude/skills/vibe-learning`。默认端口 4178，可用 `VIBE_LEARNING_PORT` 指定。
- **主题**：首次加载用 `?theme=` 带上当前明暗，之后用 `postMessage({ type: 'video-parser-theme', theme })` 同步。外层换主题时不改 iframe 的地址，避免重载把正在输入的内容冲掉。
- **数据**：学习记录仍在 Vibe Learning 自己的数据目录（默认 `~/.vibe-learning/`），不并入工作台的项目库；这是第一版有意的边界。
- **代码副本**：`vibe-learning/` 是 Vibe Learning 的运行代码和前端源码副本（含 `frontend-build/`、`vendor/` 和 MIT `LICENSE`），从上游同步时覆盖这些文件即可；不用复制 `.git`、`node_modules`、`docs/`、`mac/`、`skills/`。

## 边界

- 需要本机有 Node.js 18+ 和可用的 Codex CLI；缺少时页面显示错误，不自动安装。
- 只适用于桌面和浏览器版。Android WebView 里起不了本地 Node 服务，不在这版范围内。
- 外层的中英文切换不会翻译 iframe 里的 Vibe Learning 页面（它目前只有中文）。
