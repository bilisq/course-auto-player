# 课件自动连播（Course Auto Player）

> 通过 Chrome DevTools Protocol 自动识别课件类型，并按规则连播：
> **视频**播完再切、**翻页课件**翻到末页再切、**单图课件**直接切。

不注入脚本、不修改页面，全部逻辑活在浏览器外面，因此**页面刷新、SPA 路由跳转都不会中断**。

---

## ⚠️ 适用范围（务必先读）

### 1. 仅适用于「智慧职教」，不保证适用其它网站

本项目是**针对 `zyk.icve.com.cn`（智慧职教 / 职业教育专业教学资源库）的页面结构**逆向分析后写的：

- 课件页 URL 必须形如 `.../coursePreview/courseware?id=xxx`
- 靠 `.page` 容器里的 `N / M` 文本判断翻页
- 靠「下一个课件」这段文字定位切节按钮

**换成其它任何课程平台，都不保证能用。** 这些特征在别的站点大概率不存在，
脚本会报「未识别」并跳过，或者根本找不到课件页。

要适配别的站点，得自己改 `auto-player.js` 里 `PRELUDE` 段的
`__pager` / `__nextLesson` / `__mainVideo` 规则。

### 2. 仅支持 Chromium 内核浏览器，推荐 Chrome 或 Edge

- **Chrome / Edge**：实际测试过，可用
- **其它 Chromium 系**（Brave、Vivaldi、Opera、360极速、QQ浏览器极速模式等）：
  **没有测试过**，协议上理论上能跑通，但不保证
- **非 Chromium 内核**（Firefox、Safari、IE）：**完全不可用**，它们不实现 CDP

---

## 支持的课件类型

| 类型 | 判据 | 行为 |
|---|---|---|
| **视频** | 页面存在足够大的 `<video>`（面积 ≥ 3 万像素） | 自动播放 → 等 `ended` 或 `currentTime ≈ duration` → 切下一节 |
| **翻页课件** | 容器里出现 `N / M` 页码样式 | 反复点「下一页」直到 `N == M` 或按钮消失 → 切下一节 |
| **单图课件** | 无视频、无页码，但正文区有一张 ≥ 300×120 的大图 | 无需操作，**直接切下一节** |
| **不支持预览** | 正文出现「不支持预览」等提示（如 swf/Flash） | **直接跳过** |
| 混合 | 同时有页码和视频 | 先翻完页，再等视频播完，然后切 |

---

## 环境要求

- Windows（bat 启动器；核心 JS 本身跨平台）
- Node.js 18+（用到内置 `WebSocket`，建议 22+）
- **Chrome 或 Edge**（推荐；其它 Chromium 浏览器未测试）

---

## 快速开始

```bat
:: 1. 启动一个带调试端口的专用 Chrome
start-chrome.bat

:: 2. 在那个 Chrome 窗口里登录，并打开任意一个课件页面
::    （地址里应包含 courseware?id=xxx）

:: 3. 开始连播
run-auto.bat
```

`run-auto.bat` 会先打印一次状态，确认识别正确后再进入循环：

```
--- 当前课件状态 ---
课件ID      06a2f8a3-edc
类型        单图课件
页码        （非翻页课件）
视频        无
图片        645x281（单图课件）
下一节       下一个课件：界面设计概念-第1段
```

按 `Ctrl+C` 随时停止。

---

## 命令行

```bash
node auto-player.js detect    # 输出当前课件识别结果（JSON）
node auto-player.js status    # 输出可读的状态摘要
node auto-player.js pager     # 把当前翻页课件翻到末页
node auto-player.js switch    # 只测试切换下一节
node auto-player.js run       # 开始完整连播（默认上限 200 节）
node auto-player.js run 500   # 本次最多跑 500 节
```

### 可调参数

| 变量 / 参数 | 默认 | 说明 |
|---|---|---|
| `CAP_PORT` | `9222` | 调试端口，必须和启动参数一致 |
| `CAP_MAX` | `200` | 单次运行最多处理多少节（防跑飞） |
| `CAP_SETTLE` | `3000` | 播放/翻页结束后停留多少**毫秒**再切页（给平台同步进度留时间），设 `0` 关闭 |
| `CAP_BROWSER` | 自动探测 | 指定浏览器 exe 路径 |
| `run <n>` | — | 命令行直接指定本次上限 |

> **为什么需要 `CAP_SETTLE`**：平台的进度是异步上报的。视频 `ended` 之后才会发最后一次
> "已完成"请求；如果页面立刻被卸载，这个请求可能发不出去，结果进度就卡在 **99%**。
> 停留几秒能让它走完。默认 3 秒，网络慢可以调到 5000。

> `maxLessons` 只是**保险丝**：正常按顺序处理到第 N 节就会停。如果课程超过 200 节，
> 把 `run-auto.bat` 里的 `set "CAP_MAX=200"` 改大，或直接用 `node auto-player.js run 500`。

调试工具：

```bash
node cdp.js targets           # 列出浏览器里所有页面
node cdp.js goto <url>        # 跳转
node cdp.js eval "<js>"       # 在页面里执行任意表达式
node cdp.js evalfile <文件>    # 执行一段 JS 文件
```

---

## 浏览器兼容性

本工具依赖 **CDP（Chrome DevTools Protocol）**，所以只对 **Chromium 内核**的浏览器有效。

**推荐 Chrome 或 Edge** —— 只有这两个是实际测试过的。

| 浏览器 | 内核 | 支持情况 |
|---|---|---|
| Google Chrome | Chromium | ✅ **已实测**，主要测试环境 |
| Microsoft Edge | Chromium | ✅ **已实测**，`Edg/158`，Protocol 1.3，正常 |
| Brave / Vivaldi / Opera | Chromium | ⚠️ **未测试**，理论上可行 |
| 360 极速 / QQ 浏览器（极速模式） | Chromium | ⚠️ **未测试**，有安全加固，可能拦截启动参数 |
| 360 安全浏览器（IE 模式）/ IE | Trident | ❌ 不存在 CDP |
| Firefox | Gecko | ❌ 用的是 WebDriver BiDi，协议完全不同 |
| Safari | WebKit | ❌ 同上 |

> 除 Chrome 与 Edge 外的 Chromium 浏览器**都没有实测过**，
> 表格里的「理论上可行」仅表示协议层面一致，不代表一定能跑通。

`start-chrome.bat` 会按 **Chrome → Edge → Brave → 360极速** 的顺序自动找浏览器。
找不到、或想指定别的：

```bat
set "CAP_BROWSER=D:\Apps\某浏览器\xxx.exe"
set "CAP_PORT=9333"
```

端口也可以用环境变量 `CAP_PORT` 改（默认 9222），Node 侧会读同一个变量。

> 注意：所有 Chromium 系浏览器都和 Chrome 一样，**不能在默认用户目录上开远程调试**（Chrome 136+ 的安全策略，Edge 同理），所以必须用独立的 `--user-data-dir`，代价是首次要登录一次。

---

## 路径与可移植性

整个目录**不包含任何硬编码的绝对路径**，可以任意移动到别的盘、别的文件夹、别的电脑。

| 位置 | 用的什么 | 说明 |
|---|---|---|
| 工作目录 | `%~dp0` | bat 所在目录，脚本内部 `cd /d "%~dp0"` |
| Chrome 配置目录 | 优先 `%~dp0chrome-profile` | 不存在则回退 `%USERPROFILE%\.dsh-cua\profile`，避免换目录后要重新登录 |
| Chrome 程序 | `%ProgramFiles%` → `%ProgramFiles(x86)%` → `%LOCALAPPDATA%` | 依次尝试三个常见安装位置；都不在就手动改 `set "CHROME=..."` |
| Node | `PATH` 里的 `node` | 找不到会提示安装 |

`chrome-profile/` 已在 `.gitignore` 中排除（含登录 cookie，绝不能提交）。

---

## 工作原理

```
┌──────────────┐   WebSocket (CDP)   ┌──────────────────┐
│ auto-player  │ ──────────────────► │ Chrome :9222     │
│   (Node)     │ ◄────────────────── │  courseware 页面  │
└──────────────┘   Runtime.evaluate  └──────────────────┘
```

1. `start-chrome.bat` 用**独立用户目录** + `--remote-debugging-port=9222` 启动 Chrome。
   > 必须用独立目录：Chrome 136+ 出于安全策略，禁止在默认用户目录上开启远程调试。
   > 代价是首次需要在这个窗口里重新登录一次。
2. `auto-player.js` 通过 `/json/list` 找到课件页（只认 URL 含 `courseware?id=` 的页面），
   连上它的 WebSocket，把一段探测函数丢进页面执行，拿回 JSON 结果。
3. 每轮操作后都**重新检测一次**，靠课件 ID 变化确认是否真的切换成功 —— 避免"点了没反应却以为切了"的死循环。

### 踩过的坑（写在这里省得你再踩）

- **页码不是独立元素**：`1`、`/`、`10` 是文本节点，夹在「上一页」「下一页」两个按钮之间，
  所以不能 `querySelector` 找"文字等于 1/10 的元素"，只能在容器文本里正则提取。
- **第 1 页没有「上一页」，末页没有「下一页」**：两头的正则都不能要求前后按钮同时存在。
- **`video.load()` 会毁掉已缓冲的视频**：`readyState` 从 4 掉回 0，看起来像"视频坏了"。只调 `play()`。
- **`duration` 在加载中是 `NaN`**：不能因为拿不到时长就判定"没有视频"。
- **Chrome 默认用户目录禁止远程调试**：见上。
- **`.bat` 必须是 CRLF 换行**：LF-only 的批处理在 `cmd.exe` 下会静默失败。

---

## 免责声明

- 本项目**仅为智慧职教（`zyk.icve.com.cn`）的页面结构编写**，不保证适用于其它任何网站。
- 平台改版后本项目可能直接失效，届时需要自行更新选择器规则。
- 本项目仅用于**个人学习**与**浏览器自动化技术研究**。
- 它按**真实时长**播放，不加速、不跳转、不伪造学习进度。
- 使用本工具可能违反目标平台的用户协议，**账号风险由使用者自行承担**。
- 请勿用于代替实际学习、刷课或其他违反学术诚信的用途。
- 与任何课程平台无关联，未获其授权。

## License

MIT
