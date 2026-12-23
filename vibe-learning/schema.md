# 文件格式

数据目录：`~/.vibe-learning/`（环境变量 `VIBE_LEARNING_HOME` 可以换）。

| 文件 | 谁写 | 内容 |
|---|---|---|
| `profile.json` | 学习者（可选） | `{"learner": "学习者是谁、喜欢怎么学"}`，新开的项目都带上这段；没有就用默认的 |
| `settings.json` | 旧版设置（可选） | 原 Claude 版的 `readAnywhere` 设置，Codex 版不读取 |
| `composer-settings.json` | Vibe Learning 设置页（可选） | `{"model": null, "effort": null}`。非空值覆盖本机 Codex 的问答默认值；`null` 表示不覆盖。权限模式保存在浏览器本地，跟随 Codex Composer 的三档菜单 |
| `server.log` | 服务 | 日志 |
| `<slug>/topic.json` | 首页开项目时服务写，后台开题再补全 | 项目名、学习者、资料在哪、底稿、起步问题 |
| `<slug>/data/qa/<id>.json` | 页面写 | 一次问答 |
| `<slug>/data/learning.json` | 服务 | 复述中学习者自己讲出来的、带来源的学习证据；没有就没有这个文件 |
| `<slug>/data/knowledge-map.json` | 服务 | 用户点击整理后生成的知识关系图快照；失败时不覆盖旧图 |
| `<slug>/data/toc-titles.json` | 服务 | 可选：问答 ID 到 AI 目录短标题的对应表，不改问答原文件 |
| `<slug>/files/` | 页面上的 AI 写 | 学习者让它存下的资料（Markdown） |
| `<slug>/media/`、`<slug>/source/` | 做课程的工具 | 只有课程项目有：笔记里的截图；老师的原话，一块一份 |
| `_course/…` | 做课程的工具 | 只有课程项目有。下划线开头，不算项目 |
| `_deleted/<日期时间>-<slug>/` | 服务 | 首页上删掉的项目，整个挪到这里，首页不再列。挪回数据目录、去掉前面的日期时间就找回来了。下划线开头，不算项目 |
| `_deleted/<slug>-备注/qa/<id>.json` | 服务 | 学习页上删掉的备注（连同挂在它下面的备注），每个问答挪到这里。挪回 `<slug>/data/qa/` 就找回来了 |

学习页不再生成 `index.html`：服务每次打开都用 `template.html` 现场生成。以前留下的 `index.html`、`meta.json` 没用了，留着不影响。

学习者的问答和资料，不改不删，除非学习者要求。改数据前先看清每个文件是谁写的，学习者可能刚在页面上问过。

## topic.json

```jsonc
{
  "schema": 2,
  "slug": "mvs1j7ovsvz",             // 小写字母、数字、连字符；和目录名一样
  "title": "VS Code 怎么用",          // 主题名，短
  "scope": "这次想弄懂什么，一句话",
  "learner": "学习者是谁、会什么、为什么学、喜欢怎么学",
  "sources": [                        // 页面上的 AI 需要事实时去读、去查的地方；路径写绝对路径
    { "path": "/Users/me/Projects/my-site", "note": "他自己的代码，主要逻辑在哪个文件" },
    { "url": "https://code.visualstudio.com/docs", "note": "官方文档" }
  ],
  "brief": "底稿：整理好的事实、数字、学习者自己的情况。页面上的 AI 每次都会读到",
  "starters": ["可以从这里问起的问题，2 到 4 个"],
  "createdAt": "2026-10-27T00:00:00.000Z",
  "preparing": true,                  // 只在刚开的项目上：后台还在起标题、写底稿；写好了就去掉
  "course": {                         // 只有课程项目有（做课程的工具写，公开版不带这个工具）：一门视频课的一集
    "id": "python",                   // 课的 id：同一门课的几集写一样的，首页按它收成一张卡片，这门课的页在 /_course/<id>/
    "name": "某门课", "no": 1, "total": 9, "teacher": "谁讲的",
    "duration": "2:02:28",            // 视频多长
    "video": "/Users/me/Movies/…/01.mp4"  // 视频文件；页面从 <slug>/video 播放，能拖进度条
  }
}
```

`sources` 里有敏感文件（密钥、密码）时，在 `note` 里写明「只看结构，不写出来」。

## data/qa/<id>.json：一次问答

```jsonc
{
  "id": "q1a17c555744",               // 和文件名一样
  "at": "2026-10-27T00:00:00.000Z",
  "q": "学习者的问题",
  "thread": "mvqp1x2abc",              // 可选：在哪条备注那一页里；没有就是开头那一页
  "anchor": { "qa": "<问答 id>", "start": 30, "end": 38, "text": "选中的那段" },  // 只有一条备注的第一个问答有：从哪个问答的回答里、哪一段长出来
  "retell": { "qa": "<问答 id>" },      // 只有一页复述的第一个问答有：复述的是哪个回答。复述页也用 thread 记一页，但不挂在原文下面
  "revisionOf": "<问答 id>",            // 可选：这是从哪一版回答重新生成出来的
  "revisionKind": "diagram|full",       // 可选：现在只生成示意图版或完整回答版；旧数据里的 text 保留，但页面不再显示或生成
  "revisionBlock": 1,                    // 可选：diagram 重生成时替换的 blocks 下标
  "lesson": { "part": "learn", "no": 2, "from": 1260, "to": 3900, "raw": "/…/source/块2 ….md" },
                                       // 只有课程项目的笔记有（做课程的工具写）：part 是 pre（预习）、learn（学）、review（复习）；
                                       // 学的那几块还有第几块、视频里从几秒到几秒、这一块老师原话的文件。笔记不算学习者问的问题
  "near": "<笔记的问答 id>",            // 只在课程项目开头那一页上学习者问的问题上：问的时候正在看笔记的哪一块，回答就接在那一块后面
  "color": "red",                      // 可选，只在带 anchor 或 retell 的那个问答上：学习者给这一页（这条备注）标的颜色，red、pink、coral、orange、brown、sand、lime、green、mint、teal、cyan、sky、indigo、violet、purple、magenta、gray、slate 之一
  "blocks": [                          // 回答本身：text、view、saved，格式见 answer-spec.md。课程的笔记里还有 img、fold 和一步一张图的 steps，见下面
    { "t": "text", "md": "……" },
    { "t": "view", "kind": "flow", "…": "…" }
  ],
  "interrupted": true,                 // 可选：回答中途断了，存下的是收到的部分
  "progress": {                       // 可选：处理用时和公开活动；不计入正文或标记位置
    "seconds": 63,
    "items": [{ "kind": "web", "id": "item_1", "state": "completed", "text": "查询词" }, { "kind": "message", "text": "公开进度消息" }]
  },
  "marks": [                           // 可选：学习者在这个回答里标黄的地方
    { "start": 12, "end": 40, "text": "标记的原文" }  // 在回答文字（textContent）里的位置；对不上时按原文找
  ],
  "qmarks": [                          // 可选：学习者在自己的问题里标黄的地方，位置算在问题文字 q 里
    { "start": 0, "end": 4, "text": "标记的原文" }
  ]
}
```

### 语义图

回答中的流程、时序、层级和逐项对比可以使用语义图。它保留教学模型，不保存坐标；页面打开时再生成 SVG。旧回答里的自由 SVG 继续有效。

```jsonc
{
  "t": "view",
  "kind": "flow",                    // flow、sequence、tree、compare、er、class 或 state
  "format": "semantic",
  "title": "浏览器如何拿到数据",
  "alt": "浏览器经过服务器获取数据",
  "data": {
    "nodes": [
      { "id": "browser", "label": "浏览器", "explain": "发起请求" },
      { "id": "server", "label": "服务器", "explain": "处理请求" }
    ],
    "edges": [
      { "from": "browser", "to": "server", "label": "发送请求" }
    ]
  }
}
```

`flow` 和 `sequence` 使用 `nodes`、`edges`；`tree` 使用节点的 `parent`；`compare` 使用 `items`、`rows`。节点 id 必须唯一，关系只能指向已有节点。语义图校验失败时，服务会保留文字并放弃该图，不阻断整条回答。

`er`、`class`、`state` 沿用 `format: "semantic"` 和 `data.nodes`、`data.edges`。只保存结构化数据，不保存 Mermaid 代码。节点有唯一的 `id` 和 `label`，边用 `from`、`to` 引用节点，名称和边标签为 1 到 60 字的单行文字。每图最多 16 个节点、1 到 24 条边。示例见 [回答格式](answer-spec.md#专业语义图页面用-mermaid-排版)。

- `er`：节点可带 `fields` 字符串数组（例如 `int id PK`、`int user_id FK`）。边必须有 `label` 和 `relation`，左端从 `||`、`|o`、`}o`、`}|` 选，右端从 `||`、`o|`、`o{`、`|{` 选，中间为 `--` 或 `..`。
- `class`：节点可带 `members` 字符串数组（例如 `+save()`）。边的 `relation` 为 `inherits`、`implements`、`association`、`dependency`、`composition` 或 `aggregation`，`label` 可选。每节点最多 12 个字段或成员，每项最多 80 字。
- `state`：边表示状态转换，`label` 为触发事件，可省略。

`blocks` 里复述页上的自由图（`kind: "draw"`）和语义图，学习者点了「收进思维模型」，会多一个 `"kept": "<收进来的时间>"`，首页的「思维模型」一栏就列这些图；再点一下取消，字段删掉。

一步步翻的图（`kind: "steps"`，「上一步」「下一步」翻）有两种写法。每一页的话有两种放法：`say` 是已经画在图里的那句话的纯文字，页面上不另显示，只给目录、搜索和后面的回答读（边讲边画）；`md` 是旧写法，显示在图上面。

- 页面上的 AI 回答用的：只有一张完整的图，`{"t":"view","kind":"steps","title":"……","alt":"……","steps":[{"say":"第 1 页图里那句话"},{"say":"……"}],"svg":"<svg…>"}`。图里的东西标 `data-step="2"`（第 2 页起出来）或 `data-step="2-3"`（只在第 2 到 3 页），翻到哪页亮到哪；不标的一直在。图里的话包在 `data-say="3"` 里：第 3 页出来，翻过去以后变淡。
- 课程笔记用的（做课程的工具写）：一页一张图，`steps` 里每页带自己的 `svg`：`{"t":"view","kind":"steps","title":"……","alt":"……","steps":[{"svg":"<svg…>","say":"这一页图里那句话"}]}`。前面几页的话变淡，画图时就画好。

课程笔记里另外两种块（只有做课程的工具写，页面上的 AI 不用）：

- `{"t":"img","items":[{"src":"media/文件名.jpg","caption":"说明"}]}`：一排截图，点了看大图。
- `{"t":"fold","kind":"raw"|"quiz","title":"……","md":"……"}`：折起来的一段。raw 是老师原话，quiz 是自测题（标题是题目，点开是答案）。

文字里的时间（`0:41`、`0:41:12`，时:分 或 时:分:秒；`0:21–1:05` 算一个）在课程项目里会变成能点的链接，点了视频跳过去。

一页复述也是 `thread` 相同的一串问答，第一个带 `retell`。它在复述合集下面，不在原文那一页的侧栏里。

## data/learning.json：学习证据

这是服务从复述回答的隐藏 `evidence` JSON 行里追加的项目级记录。普通提问、只说「我懂了」、回答中断和重新生成不会写入。

```jsonc
{
  "schema": 1,
  "entries": [
    {
      "id": "le-abc123",
      "at": "2026-12-18T08:00:00.000Z",
      "concept": "闭包",
      "state": "partial", // correct、partial 或 misconception
      "note": "能解释函数记住外层变量，但没讲清变量为什么还活着",
      "qa": "产生这条判断的复述问答 id",
      "sourceQa": "被复述的原回答 id",
      "thread": "复述页 id"
    }
  ]
}
```

页面只把和当前问题有关的少量证据带给 AI。证据是某次复述的依据，不是永久的掌握结论；同一概念的新记录会保留旧记录，但回答时优先使用最新一条。

## data/knowledge-map.json：知识关系图

这是服务根据项目里的学习证据和思维模型，按需调用 AI 整理出的快照。它不替代记录提问过程的地图，也不会在每次提问后自动重画。

```jsonc
{
  "schema": 1,
  "generatedAt": "2026-12-19T08:00:00.000Z",
  "basisDigest": "这次使用的证据和思维模型摘要",
  "nodes": [{
    "id": "closure",
    "name": "闭包",
    "summary": "函数能使用定义它的外层作用域里的变量",
    "candidates": ["c2"],
    "sources": ["产生证据的问答 id"],
    "state": "partial"
  }],
  "edges": [{
    "from": "closure",
    "to": "scope",
    "type": "needs",
    "note": "先理解作用域，才能说明闭包保存了哪个变量环境",
    "source": "关系两端已有问答 id"
  }]
}
```

知识图至少有 5 个带证据的不同概念才允许整理。关系类型只有 `needs`、`contains`、`contrasts`、`causes`，每条关系都要有原因和已有问答来源。`state` 由服务根据最近学习证据填写，不由 AI 判断。具体输出约定见 `knowledge-spec.md`。

一条备注就是 `thread` 相同的一串问答；它挂在 `anchor.qa` 那个问答的回答上，那个问答在哪一页，备注就在哪一页的侧栏里。备注里还能再长备注，一层层下去。

旧版本留下的字段（`topic.json` 的 `root`、`base`；问答里的 `tier`、`focus`、`angles`、`ctx`、`pano`、`extra`；`data/meta/map.json`）页面不再用，留着不影响。问答里的 `extra` 还会接在原回答后面显示。
