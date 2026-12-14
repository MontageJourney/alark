#!/bin/sh
# 重新构建并替换 /Applications 里的 Alark.app，然后打开。
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "→ 生成图标（如缺少 assets/icon.icns）"
[ -f assets/icon.icns ] || { /usr/bin/env python3 scripts/make-icon.py || true; }

echo "→ 构建 .app"
# 国内网络用 npmmirror 拉 Electron，避免 GitHub 慢到卡住；已缓存则秒过
export ELECTRON_MIRROR="${ELECTRON_MIRROR:-https://npmmirror.com/mirrors/electron/}"
export ELECTRON_CUSTOM_DIR="${ELECTRON_CUSTOM_DIR:-{{ version }}}"
npm run dist

APP="dist/Alark-darwin-arm64/Alark.app"
if [ ! -d "$APP" ]; then
  echo "构建产物不存在：$APP" >&2
  exit 1
fi

echo "→ 关闭正在运行的旧版本"
osascript -e 'quit app "Alark"' >/dev/null 2>&1 || true
pkill -f "Alark.app/Contents/MacOS" >/dev/null 2>&1 || true

echo "→ 安装到 /Applications"
rm -rf "/Applications/Alark.app"
cp -R "$APP" "/Applications/Alark.app"

echo "→ 打开"
# ELECTRON_RUN_AS_NODE 会让 Electron 以普通 Node 身份启动然后直接退出（比如从 DSH 的 shell 里跑本脚本时），这里显式清掉
env -u ELECTRON_RUN_AS_NODE open "/Applications/Alark.app"
echo "完成：/Applications/Alark.app"
