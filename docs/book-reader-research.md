# EPUB 与 PDF 阅读器：接入调研

范围仅限 EPUB 和 PDF：依赖边界、阅读位置、许可证、静态分发及现有项目的接入点。Readest 只用于观察集成方式，**不复制其代码、界面或构建产物，也不把它作为依赖**。下文保留调研判断；正式接入的验收结果见末尾。

**建议：EPUB 用原版 Foliate-js，PDF 直接用 Mozilla PDF.js。** 两者可共用「保存、恢复阅读位置」这一产品行为，但位置值应按格式区分：EPUB 存 CFI，PDF 存从 1 开始的文档页码。进度百分比用于展示或粗略跳转，不作为精确书签。

## Readest：参考应用，不是阅读库

- [Readest 的 `.gitmodules`][readest-submodules] 指向 `readest/foliate-js`，不是 `johnfactotum/foliate-js`；[子模块锁定在 `86522d9`][readest-fork]。分叉的 [PDF 适配器][fork-pdf] 使用构建别名 `@pdfjs` 和站点根路径 `/vendor/pdfjs/`。这些是 Readest 的集成约定，不是原版 Foliate-js 的部署要求。
- [Readest 阅读组件][readest-view] 动态导入 `foliate-js/view.js`，监听 `relocate` 并写入 `detail.cfi`，打开文档后用 `view.init({ lastLocation })` 恢复。组件同时负责应用的进度保存和同步；这些职责不随阅读引擎自动提供，Readest 的位置值也不应直接当作跨实现可移植的格式。
- [Readest 的 Next.js 配置][readest-next] 对非 Web 生产构建启用 `output: 'export'`（Tauri 路径）；Web 默认使用服务端输出，Docker 可选择 `standalone`。不能据此把完整的 Readest Web 应用当作可直接搬运的纯静态阅读器。

## EPUB：原版 Foliate-js

**依赖。** [`view.js`][foliate-view] 注册 `<foliate-view>`，EPUB 分支使用随仓库提供的 `vendor/zip.js` 和 `epub.js`；按版式选择 `paginator.js` 或 `fixed-layout.js`。PDF 分支才动态导入 `pdf.js`，所以 **EPUB 运行路径不需要加载 PDF.js**。这不代表构建工具会自动从产物剔除 PDF 分支：如果以整个 `view.js` 为入口，打包器仍可能产出该分支的 chunk。上游称「无硬依赖」也不等于没有第三方代码；[包清单][foliate-package] 将 zip.js、fflate 和用于生成 vendored 构件的 `pdfjs-dist` 列在开发依赖中。

**位置。** 打开同一份 EPUB 后，订阅视图层的 `relocate`，从 `event.detail.cfi`（也可从 `view.lastLocation.cfi`）取得可持久化的位置。恢复用 `view.init({ lastLocation: cfi })` 或 `view.goTo(cfi)`；目录项可用 `view.goTo(href)`，粗略跳转可用 `view.goToFraction(fraction)`。`Range` 是当前 DOM 对象，不持久化。[视图层][foliate-view] 会把渲染器的章内 `fraction` 换算为[全书进度][foliate-progress]；两个同名值不可混用。不要保存重排后会变化的屏幕页号，也不承诺 CFI 在另一个版本的 EPUB 中仍指向同一段落。

**静态分发。** [官方说明][foliate-readme] 明确可用静态 HTTP 服务打开 `reader.html` 浏览本地文件。实际分发要保留可达的 ESM 模块、动态导入和 vendor 资源，不能只复制 `view.js`；以选定构建的输出和网络请求为准。对于不可信 EPUB，上游明确要求配置 CSP 阻止书内脚本，不应只依赖 iframe sandbox。静态托管不等于支持直接双击 `file://`，也不等于已验证离线缓存。

**为什么不通过 Foliate-js 统一 PDF。** 原版 [`pdf.js` 适配器][foliate-pdf] 自带 PDF.js 入口、worker、样式、CMap 和标准字体，所查快照内的 vendored [PDF.js 版本为 `5.5.207`][foliate-vendored-pdf]，不是下面单独核对的 Mozilla `6.5.438`。适配器按 PDF 页生成零基 section，内部用 `getPage(i + 1)`，目录解析返回 section index；通用视图在没有 section CFI 时会合成 CFI。因此 Foliate PDF 的 CFI 是适配器坐标，不是 PDF 原生位置；也不应把该目录跳转当作保留了 PDF 页内目标坐标。

## PDF：直接使用 Mozilla PDF.js

**渲染层与查看器层。** [核心 API][pdf-api] 用 `getDocument(...).promise` 获取 `PDFDocumentProxy`，从 `numPages` 取页数，`getPage(pageNumber)` 从 **1** 开始，`getPageIndex(ref)` 则从 **0** 开始。`getPageLabels()` 返回的是显示标签（如罗马数字），不能当物理页号；`getOutline()`、`getDestination()` 用于解析目录和命名目标。只用渲染层时，当前页由宿主的 UI 管理，文档对象本身不记录用户浏览到哪一页。

**位置。** 使用 [PDFViewer 组件][pdf-viewer] 时，可读写 `currentPageNumber`、监听 `pagechanging`，在页面视图初始化后恢复页号。确实需要恢复页内视口时，再考虑 `updateviewarea` 的 `location.pdfOpenParams`（含页码，可含缩放和偏移），并用同版本 [PDFLinkService][pdf-links] 的 `setHash()` 恢复（传入不带 `#` 的参数）；目录则可用 `goToDestination()`。这些是 viewer 层的行为，不是 `PDFDocumentProxy` 的接口。页级恢复就够时，不必持久化缩放和坐标；同一文档的标签、页内位置和页号应分别处理。

**静态分发。** [官方发布页][pdf-release] 提供 generic 和 legacy viewer ZIP；要完整查看器时，使用该 ZIP 的 `web/viewer.html` 及其目录树。要自行提供 UI 时，使用 [`pdfjs-dist@6.5.438` 发布包][pdf-npm]；实查包中有 `build/pdf.mjs`、`build/pdf.worker.mjs`，以及 `web/pdf_viewer.mjs`、CSS 和 `legacy/` 对应构件，但没有完整的 `web/viewer.html`。入口与 worker 必须同版本、同构建变体；按[官方示例][pdf-example] 设置 `GlobalWorkerOptions.workerSrc`。自托管时按所选入口和文档所需保留 `cmaps/`、`standard_fonts/`、`wasm/`、`iccs/` 等资源，并按版本配置 `cMapUrl`、`standardFontDataUrl`、`wasmUrl`、`iccUrl`；完整查看器还应保留其 UI 资产和子目录。部署应验证实际 URL、子路径、ESM/worker MIME 和 CSP；文件 URL、跨源权限及部分请求则取决于部署与输入方式，不是「静态」二字就能保证。

## 接入 Video Parser 的建议

- **同一个应用，单独的书籍模块。** 在[现有导航](../frontend/src/features/navigation/navigation.ts)的「学习与任务」下加「书籍」，两个阅读器共用导入、书库、续读和笔记。视频学习页及视频 API 不改。
- **本地书库由后端管理。** 建议导入时复制文件到独立书库，按书 ID 管理原书和旁存数据；不把浏览器缓存作为唯一存档，也不把书伪装成 `project.json` 形式的视频项目。可复用[现有原子 JSON 写入惯例](../backend/video_parser/services/study.py)，不复用视频笔记的分集与秒数模型。书籍进度和笔记使用同一种按格式区分的位置：EPUB 的 CFI，PDF 从 1 开始的文档页码；与导入的书籍版本绑定，不把旧笔记静默套到替换后的文件上。
- **按生产环境验证离线资源。** [Vite 开发配置](../frontend/vite.config.ts)走代理，[FastAPI 生产入口](../backend/video_parser/web/app.py)显式挂载 `/assets`，而 [Windows 构建](../scripts/build-release.ps1)复制 `frontend/dist`。因此文件出现在 `dist` 不代表可通过 HTTP 访问。优先让阅读资源经生产静态路径提供；在安装包中验证 worker、字体、CMap 等按需请求都走本地服务。书籍文件通过受限的书 ID 接口读取，不把书库整目录挂成公开静态资源。EPUB 内容按不可信输入隔离，并验证不加载书内脚本和远程资源。

## 第一版验收

1. 在浏览器和 Windows WebView2 安装包中各跑一次：导入一本中文 EPUB 和一份 PDF，翻到指定位置、记录笔记，关闭并重启应用。两种格式都要恢复进度，点击笔记都要跳回记录位置；EPUB 再改字号验证重排后的定位，PDF 校验页码不受显示页标签影响。
2. 断开外网再打开导入的书，确认没有依赖 CDN。用中文教材 PDF 和扫描 PDF 覆盖字体与图像渲染；较大的 PDF 验证首屏和翻页，并按选定的读取方式检查 Range 请求行为。扫描版仅阅读和页级笔记，不做 OCR。
3. 验证旧视频仍可播放、续读与打开既有笔记。跨书与视频的「学习主题」、跨端同步、PDF 划词高亮留到基础流程验证之后。

## 许可证与验证边界

| 对象 | 核对结果 |
| --- | --- |
| Readest 应用 | [GNU AGPL v3][readest-license]。本项只引用上游事实，不复制应用源码、界面或分发产物；许可证判定不依据其 Foliate 分叉的许可证。 |
| 原版 Foliate-js | [MIT][foliate-license]，再分发时保留版权和许可文本。[上游第三方清单][foliate-readme] 另列 zip.js（BSD-3-Clause）、fflate（MIT）、PDF.js（Apache）；选择 vendored 文件时按实际分发内容分别处理。 |
| Mozilla PDF.js | [Apache-2.0][pdf-license]。分发时按第 4 节保留许可、适用声明及随包提供的 NOTICE（如有）；实际发布包另有 CMap、ICC、字体、WASM 等资源的许可文件，不能用顶层许可替代。 |

**已核实（静态检查）**：读取固定提交的 Readest、其 Foliate 分叉和原版 Foliate-js 源码及许可；对照 Mozilla `v6.5.438` API、查看器源码、官方 release 资产清单；流式列出同版本 npm tarball 的目录、模块和许可文件，未安装或解包到仓库。

**已核实（本仓库）**：对照了现有导航、视频学习数据结构、FastAPI 静态路由和 Windows 打包脚本；上面的书库和阅读器设计是接入建议，不是本仓库已实现的功能。

**已核实（临时原型，2026-11-30）**：在 Windows 的 Playwright Chromium 中，以临时本机 HTTP 服务加载测试生成的中文 EPUB 和三页 PDF，禁止页面向外网发请求。关闭并重启浏览器后，从临时浏览器存储恢复两个格式的续读位置，再跳到分别保存的笔记位置。EPUB 改字号后，两个 CFI 仍落在各自当前页的可见范围内；PDF 恢复到第 3 页、笔记回到第 2 页，均检测到对应文字和非空画布，PDF worker 与 CMap 从本机服务加载。接入时应等 EPUB 初始化完成再开始持久化位置，避免首屏定位事件覆盖已保存的进度；PDF 资源使用明确的本机 URL，避免由 worker 相对路径解析到错误目录。


**正式接入**：使用独立本地 `Books` 目录和真实书库 API，在 Vite 生产构建和 FastAPI 的实际静态路由上运行 `tests/browser/browser_books.py`。在拒绝外部请求的 Chromium 中验证两种格式均能导入、保存笔记、重新打开后恢复位置并回跳，且 PDF worker 和 CMap 由本机提供。Windows 安装包内的 WebView2、扫描与大型 PDF 的兼容性，以及 EPUB 内容隔离的完整覆盖仍未验证。

[readest-submodules]: https://github.com/readest/readest/blob/73d45abf73fdd3c0ca7142646e7f517806ea12bc/.gitmodules
[readest-fork]: https://github.com/readest/foliate-js/tree/86522d99b7ca972edb3a7bdf43706f8f15c9f1df
[fork-pdf]: https://github.com/readest/foliate-js/blob/86522d99b7ca972edb3a7bdf43706f8f15c9f1df/pdf.js
[readest-view]: https://github.com/readest/readest/blob/73d45abf73fdd3c0ca7142646e7f517806ea12bc/apps/readest-app/src/app/reader/components/FoliateViewer.tsx
[readest-next]: https://github.com/readest/readest/blob/73d45abf73fdd3c0ca7142646e7f517806ea12bc/apps/readest-app/next.config.mjs
[readest-license]: https://github.com/readest/readest/blob/73d45abf73fdd3c0ca7142646e7f517806ea12bc/LICENSE
[foliate-view]: https://github.com/johnfactotum/foliate-js/blob/78914aef4466eb960965702401634c2cb348e9b1/view.js
[foliate-package]: https://github.com/johnfactotum/foliate-js/blob/78914aef4466eb960965702401634c2cb348e9b1/package.json
[foliate-progress]: https://github.com/johnfactotum/foliate-js/blob/78914aef4466eb960965702401634c2cb348e9b1/progress.js
[foliate-readme]: https://github.com/johnfactotum/foliate-js/blob/78914aef4466eb960965702401634c2cb348e9b1/README.md
[foliate-pdf]: https://github.com/johnfactotum/foliate-js/blob/78914aef4466eb960965702401634c2cb348e9b1/pdf.js
[foliate-vendored-pdf]: https://github.com/johnfactotum/foliate-js/blob/78914aef4466eb960965702401634c2cb348e9b1/vendor/pdfjs/pdf.mjs#L24
[foliate-license]: https://github.com/johnfactotum/foliate-js/blob/78914aef4466eb960965702401634c2cb348e9b1/LICENSE
[pdf-api]: https://github.com/mozilla/pdf.js/blob/v6.5.438/src/display/api.js
[pdf-viewer]: https://github.com/mozilla/pdf.js/blob/v6.5.438/web/pdf_viewer.js
[pdf-links]: https://github.com/mozilla/pdf.js/blob/v6.5.438/web/pdf_link_service.js
[pdf-release]: https://github.com/mozilla/pdf.js/releases/tag/v6.5.438
[pdf-npm]: https://registry.npmjs.org/pdfjs-dist/6.5.438
[pdf-example]: https://github.com/mozilla/pdf.js/blob/v6.5.438/examples/learning/helloworld.html
[pdf-license]: https://github.com/mozilla/pdf.js/blob/v6.5.438/LICENSE
