# Alark

在 macOS 上用一个图形界面，把不同的 AI Agent 绑定到不同的飞书应用（账号）。

基于官方 `lark-cli` 的多 profile 能力：每个 Agent 一个 shim 目录，固定带 `--profile`，所以多个 Agent 可以并发使用不同飞书账号，互不干扰。

如果 Alark 对你有帮助，欢迎在文末[支持作者](#support)。

Panel（完整管理界面）：

![Alark Panel](docs/screenshot.png)

Popover（点击菜单栏图标）：

![Alark Popover](docs/popover.png)

## 20 秒演示视频

[![Alark 20 秒功能演示](docs/alark-demo-cover.png)](docs/alark-demo-1080p60.mp4)

纯代码生成的程序化功能介绍动画（Remotion，1080p60，19.8 秒）。所有账号名称、用户名与 App ID 均为「示例账号 / 示例用户 / cli_demo_…」演示数据，不含任何真实账号与个人信息。

## 60 秒全功能版（横版 + 竖版）

[![Alark 60 秒全功能版 · 横版](docs/alark-full-landscape-cover.png)](https://github.com/MontageJourney/alark/releases/download/v1.0.0/alark-full-landscape-1080p60.mp4)

60 秒、120 BPM 原创配乐、浅色日光渐变风格的活泼版，横竖两版共用同一条时间线：

- 横版 1920×1080：[alark-full-landscape-1080p60.mp4](https://github.com/MontageJourney/alark/releases/download/v1.0.0/alark-full-landscape-1080p60.mp4)
- 竖版 1080×1920：[alark-full-portrait-1080x1920-60.mp4](https://github.com/MontageJourney/alark/releases/download/v1.0.0/alark-full-portrait-1080x1920-60.mp4)
- 竖版封面：[alark-full-portrait-cover.png](https://github.com/MontageJourney/alark/releases/download/v1.0.0/alark-full-portrait-cover.png)

> 2026-12 反馈修订：60 秒紧凑节奏、修正关系连线、去除背景圆点/闪动、缩短转场与停留、重排横竖画面，并让窗口与文案更贴近真实 Alark。

覆盖全部主要功能与操作互动：菜单栏 Popover 切换 / 解绑 / 刷新、Panel 悬停高亮 / 账号详情 / 拖拽排序 / Agent 详情、添加账号与浏览器授权、移除账号 / 移除 Agent / 添加 Agent、设置与检查更新 / 重新应用配置、独立 shim 与本地安全机制。所有账号与 App ID 均为演示数据。

## 功能

- 统一管理多个飞书应用：添加、登录/续期、移除、授权状态
- 账号卡片按「授权状态胶囊徽标 + 账号名称 · 尾号」显示；点击卡片展开详情（用户名、完整 App ID、重新登录、移除账号）
- 点击 Agent 卡片上的账号框切换绑定：账号框平时显示当前账号（名称 · 尾号），展开时在账号框内追加完整 App ID，并在下方只列出其他账号（状态色点 + 名称 · 尾号 / 完整 App ID）；点击 Agent 卡片查看接入方式、移除 Agent
- 在 Alark 切换绑定后，**同一个对话里的下一次飞书调用立即使用新账号**，无需新开对话（Agent 通过 shim 调用，shim 每次调用读取最新绑定）
- 在 PATH 靠前的目录放置 `lark-cli` 路由脚本：识别调用方 Agent 后转发到对应 shim
- WorkBuddy 使用自带 `lark-cli` 且走全局默认账号：Alark 会把全局默认账号同步为 WorkBuddy 当前绑定，切换后立刻生效（同一对话无需重启）
- 账号与 Agent 都支持拖拽排序
- 内置 Agent（均经本机验证）：DeepSeek Harness、Codex、WorkBuddy
- 每个 Agent 一个 shim：`~/.alark/shims/<agent>/lark-cli` → `lark-cli --profile <App ID> "$@"`
- 数据保存在 `~/.alark`；App Secret 只经 stdin 交给 `lark-cli`（由它存进 macOS Keychain），本工具不保存
- 账号授权 token 过期（例如重启电脑后）会自动静默刷新，不需要重新登录；只有刷新 token 本身过期（长期未使用）才需要重新授权
- 菜单栏常驻图标：左键点击显示 **Popover**（macOS 26+ 使用原生 Liquid Glass 玻璃材质，旧系统自动回退到系统毛玻璃；Agent 卡片显示当前连接账号（展开时追加完整 App ID），下方只列出其他账号；下方以连线关系图展示账号与 Agent 的绑定关系，色点表示授权状态；绑定/刷新提示显示在底部「刷新」与「打开面板」之间的玻璃 Toast 中）；右键菜单可打开 Panel 或退出
- macOS 顶部菜单栏：**Alark** 菜单含关于、设置…（⌘,）、隐藏 Alark、退出；**文件** 菜单含添加飞书账号…、添加 Agent…；另有编辑、显示、窗口、帮助菜单
- 设置窗口底部提供「支持 Alark」入口，点击打开赞赏窗口（微信 / 支付宝赞赏码）；也可从「帮助 → 支持 Alark…」打开
- 交互与滚动细节：Popover 每次打开自动刷新最新绑定，展开/收回带淡入与轻滑入；卡片/账号列表展开使用平滑高度过渡与统一 Apple 风格缓动；添加账号 / Agent 页面切换使用柔和的交叉渐隐；Panel 区域滚动支持 **Scroll Edge Effect**（多层渐进模糊 + 内容遮罩渐隐，无滚动条）；按 ⌘W 可关闭当前窗口
- **Panel** 采用与 Popover 一致的 Liquid Glass 与连线关系图布局：左侧 Lark 账号卡片、右侧 Agent 卡片、中间渐变发光连线（悬停卡片会高亮对应连接）；点击账号卡片可查看详情并重新登录/移除；点击 Agent 卡片查看详情并移除；点击 Agent 的账号框切换绑定；右上角「设置」打开独立的设置窗口（版本与更新、数据目录、lark-cli、重新应用配置、项目链接）；作为普通应用窗口打开时会在程序坞显示 Alark 图标，关闭面板后程序坞图标消失、回到菜单栏模式

## 前置条件

- macOS（Apple Silicon）
- 官方 `lark-cli` 位于 `/opt/homebrew/bin/lark-cli`（`npm i -g @larksuite/cli`），并用 `lark-cli profile add` 配置过飞书应用
- 每个飞书应用对应的租户自建应用（App ID / App Secret）

## 安装

- 从本仓库 GitHub **Releases** 页面下载最新 `Alark-1.0.0-arm64.zip`，解压后把 `Alark.app` 拖进「应用程序」
- 或按下面的「从源码构建」自行构建

## 首次打开提示

App 只做了 ad-hoc 签名，没有 Apple Developer ID / 公证，所以从网络下载后 macOS 可能拦截：

- 提示"无法验证开发者"：右键 `Alark.app` → 「打开」，或到「系统设置 → 隐私与安全性」里点「仍要打开」
- 提示"已损坏，无法打开"：在终端执行下面这句再打开

  ```sh
  xattr -dr com.apple.quarantine /Applications/Alark.app
  ```

## 使用

1. 打开 Alark（`/Applications/Alark.app`；或 `node server.mjs` 后访问 <http://127.0.0.1:7788>）
   - 菜单栏点击图标显示 Popover：点击 Agent 的账号框切换绑定的飞书账号、查看账号状态与 Agent 连线关系、刷新、打开 Panel
   - Panel 是完整管理界面，同样采用 Liquid Glass 与连线关系图：左侧账号卡片、右侧 Agent 卡片；右上角「设置」会打开独立设置窗口，可查看版本、检查更新、数据目录等
2. 点 Lark 区域左下角 ＋，填入显示名、App ID、App Secret → 添加并登录 → 打开授权页完成授权
3. 点击 Agent 卡片上的账号框 → 展开其他账号 → 点击目标账号即绑定；点击 Agent 卡片查看详情、移除 Agent
4. 点击账号卡片查看用户名、完整 App ID；在详情中使用「重新登录」或「移除账号」
5. 右上角「刷新」同步账号授权状态与绑定状态

更详细的操作说明见 [使用说明.md](使用说明.md)。

### 接入 Agent

- **DeepSeek Harness**：在飞书连接器配置里把 `binDir` 指向 `~/.alark/shims/dsh`：

  ```yaml
  - id: feishu
    name: "@deepseek-ai/dsh-feishu"
    config:
      binDir: /Users/<you>/.alark/shims/dsh
  ```

- **Codex**：Alark 自动维护 `~/.codex/AGENTS.md` 里的托管块，也可以把 `~/.alark/shims/codex` 放到 PATH 最前面
- **WorkBuddy**：使用它自带的 `lark-cli`，Alark 会把全局默认账号同步为 WorkBuddy 的绑定账号

## 从源码构建

```sh
npm install
npm run app          # 开发模式运行 Electron
npm run install-app  # 构建并安装到 /Applications/Alark.app
npm run dist         # 只构建，产物在 dist/
```

## 项目结构

```
server.mjs         本地 HTTP 服务：lark-cli 适配、状态存储、shim / 规则生成
public/index.html  单页界面
electron/main.js   Electron 外壳
scripts/           构建与图标脚本
使用说明.md         面向初学者的详细说明
docs/support/       微信 / 支付宝赞赏码
```

## 安全与边界

- 服务只监听 `127.0.0.1`，无鉴权
- 不保存 App Secret；密码经 stdin 交给 `lark-cli`（Keychain 存储）
- 所有账号共享同一个 `~/.lark-cli` 登录态
- App 仅做 ad-hoc 签名、未公证，首次打开需右键 → 打开

<a id="support" name="support"></a>
## 支持 Alark

Alark 免费开源。如果它帮你节省了时间，欢迎自愿赞赏，支持后续维护和更新。

赞赏不会解锁额外功能，也不影响你使用现有功能。感谢你的支持。

| 微信赞赏 | 支付宝赞赏 |
|---|---|
| <img src="docs/support/wechat-pay.png" width="230" alt="微信赞赏码"> | <img src="docs/support/alipay.png" width="230" alt="支付宝赞赏码"> |

## License

[MIT](LICENSE)
