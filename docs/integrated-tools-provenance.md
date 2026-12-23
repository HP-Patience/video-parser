# 集成工具来源与许可边界

本次在用户授权下将四个本机工具和子应用的必要实现并入 video-parser，保留原项目代码及已有版权声明。没有合并 Git 历史、初始化子仓库、提交或推送。

| 来源 | 基准提交 | 纳入内容 |
|---|---|---|
| Celyn-number2/whisper-desk | `05b4c7a2bd44474e215a49d28c8d9db6917c5c2e` | CLI、CUDA 运行时、固定模型清单、6 项 CLI 测试 |
| Celyn-number2/bili_substitle_download | `9296830b216bdd477946c8f512d0368ed43fd6ba` | 字幕工作进程、三件套校验器、2 项校验器测试；含本机会话中已实现的无头适配 |
| 滴答清单 · 今天双视图 | 本地目录快照，未关联 Git 仓库 | 待办双视图应用、本地 Node 数据服务、原 `data/store.json` 初始快照和 MIT 许可 |
| Tasihi89/vibe-learning | 本地工作副本，基准提交 `4f5648b`（含本次 iframe 主题同步改动） | 本地 Node 学习服务、页面模板与回答/开题规格、`frontend/` 源码、`frontend-build/`、`vendor/`、MIT 许可 |

目的路径分别为 `backend/video_parser/integrations/whisper/`、`backend/video_parser/integrations/bilibili/`、`todo_app/` 和 `vibe-learning/`。新增适配包括项目内资源路径、工作台扫码登录缓存、固定无头执行、待办应用按需启动及主项目服务调用。

没有引入两个工具原来的 Gradio / Flask Web 界面、启动器、远程 .git、个人 agent 配置或旧服务端。原 B站工具中针对退休 Flask 服务的测试不属于新的执行路径，因此不移入；新的工作台服务测试和集成测试覆盖实际采用的路径。

待办应用保留其任务双视图前端和 Node 本地服务，由当前工作台按需启动并在“待办清单”页面内嵌。角色、等级、金币、奖励及兑换相关代码和资源已按后续需求移除。运行数据写入项目 `cache/todo-app/`，首次启动使用 `todo_app/seed-store.json`；原桌面目录不参与运行。其根目录 `LICENSE` 已随代码保留为 `todo_app/LICENSE`，版权归 `Celyn-number3`，适用 MIT 许可。

Vibe Learning 保留独立的 Node 本地服务，由工作台按需启动并在「Vibe Learning」页面内嵌。副本只带运行代码、页面模板与规格、`frontend/` 源码、`frontend-build/` 和 `vendor/`，不带上游的测试、`docs/`、Mac 安装脚本、`.git` 或 `node_modules`。学习记录写入 `~/.vibe-learning/`（可用 `VIBE_LEARNING_HOME` 改），不随仓库提交。上游仓库自带 MIT 许可，已保留为 `vibe-learning/LICENSE`，版权归 `Tasihi89`；`vibe-learning/vendor/` 里的开源库各带许可文件（清单见 `vibe-learning/vendor/README.md`），其中 `vl-original-composer.js` 是 MIT + Commons Clause License Condition v1.0（版权声明在文件头部，再分发前需核对条款）。

**许可状态：**检查两个工具仓库根目录及浅层源码目录，未发现明确 LICENSE / COPYING 文件。因此不能仅因它们位于本仓库就认定自动适用本仓库的 MIT 许可。本次是用户授权的本机整合；公开发布、再分发或替其授予许可证前，应由用户确认其著作权归属与授权。没有删除或伪造上游许可声明。待办应用里的 AppestInter 字体（`todo_app/public/fonts/`）取自 dida365 网页端资源，原注释写明仅本地使用；随发布包再分发前需确认字体授权。Vibe Learning 的 `vl-original-composer.js` 带 Commons Clause 限制，发布前也要核对。

第三方 Python 包及其依赖仍受各自许可证约束；安装后的许可资料随包保存在本机运行环境中。模型沿用原固定清单，对应 Hugging Face 仓库 `dropbox-dash/faster-whisper-large-v3-turbo`，revision `0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf`；再分发模型需另行核对模型及上游权重许可。

模型、虚拟环境、NVIDIA DLL、Chromium、Cookie、字幕及其他个人数据留在 Git 忽略的资源/数据目录，不随发布包分发；`todo_app/data/` 里已保存的本机待办快照同样不进入发布包。
