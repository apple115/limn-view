# limn / view

基于 **Bun + TypeScript + limn-hl** 的多仓库极速代码查看与微调服务。为 Artideck 文档、评审记录和 Agent 生成的**直达链接**而设计：点开链接即定位到仓库、文件、行号和关键词；默认只读、极速高亮；需要改几行时再按需加载 Vim 编辑器。

- 只读浏览 **80%+**：服务端用 [limn-hl](https://github.com/ekesti/limn) 做词法高亮，浏览器只拿到接近纯 HTML 的行，不常驻编辑器。
- 修改 **偶尔发生**：点击「编辑」或按 `E` 才动态加载 CodeMirror 6 + Vim 键位（约 960 KB minified / 336 KB gzip），保存后写回磁盘并刷新只读视图与 Diff。
- 零重型前端构建：`public/index.html`、`public/styles.css`、`public/app.js` 原样提供，没有前端打包步骤。

## 功能

| 模块 | 能力 |
| --- | --- |
| 多仓库 | 启动时扫描工作区父目录下的 git 仓库，或用配置文件 / 环境变量指定命名映射；顶部下拉切换，URL 与浏览器历史保留 `repo` 上下文 |
| 文件定位 | `fd` 按路径过滤；`⌘P` / `Ctrl+P` 快速打开文件 |
| 文件树 | 顶部「文件」按钮可切换的折叠式停靠侧栏：默认折叠，直达链接以全宽代码区打开；点开后与代码区并排（无遮罩），点击文件保持展开以便连续浏览，当前文件高亮；目录懒加载，点 `×` / `Esc` 或再点按钮收起。窄屏改为覆盖抽屉，选文件后自动收起 |
| 代码高亮 | `limn-hl` 词法分析与配色，按行输出行号 + 安全 HTML；CRLF、空文件、无尾换行均按行对齐 |
| 深色模式 | 顶部「深色/浅色」按钮切换；默认跟随系统 `prefers-color-scheme`，手动选择后存入 `localStorage`(`limn-view:theme:v1`) 并跨标签页同步。语法配色走 `limn.css` 的 `--limn-*` 变量（浅色 `oneLight` / 深色 `everforestDark`），切换即时生效、无需重新请求文件，Vim 编辑器共用同一套变量 |
| 架构文档分屏 | 仓库内放一份预设组件 JSON（`*.limn-doc.json`），顶栏「文档」或链接 `doc=` 打开后与代码区左右分屏；架构图 / 流程图 / 活动图等预设组件的节点可点击，在右侧代码区定位行而不离开文档；主题与代码区共用同一套 CSS 变量，深浅色自动同步；面板宽度可拖拽、窄屏变抽屉 |
| 直达链接 | `repo`、`path`、`line`、`lines`、`q`、`doc` 参数；目标行滚动居中，区间整段高亮，`q` 字面量/不区分大小写地叠加 `<mark>` 且不破坏高亮标签 |
| 符号查询 | 点击代码中的词弹出「查定义 / 查引用」；`rg` 语言感知定义模式 + 符号边界 + 当前文件/目录优先排序 |
| Git 检视 | 当前文件或整仓 `git diff`（与 `HEAD` 比较）、最近 30 条 `git log`、指定行 `git blame` |
| Vim 编辑 | 按需加载 CodeMirror 6 + `@replit/codemirror-vim`；进入编辑保留当前视野与光标位置，取消返回原滚动位置，保存后停留在刚编辑的行；基础 Vim 操作、`:w` / `:wq` / `:q`、`⌘S` / `Ctrl+S` 保存，冲突时拒绝覆盖 |
| 手机窄屏 | `≤980px` 自动切换单栏布局；只读代码按视口窗口化渲染，手机端行号栏取消逐行 sticky，代码与 Vim 编辑区自动折行且不横向滚动；文件树 / 检视面板为覆盖抽屉，无横向溢出 |
| 安全边界 | 所有文件/搜索/git 请求必须带 `repo`；拒绝 `..`、绝对路径、`.git`、符号链接逃逸；2 MB 文件上限；二进制拒绝预览 |

## 快速开始

### 方式 0：npx 快速运行

发布到 npm 后（或使用本地打包的 tarball）：

```bash
# 从 npm 运行（固定版本可省去 latest 查询；首次会下载依赖与内置 Bun）
npx --yes limn-view@0.1.0 --workspace ~/Develop

# 或从本地打包直接试（注意 --package= 后跟 tarball，再写命令名）
npm pack
npx --yes --package=./limn-view-0.1.0.tgz limn-view --workspace ~/Develop
```

- 仅需 Node.js 18+ 来启动 `bin/limn-view.js`；真正运行服务的是 Bun。
- `bun` 是可选依赖（`optionalDependencies`）。启动器按以下顺序寻找 Bun：`BUN_BIN` → 包内自带的 `node_modules/bun/bin/bun.exe` → `PATH` → `~/.bun/bin/bun` / Homebrew 等常见位置。
- 首次 `npx` 会下载包和 Bun 二进制（约 85 MB 解压后大小，取决于平台与网络）；之后走 npm 缓存，启动很快。若机器已装 Bun，也可用 `npm install -g limn-view --omit=optional` 避免下载内置 Bun。
- 如果本机 npm 配了 `min-release-age`（例如 7 天），而某个依赖版本刚发布不足这个天数，`npx` 可能报 `ETARGET`。可等几天，或临时用 `npm_config_min_release_age=0 npx --yes limn-view@0.1.0 --workspace ~/Develop`；这不影响 `npm publish` 本身。
- 如果 npm 安装时禁用了生命周期脚本，包内 Bun 可能只是占位文件，启动器会跳过它并使用系统 Bun；两者都没有时会给出安装提示（`curl -fsSL https://bun.sh/install | bash` 或 `BUN_BIN=/path/to/bun`）。
- `fd`、`rg`、`git` 仍需在运行机器的 `PATH` 中。
- 与直接执行一样，远程访问仍需配置 `tailscale serve`。

### 方式 1：源码运行

要求本机可用：`bun`、`fd`、`rg`、`git`（用于 git 面板）。

```bash
cd /Users/apple115/Develop/limn-view
bun install

# 方式 A：扫描工作区父目录（其下一级包含 .git 的子目录会成为可选仓库）
bun run server.ts --workspace ~/Develop

# 方式 B：端口与绑定地址
bun run server.ts --workspace ~/Develop --port 4173 --host 127.0.0.1

# 打开 http://127.0.0.1:4173
```

### 用 Tailscale Serve 暴露内网 HTTPS

服务只监听 `127.0.0.1`，由 `tailscale serve` 提供 tailnet 内 HTTPS：

```bash
tailscale serve --bg --https=8444 http://127.0.0.1:4173
# 然后用 tailscale serve status 查看实际地址，例如：
# https://<machine>.<tailnet>.ts.net:8444/?repo=limn-view&path=src/highlight.ts&lines=127-150&q=highlightSource
```

链接示例（路径编码可读性更好，但浏览器接受未编码的 `/`）：

```text
https://<machine>.<tailnet>.ts.net:8444/?repo=limn-view&path=public/app.js&line=776&q=openFile
https://<machine>.<tailnet>.ts.net:8444/?repo=limn-view&path=public/app.js&lines=310-335&q=parseLocation
```

### 命名仓库映射

优先级：命令行 `--repos` > 环境变量 `CODEVIEW_REPOS_FILE` > 当前目录的 `repos.json`；`CODEVIEW_REPOS` 环境变量在文件之后叠加/覆盖同名项。

`repos.json`（可直接复制 `repos.example.json`）：

```json
{
  "repos": {
    "artideck": "/Users/apple115/Develop/artideck",
    "limn-view": "/Users/apple115/Develop/limn-view"
  }
}
```

环境变量：

```bash
# JSON 形式
CODEVIEW_REPOS='{"docs":"/srv/docs","app":"/srv/app"}' bun run server.ts

# 或逗号分隔的 name=path
CODEVIEW_REPOS='docs=/srv/docs,app=/srv/app' bun run server.ts

# 指定 JSON 配置文件
bun run server.ts --repos ./repos.json
```

显式映射的仓库排在最前（顺序即下拉顺序），之后是自动扫描到、未被同名覆盖的仓库；链接没传 `repo` 时默认选第一个。启动时可用 `CODEVIEW_WORKSPACE`、`CODEVIEW_REPOS`、`CODEVIEW_REPOS_FILE` 替代对应参数。

> 启动服务时请确保 `fd`、`rg`、`git` 在 `PATH` 中。通过 `hc` 等精简环境启动时，用 `/usr/bin/env PATH=... bun ...` 显式带上 `/opt/homebrew/bin`、`~/.bun/bin` 等目录。

### 常用选项

```text
bun run server.ts [workspace] [options]

  -w, --workspace <dir>   扫描其下一级 git 仓库
      --repos <file>      JSON 仓库映射文件
  -p, --port <port>       监听端口（默认 4173）
      --host <host>       绑定地址（默认 127.0.0.1）
  -h, --help              帮助
```

## URL 查询参数协议

供 Artideck / Agent 拼接直达链接：

| 参数 | 含义 | 示例 |
| --- | --- | --- |
| `repo` | 仓库名称，或相对工作区父目录的目录名；未传时取列表第一个 | `repo=limn-view` |
| `path` | 相对当前仓库根目录的文件路径 | `path=src/server.ts` |
| `line` | 单行行号；打开后滚动到视野中间并强高亮该行 | `line=51` |
| `lines` | 高亮行区间，如 `40-55` 或单行 `40`；区间内整段加高亮底色，首行居中 | `lines=40-55` |
| `q` | 需要额外突出的关键词/符号名；字面量、不区分大小写；安全转义并允许跨 token 命中 | `q=renderSummary` |
| `doc` | 文档面板的 limn-doc 路径（相对当前仓库根目录，须为 `*.limn-doc.json`）；与 `path`/`line` 并存，首屏即分屏 | `doc=docs/architecture.limn-doc.json` |

约定：

- 同时存在 `line` 和 `lines` 时，两者都高亮，滚动定位到 `line`；只给 `lines` 时定位区间首行。
- 只给 `q` 时定位到第一个命中行并居中。
- 越界的 `line` / `lines` 会夹到有效范围并提示，不会显示空白页。
- 搜索面板的「文本」模式是整仓库 `rg -F`；点击高亮词触发的「查定义 / 查引用」会自动把符号名作为 `q` 写进 URL，跳转结果也带 `line` 与 `q`。
- 编辑器保存后保留当前的 `line` / `q`，URL 不跳出当前定位。


### 架构文档（limn-doc）

在被描述的仓库里放一份预设组件 JSON（建议 `docs/architecture.limn-doc.json`），用顶栏「文档」输入路径打开，或直接拼直达链接 —— 单个标签页内左文档、右代码，不再需要浏览器分屏：

```text
?repo=game-server&doc=docs/architecture.limn-doc.json&path=server/services/api/gameBuild/gamebuild.go&line=80&q=main
```

文档只能由预设组件拼装（`GET /api/doc` 经 `src/doc.ts` 的 `parseLimnDoc` 校验，结构不合规时在面板内报错）：

| 组件 `type` | 用途 | 关键字段 |
| --- | --- | --- |
| `overview` | 一分钟看懂的横向步骤条 | `steps[]: {label, detail?, ref?}` |
| `architecture` | 架构图：分组容器 + 组件盒 + 组间连接标注 | `groups[]: {title, tag?, tone?, boxes[]: {title, detail?, ref?}, links[]?: {label}}` |
| `flowchart` | 流程图：竖向链，含开始 / 处理 / 判断（六边形）/ 结束 | `nodes[]: {kind, label, detail?, branch?, ref?}`，`branch` 显示在连接线上 |
| `activity` | 活动图：泳道（列）+ 活动盒 + fork/join 粗线 + 跨泳道交接标注 | `lanes[]: {title, tone?, activities[]: {label, bar?, handoff?, ref?}}` |
| `codeIndex` | 代码入口速查行 | `items[]: {label, detail?, ref?}` |
| `text` | 纯文本段落 | `body`（双换行分段） |

顶层字段：`version: 1`、`title`、`subtitle?`、`chips?`（字符串或 `{label, ref?}`）、`sections[]`（每节带 `title` 与可选 `note`）。`tone` 只允许 `accent | teal | warn | ink`，取主题变量色。

节点 `ref` 支持简写 `"路径:行"`、`"路径:起-止"` 或对象 `{path, line?, lines?: [起, 止], q?}`，必须是相对仓库根目录的路径（拒绝绝对路径、`..` 与 `.git`；文件打开时仍走 `RepoStore` 二次校验）。点击带 `ref` 的节点只替换右侧代码区并把新 `path/line` 以 push 历史写回 URL（后退可逐节点返回），文档保持打开且当前节点高亮；窄屏（≤980px）下点节点收起文档先看代码，点「文档」即恢复分屏。面板宽度可拖拽分隔条调整并记忆。

本仓库自带可照抄的示例 `docs/limn-view.limn-doc.json`（顶栏「文档 → 示例」，或欢迎页「架构文档」按钮）：用 limn-view 自身的代码演示了全部六种组件。

## 界面与快捷键

| 操作 | 说明 |
| --- | --- |
| `⌘P` / `Ctrl+P` | 快速打开文件（`fd` 过滤当前仓库） |
| `/` | 打开文件树抽屉并聚焦过滤框；输入路径片段即用 `fd` 搜索 |
| `E` | 只读视图按 `E` 进入编辑（焦点在代码区或页面空白处时） |
| `⌘S` / `Ctrl+S` | 编辑器中保存 |
| 点击代码里的词 | 弹出「查定义 / 查引用」；`⌘↩` / `Ctrl+Enter` 查定义，加 `Shift` 查引用 |
| `Esc` | 关闭快速打开 / 符号浮层 / 文件树侧栏；Vim 中回到普通模式 |
| 文件树 | 目录懒加载；根目录上方刷新按钮可重新读取；桌面停靠展开后连续切换文件不收起，窄屏选中文件后自动收起 |
| 文件工具栏 | 复制路径、复制直达链接、点击 `q ... ×` 清除关键词高亮 |
| 检视面板 | 搜索 / Diff / Log / Blame；Diff 与 Log 可在「当前文件」和「整仓」间切换 |

Vim 编辑器常用：`i` 插入、`Esc` 回普通模式、`:w` 保存并回到只读视图、`:wq` 保存退出、`:q` 关闭、`:42` 跳到第 42 行、`u` 撤销、`/` 搜索。保存前有未保存标记；离开或关闭页面前会提示。

## API 摘要

所有 `/api/*` 接口都要求 `repo`（除 `/api/repos`、`/api/health`），后端校验路径位于该仓库根目录内。

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/repos` | 仓库列表 `{repos:[{name,git}]}`，不暴露绝对路径 |
| `GET /api/tree?repo=&path=` | 单层目录树（`fd --max-depth 1`） |
| `GET /api/files?repo=&q=&limit=` | `fd` 文件/路径过滤 |
| `GET /api/file?repo=&path=&q=` | `limn-hl` 高亮结果 `{html[],lang,lineCount,firstMatch,size,mtimeMs,...}` |
| `GET /api/raw?repo=&path=` | 编辑器加载原始文本 `{content,mtimeMs}` |
| `PUT /api/file` | 保存 `{repo,path,content,expectedMtimeMs}`；`mtime` 不一致返回 `409`，不覆盖 |
| `GET /api/search?repo=&q=&mode=&path=` | `mode=text\|defs\|refs`；`path` 为当前文件用于排序 |
| `GET /api/git?repo=&view=&path=&line=` | `view=diff\|log\|blame` |
| `GET /assets/editor.js` | 按需构建并缓存到内存的 CodeMirror + Vim bundle，支持 `ETag` / `304` 和 gzip |
| `GET /limn.css` | 由 `limn-hl` 主题生成的语法配色：`--limn-*` 变量按 `<html data-theme>` 分浅/深两套，token 规则共用变量 |

## 性能设计

- **按 cwd 执行 CLI**：`fd` / `rg` / `git` 全部以当前仓库根为 `cwd`，不跨仓库、不带全局扫描。
- **懒加载目录树**：根目录只取一层，展开目录才请求下一层；`fd` 过滤请求独立 160 ms 防抖。
- **服务端高亮 + LRU**：`highlightSource` 在服务端分词并输出按行 HTML；文件响应按 `repo + path + q + mtime + size` 缓存最近 80 条，文件保存后立即失效。
- **流式 rg**：读取 `rg --json` 标准输出，达到结果上限（250 条）即停止并终止子进程；定义/引用模式只返回声明或符号边界命中。
- **传输压缩**：JSON / JS / CSS 超过 1 KB 且客户端支持时使用 gzip；编辑器 bundle 仅首次进入编辑时请求，带 `ETag`。
- **前端零框架**：原生 ES module + DOM API，启动只请求 4 个静态资源和必要接口；代码视图没有虚拟 DOM 开销。
- **只读代码视口虚拟化**：只把视口上下缓冲内的行放进 DOM，滚动接近边界时增量补行 / 移出行，并用上下 spacer 维持滚动高度；折行高度按行实测量，窗口变化时锚定当前行。手机端行号栏为静态，桌面端只对已渲染窗口内的行号保持 sticky。实测记录见 [benchmarks/README.md](https://github.com/apple115/limn-view/blob/main/benchmarks/README.md)：同一 2576 行 `public/app.js`、390×844、4x CPU 节流下，DOM 元素 25,777 → 1,205、常驻高亮 span 17,793 → 695、sticky 行号 2,576 → 0；触摸模拟滚动帧率 12.6 → 108.5 fps，p95 帧间隔 194.5 → 14.6 ms，主线程耗时 6,245 → 2,358 ms；首屏长任务 432 → 203 ms。本地自动化浏览器结果仅作相对参考。
- **实测参考**（本机 demo，87 行 TypeScript 文件，非基准承诺）：
  - 未缓存 `/api/file?...&q=...`：p50 **0.71 ms**，p95 **9.32 ms**；
  - 命中缓存同一请求：p50 **0.24 ms**，p95 **0.42 ms**；
  - `highlightSource` 纯调用：约 **0.15 ms/次**，约 **12.4 MB/s**（含按行 HTML 字符串构造）。

## 安全与边界

- 默认只绑定 `127.0.0.1`；不要直接绑定公网地址。远程访问交给 `tailscale serve`（tailnet-only，HTTPS）。
- 路径解析使用 `realpath`，校验解析后的路径仍位于仓库内，并单独拦截 `.git` 目录；符号链接指向仓库外也会被拒绝。
- 文件预览/保存上限 2 MiB；二进制（前 8 KiB 含 NUL）返回 `415`；JSON 请求体有上限；`PUT` 要求 `application/json` 并校验 `expectedMtimeMs`。
- HTML 输出由服务端转义文本、`limn-hl` 生成固定标签，`q` 在转义前按字面量切分再包 `<mark>`，不会注入标签或破坏语法 `span`。
- 响应带 CSP、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy` 等头。
- 不带鉴权；能在 tailnet 访问该端口的设备都能读取和保存已配置仓库中的文本文件。需要更细粒度隔离时，可考虑配合 Tailscale ACL 或前置反向代理。

## 开发、验证与 npm 发布

```bash
bun test              # 39 个测试：配置、路径隔离、highlight、fd/rg 搜索排序、git、HTTP API、editor bundle、npm 启动器
bunx tsc --noEmit     # TypeScript 类型检查
npm pack --dry-run    # 检查发布内容（只包含 bin / server.ts / src / public / README / LICENSE / repos.example.json）
bash benchmarks/run-mobile-compare.sh 97f60e7^ HEAD   # 移动端只读视图前后对比（需 ego-browser）
```

发布到 npm（`package.json` 的 `publishConfig.registry` 已指向 npmjs，不受本机 `npmmirror` 默认源影响；但登录仍需针对 npmjs）：

```bash
npm login --registry=https://registry.npmjs.org
npm publish            # 会使用 publishConfig.registry=https://registry.npmjs.org、access=public
npx --yes limn-view@0.1.0 --workspace ~/Develop
```

npm 登录/token 放在用户自己的环境里；不要把 token 写进仓库。npm 包：https://www.npmjs.com/package/limn-view ，GitHub 仓库为公开仓库。

测试用真实 `fd` / `rg` / `git` 与临时仓库运行；HTTP 测试直接调用 `createApp().fetch`，不需要监听端口。

目录结构：

```text
server.ts               单服务入口 + 路由 + 静态资源 + 缓存
bin/limn-view.js        npx 的薄 Node 启动器（找 Bun、转发参数与信号、保持 cwd）
src/config.ts           CLI 参数、工作区扫描、仓库映射
src/paths.ts            RepoStore 与路径/符号链接隔离
src/highlight.ts        limn-hl 分词、安全 HTML、q 标记
src/search.ts           fd 列表/过滤、rg 流式搜索与排序、目录树
src/git.ts              diff / log / blame
src/exec.ts             无 shell CLI 执行、超时与输出上限
src/editor.ts           按需的 CodeMirror 6 + Vim 扩展
src/editor-bundle.ts    首次请求时用 Bun.build 生成内存 bundle
public/                 原生前端（index.html / styles.css / app.js）
tests/                  bun:test 测试
benchmarks/             移动端滚动基准脚本与历史记录
```

## 实现状态

- **第一阶段（MVP）**：多仓库识别与切换、`repo/path/line/lines/q` 直达定位、`fd` 文件切换、`rg` 搜索跳转、保存写回 —— 已完成。
- **第二阶段**：Diff / Log / Blame 面板、符号查定义 / 查引用、按需 Vim 编辑、快捷键与移动端布局 —— 已完成。

已知取舍：

- 高亮是词法级（`limn-hl`），不做 AST 语义着色；查定义依赖语言感知正则，动态语言或宏生成的符号可能漏报，可退回搜索面板的「文本」模式。
- Diff 只比较工作区与 `HEAD` 的未暂存改动（包括已 `git add` 的修改），不展示 staged-only 与 `HEAD~` 的拆分。
- 只读代码区按视口窗口化渲染，浏览器原生页内查找与跨屏拖选只能覆盖已渲染的窗口行（可用内置搜索与跳转定位）；超过 2 MiB 的文件不预览；超大 diff 在浏览器中一次性渲染。
- 仅支持 UTF-8 文本；非 UTF-8 文件不保证正常显示。
