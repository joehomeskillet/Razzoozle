<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Razzoozle 欢迎界面的 PIN 码输入框" />

# Razzoozle

### 自托管的开源实时测验平台，支持大屏幕和手机。

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · 🌐 **中文**

[![License: MIT](https://img.shields.io/badge/License-MIT-1A4460.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![8982 项测试通过](https://img.shields.io/badge/tests-8982%20passed-26B6B0)

**[▶ 在线演示](https://rust.razzoozle.xyz)** · **[🌐 展示](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 文档](docs/)** · **[报告问题](https://github.com/joehomeskillet/Razzoozle/issues)** · *衍生自 [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## 什么是 Razzoozle？

Razzoozle 是一个自托管、实时的**测验游戏平台**，适用于教室、活动和游戏之夜。主持人在大屏幕上打开游戏，玩家用 PIN 码从手机加入，越快答对得分越高。这是 [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) 的友好分支，配备主持人"设计"标签、游戏化、团队和单人模式以及本地 AI 图像 —— 保留经典的彩色方块出题器 + 手机游戏体验。

在 10.4 版中，青绿色的题卡 Raz 和橙色的圆顶 Zoo 取代了高山湖泊。它们出现在首页、等候室和部分游戏界面的边缘。手机和投影画面采用统一的平面布局、分明的边角和清晰的分隔线。

> 独立的开源项目。与 Kahoot!® 或任何其他商业测验平台无关。

---

## 快速开始

### 选项 1：本地开发

需要 Node.js 22.13 或更高版本、pnpm 11.5.1 和 Rust（版本见 `rust/rust-toolchain.toml`）。

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
pnpm --filter @razzoozle/web run dev
```

首次开始实时对局前，请[准备一个空的本地 PostgreSQL 数据库并配置首个管理员](CONTRIBUTING.md#first-local-live-game)。在第二个终端中，将 `DATABASE_URL` 指向该数据库并运行 `migrate`。在执行 `serve` 之前设置 `BOOTSTRAP_ADMIN_USER` 和 `BOOTSTRAP_ADMIN_PASSWORD`，服务器会在启动时创建首个管理员。Vite 将 `/api`、`/socket.io` 和 `/_rust` 代理到 `localhost:3020`。

```bash
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

打开 `http://localhost:3000/manager`，使用初始管理员登录。在**测验**中创建或导入测验，然后进入该测验的等候室。

### 选项 2：Docker（推荐用于生产环境）

使用 [docker-compose.yaml](docker-compose.yaml) 启动 PostgreSQL（`postgres:16.4-alpine`）、运行一次的 `migrate` 服务和 `app` 服务（容器内端口 `3020` 绑定到 `127.0.0.1` 的临时回环端口；用 `docker compose port app 3020` 查询）。按 **[自托管指南](docs/Self-Hosting.md)** 配置初始管理员账户和反向代理。如果使用现有数据库，请在启动服务前备份数据库并[核对迁移记录](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases)。

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="主持人的等候室，显示游戏 PIN 和二维码" />
</div>

通过反向代理打开 `/manager`。代理必须将 `/_rust/socket.io/` 重写为 `/socket.io/`。直接访问服务器端口可能可以加载页面，但加入游戏和实时控制都需要此重写。

---

## ✦ Razzoozle 相比 Razzia 的新增功能

| | 功能 |
| --- | --- |
| 🎨 | **设计** —— 设置标识、主色、声音、动效和角色，并预览投影仪和手机画面。过浅而影响文字阅读的颜色会自动加深。 |
| 🖼️ | **测验封面** —— 在题目编辑器中选择**封面**，或保留**自动**建议。 |
| ▲ ◆ ● ■ | [设计宣言](docs/design/MANIFEST.md)说明玩家如何在手机和大屏幕上识别相同的答案。 |
| 🎯 | **游戏界面** —— 投影画面沿用手机布局，题目在答案方块上方，并显示倒计时进度条。选择题在两种屏幕上用相同的形状标记答案。 |
| 🧑‍🎨 | **玩家头像** —— 默认分配 Raz 或 Zoo 头像，带有不同颜色和配饰。头像显示在等候室、排行榜、领奖台和奖项中。 |
| 🏆 | **奖杯** —— 13 项成就各用一块带有一个图案的方形奖杯表示。个人收藏区分已获得和待获得的奖杯。游戏还有连胜、彩带和提示音。 |
| 🥇 | **游戏结束奖项回顾** —— 动画超级形容词序列（最快的手指、最大的爬升者、最长连胜、王者归来…），展示每个获胜者的头像和名字，自动播放。 |
| 👥 | **游戏与团队模式** —— 经典演示测验加 3 种视觉体验模式（`pyramidClimb`、`deepSeaEscape`、`flowerBattle`），红 / 蓝 / 绿 / 黄团队模式（`self` 或 `auto` 分配与平衡）、计分模式（`speed` vs `accuracy`）、结束画面（`full`/`top3`/`private`）和低延迟模式（`lowLatencyMode`）。 |
| 📱 | **单人、练习与学习** —— 可通过 `/quizz/:id/solo`（含得分历史）或 `/quizz/:id/practice` 独自作答。学习模式（`/quizz/:id/study`）直接显示答案，单人模式在答错后显示答案。测验所有者和管理员随时可以查看。知道测验 ID 的人无需登录即可查看 `public`、`link` 和 `org` 测验的答案，但计分作业尚未结束或现场游戏正在进行时（包括等候室阶段）暂时无法查看。公开列表只显示 `public` 测验。 |
| 🏫 | **学校班级模式** —— 可选的教师模式：创建班级、管理学生名单（添加学生、在班级间移动、删除），为每个学生分配 4 字符表情 PIN，并为整个班级分配测验，可通过链接或二维码分发，支持截止日期、尝试次数限制，并可选择在截止后显示答案。孩子可以换设备继续作答。老师能看到谁已提交、每一次尝试以及每道题有多少学生在最佳尝试中答对，并可下载 CSV 文件。 |
| ✍️ | **十七种题型** —— `choice`、`boolean`、`slider`、`multiple-select`、`type-answer`、`sentence-builder`、`mathematik`、`wortarten`、`sequencing`、`fill-blank`、`matching`、`drop-pin` 以及 5 种不计分题型（`poll`、`word-cloud`、`brainstorm`、`confidence`、`micro-lesson`），保留经典的彩色答题方块。 |
| 📳 | **移动振动反馈** —— 在玩家手机上为倒计时和答题提供可选振动反馈，尊重减少动态效果偏好。 |
| 🔗 | **可分享结果** —— 丰富的结果链接预览（Open Graph unfurl）、结果页面（带有"自己玩 / 主持自己的"号召性用语）和可下载的获胜者贴纸。 |
| 🤝 | **社区题目** —— 公开投稿页面、主持人审核队列、可复用题库和测验存档。 |
| 🖼️ | **本地 AI 图像** —— 通过 ComfyUI（Z-Image）在设备上生成题目/主题图像，或接入云提供商 —— API 密钥保留在服务器端。 |
| 🌍 | **6 种语言 + PWA** —— 英文、德文、法文、西班牙文、意大利文、中文（各含 `9` 个命名空间）；可安装，离线感知。 |
| 📺 | **投影仪展示 + 重启恢复** —— `/display` 和 `/satellite` 投影仪视图、低延迟模式、游戏状态与结果发送队列的自动检查点、重连宽限（`10 s`），以及用于 AI 工具控制的 MCP 服务器。 |
| 🎛️ | **管理控制台的批量操作** —— 可同时选择并处理多个条目。 |

第 10.5.2 版共有 **8982 项测试通过**（Web 6885 项、Common 374 项、Rust 工作区默认运行 1723 项）。另有 3230 项布局检查和 345 项端到端测试在 Chromium 中运行。PostgreSQL 集成测试通过 `rust/gate.sh` 单独运行。

服务器防护措施包括路径遍历白名单、最多 100 个进行中的游戏和每局 200 名玩家的上限、每个限流键每分钟 1200 次单人请求和每个账户每小时创建 60 场游戏的速率限制、登录与 PIN 限流，以及由服务器签发的主持人令牌。Docker 镜像包含存活检查（`rust/Dockerfile`）。历史负载测试达到 **600 名并发玩家**。

---

## 旧款手机

- **构建目标：** Vite 以 `chrome100` 和 `ios16.0` 为目标。参考设备是运行 Chrome 100 的 2018 年 Android 手机和运行 iOS 16.0 的 iPhone 8。
- **布局覆盖：** [Playwright](e2e/playwright.config.ts) 运行 Chromium。[玩家视口测试](e2e/live-answers.spec.ts)使用 `375×667`、`390×844` 和 `440×956` CSS 像素的竖屏尺寸。
- **实体设备：** 这两款参考设备上的运行兼容性和性能尚未验证。

---

## 游戏体验

### 主持人和出题屏幕

投影画面的等候室中央显示加入网址、PIN 和二维码，两侧显示玩家姓名。公布答案时，画面沿用题目的布局。主持人暂停游戏时，投影画面、已配对的屏幕和手机都会显示暂停界面。

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="出题屏幕，显示大型答题方块、倒计时器和答题计数器" />
</div>

### 玩家手机和桌面客户端

玩家从手机或桌面加入，在自己的屏幕上作答，屏幕显示题目、答案和倒计时：

<div align="center">

| 手机玩家 | 桌面玩家 |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="手机玩家视图，显示题目和答题按钮" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="桌面玩家视图，显示答题方块" /> |

</div>

### 头像选择

玩家可以在等候室更换头像、查看另一组头像或上传照片。关闭角色后，选择器会提供 DiceBear 头像。以往游戏中保存的头像仍可显示。

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="玩家在等候室中选择头像" />
</div>

### 班级作业

把测验布置给班级，并设置截止时间和尝试次数。学生选择自己的名字，输入表情 PIN，可以中途停下，稍后继续。只有老师允许显示答案，并且没有进行中的作业使用该测验时，才会显示答案：

<div align="center">

| 学生 | 教师 |
| :---: | :---: |
| <img src="docs/screenshots/assignment-child.webp" width="240" alt="手机上的姓名列表和表情 PIN" /> | <img src="docs/screenshots/assignment-report.webp" width="480" alt="作业结果，显示每名学生的状态和得分" /> |

</div>

---

## 管理控制台

**测验**菜单打开控制台的首页**我的测验**。在左侧选择测验，在右侧准备下一场游戏。在**结果**等其他页面中，所选条目的详情显示在列表旁边。在窄屏上，详情面板从底部展开。Raz 是应用图标。

<div align="center">
<img src="docs/screenshots/manager.webp" width="680" alt="左侧是我的测验，右侧是下一场游戏的准备面板" />
</div>

---

## 设计

在**管理**菜单中打开**设计**。设置标识、主色、声音和动效，并预览投影仪和手机画面。在**角色**设置中，可选择完整、精简或关闭。使用自定义标识或应用名称时，默认关闭角色，直到你选择其他模式。

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="主持人设计控制面板，显示主题设置和实时预览" />
</div>

---

## Rust 服务器

Razzoozle 的后端是一个 **Rust 服务器**（`axum` + `socketioxide`，内存安全且低占用），覆盖所有游戏、主持人、玩家和展示流程，通过 Socket.IO 与 React 客户端通信。**PostgreSQL** 存储在主持人界面创建的测验、账号、班级、作业、成绩、主题、媒体/插件及游戏配置（`db/migrations/001`–`031`）。启动时，仅当数据库没有提供任何测验时，服务器才会从 `CONFIG_PATH` 下的 `quizz/` 加载测验 JSON 文件。

服务器从 `CONFIG_PATH` 下最后一个可用的检查点恢复进行中的游戏。强制中止可能丢失最后一次成功检查点之后的更改。如果快照缺失、无法读取、损坏或不兼容，则不会从中恢复任何游戏。参见[备份与重启恢复](docs/Self-Hosting.md#backup-and-restart-recovery)。

**→ Rust 内部实现、构建和测试：[`rust/README.md`](rust/README.md)**

---

## 由 AI 代理开发

Razzoozle 几乎完全由 AI 编码代理开发，由人来主导。来自多家厂商的模型共同构建、测试和审查。

| 代理 | 角色 |
| --- | --- |
| Claude Opus 5.6（Anthropic） | 编排、集成和实现 |
| Claude Sonnet 5.6（Anthropic） | 较小且边界清晰的工作包 |
| Codex，使用 GPT-6.2 Sol 和 GPT-6.3 Astra（OpenAI） | 实现、设计和独立审查 |
| Grok 4.7（xAI） | 实现和查找缺陷 |
| Gemini 4 Carbon、Hydrogen 和 Neon（Google） | 第二意见、实现和初步筛查 |
| 开源模型（Qwen、DeepSeek、Nemotron） | 小任务和快速检查 |
| 本地推理 | Intel Arc 上的 OpenVINO |
| Playwright | 完整游戏的端到端测试 |

由人确定方向，并对设计和版本发布做出决定。一个模型的较大改动会由另一家厂商的模型审查，发布版本之前测试必须通过。

---

## 配置和文档

请在主持人界面编辑测验和游戏设置。Rust 服务器将它们保存到 PostgreSQL（`quizzes` 和 `games_config`）。请备份 PostgreSQL 和 `config` 卷。详见 **[docs/](docs/)**: [自托管](docs/Self-Hosting.md) · [配置](docs/Configuration.md) · [主题](docs/Theming.md) · [低延迟模式](docs/LOW-LATENCY-MODE.md)。

---

## 贡献

欢迎提交 Issue 和 Pull Request。在打开 PR 前运行 `pnpm verify`（`tokens:gate`、类型检查、lint 和 JS/TS 测试）、`pnpm i18n:check` 和 `bash rust/gate.sh`（Rust fmt、clippy、工作区测试和数据库测试）。详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

---

## 致谢和许可证

[**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) 的分支 —— 感谢上游作者。代码在 **[MIT 许可证](LICENSE)** 下发布（© 2024 Ralex，© 2026 Razzoozle 贡献者）。角色 Raz 和 Zoo 以及 Razzoozle 标志不在此许可范围内：只能作为 Razzoozle 的一部分使用，不得用于其他产品。
