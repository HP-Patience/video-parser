# Vibe Learning（video-parser 内置副本）

这里是 Vibe Learning 的运行代码和前端源码，供 video-parser 的「学习与计划 → Vibe Learning」页面使用。video-parser 的后台会优先启动这份，不依赖外面的 `E:\项目管理\vibe-learning`。

## 怎么运行

- 页面入口：video-parser 侧栏的「学习与计划 → Vibe Learning」。
- 后台：`backend/video_parser/services/vibe_learning.py` 用 `node serve.mjs run` 启动本目录，默认端口 4178。
- 依赖：本机 Node.js 18 或更新版本；问答还需要可用的 Codex CLI。
- 学习记录：默认放在 `~/.vibe-learning/`，可用 `VIBE_LEARNING_HOME` 改；和独立版 Vibe Learning 共用同一份数据。

## 改了以后

- 页面和回答格式：直接改 `template.html`、`home.html`、`answer-spec.md`、`topic-spec.md` 等文件，开着页面两秒内自己刷新。
- 样式或设置页：改 `frontend/` 后，在本目录运行 `npm ci`（首次）和 `npm run build`，更新 `frontend-build/`。
- 这份副本只带运行和前端构建需要的文件；测试（`npm test`、`check.mjs`）和 Mac 安装脚本留在上游 vibe-learning 仓库。

## 从上游同步

需要时从 vibe-learning 根目录覆盖这些内容：根目录的运行文件（`*.mjs`、`*.md`、`*.html`）、`package.json`、`package-lock.json`、`vite.config.mjs`、`frontend/`、`frontend-build/`、`vendor/`、`LICENSE`。不用复制 `.git`、`node_modules`、`docs/`、`mac/`、`skills/`。

## 协议

MIT，见 `LICENSE`；`vendor/` 里的开源库许可见 `vendor/README.md`。
