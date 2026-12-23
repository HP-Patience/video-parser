# 页面用的开源库

放在这里，页面从本机服务（`/_vendor/…`）取，不从网上的 CDN 取：网络慢、连不上 CDN 时页面照样能用。

| 文件 | 库 | 版本 | 协议 |
|---|---|---|---|
| `mermaid.min.js` | [Mermaid](https://registry.npmjs.org/mermaid/13.0.0)：按需加载 ER 图、类图和状态图，使用官方 `dist/mermaid.min.js`，保留包内第三方声明 | 13.0.0 | MIT（`mermaid.LICENSE`） |
| `dagre.min.cjs` | [Dagre](https://github.com/dagrejs/dagre)：流程图和树图布局，含 Graphlib 4.1.0 | 3.1.5 | MIT（`dagre.min.js.LEGAL.txt`） |
| `marked.min.js` | [marked](https://github.com/markedjs/marked)：把 Markdown 变成网页 | 15.0.6 | MIT（`marked.LICENSE.md`） |
| `purify.min.js` | [DOMPurify](https://github.com/cure53/DOMPurify)：清理 AI 写的 HTML 和 SVG | 3.2.3 | Apache-2.0 或 MPL-2.0（`dompurify.LICENSE`） |
| `katex/` | [KaTeX](https://github.com/KaTeX/KaTeX)：显示公式（只带了 woff2 字体） | 0.16.11 | MIT（`katex/LICENSE`） |

Dagre 来自 [npm 官方发布包](https://registry.npmjs.org/@dagrejs/dagre/3.1.5) 的 `dist/dagre.min.js`，改名为 `.cjs`，把末尾的 source map 注释替换为 CommonJS 导出，使浏览器与 Node 能共用一个文件。

学习页的太阳／月亮按钮由 Vite 打包，包含 [Morphicons](https://www.morphicons.com/)（`morphicons.LICENSE`）和 [Lucide](https://lucide.dev/) 图标（`lucide.LICENSE`）。
