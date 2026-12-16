# Alark

在 macOS 上用一个图形界面，把不同的 AI Agent 绑定到不同的飞书应用（账号）。

基于官方 `lark-cli` 的多 profile 能力：每个 Agent 一个 shim 目录，固定带 `--profile`，所以多个 Agent 可以并发使用不同飞书账号，互不干扰。

Panel（完整管理界面）：

![Alark Panel](docs/screenshot.png)

Popover（点击菜单栏图标）：

![Alark Popover](docs/popover.png)

## 功能

- 统一管理多个飞书应用：添加、登录/续期、移除、授权状态
- 账号卡片显示 App ID 尾号，点击名称展开详情（用户名、完整 App ID）
- 给 Agent 绑定账号；下拉选择框显示账号名 + App ID 尾号，展开后显示完整信息
- 在 Alark 切换绑定后，**同一个对话里的下一次飞书调用立即使用新账号**，无需新开对话（Agent 通过 shim 调用，shim 每次调用读取最新绑定）
- 在 PATH 靠前的目录放置 `lark-cli` 路由脚本：识别调用方 Agent 后转发到对应 shim
- WorkBuddy 使用自带 `lark-cli` 且走全局默认账号：Alark 会把全局默认账号同步为 WorkBuddy 当前绑定，切换后立刻生效（同一对话无需重启）
- 账号与 Agent 都支持拖拽排序
- 内置 Agent（均经本机验证）：DeepSeek Harness、Codex、WorkBuddy
- 每个 Agent 一个 shim：`~/.alark/shims/<agent>/lark-cli` → `lark-cli --profile <App ID> "$@"`
- 数据保存在 `~/.alark`；App Secret 只经 stdin 交给 `lark-cli`（由它存进 macOS Keychain），本工具不保存
- 账号授权 token 过期（例如重启电脑后）会自动静默刷新，不需要重新登录；只有刷新 token 本身过期（长期未使用）才需要重新授权
- 菜单栏常驻图标：左键点击显示 **Popover**（macOS 26+ 使用原生 Liquid Glass 玻璃材质，旧系统自动回退到系统毛玻璃；Agent 卡片显示当前连接账号，点击账号框展开全部账号（含当前账号，均显示完整 App ID）；下方以连线关系图展示账号与 Agent 的绑定关系，色点表示授权状态）；右键菜单可打开 Panel 或退出
- **Panel** 保留完整管理功能（添加/登录账号、拖拽排序、移除 Agent 等），右上角「设置」可查看当前版本并检查更新；作为普通应用窗口打开时会在程序坞显示 Alark 图标，关闭面板后程序坞图标消失、回到菜单栏模式

## 前置条件

- macOS（Apple Silicon）
- 官方 `lark-cli` 位于 `/opt/homebrew/bin/lark-cli`（`npm i -g @larksuite/cli`），并用 `lark-cli profile add` 配置过飞书应用
- 每个飞书应用对应的租户自建应用（App ID / App Secret）

## 安装

- 从本仓库 GitHub **Releases** 页面下载最新 `Alark-0.9.5-arm64.zip`，解压后把 `Alark.app` 拖进「应用程序」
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
   - Panel 是完整管理界面：右上角「设置」可以查看版本并检查更新
2. 点「飞书账号」左下角 ＋，填入显示名、App ID、App Secret → 添加并登录 → 打开授权页完成授权
3. 在「Agent」下拉选择账号 → 点「绑定」；点击 Agent 名字可展开详情、移除 Agent
4. 右上角「刷新」同步账号授权状态与绑定状态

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
```

## 安全与边界

- 服务只监听 `127.0.0.1`，无鉴权
- 不保存 App Secret；密码经 stdin 交给 `lark-cli`（Keychain 存储）
- 所有账号共享同一个 `~/.lark-cli` 登录态
- App 未签名、未公证，首次打开需右键 → 打开

## License

[MIT](LICENSE)
