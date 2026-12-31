#!/usr/bin/env node
// Alark — local GUI for binding agents (DSH / Codex / WorkBuddy / Qoder) to Feishu apps.
// Zero dependencies. Talks to the official lark-cli and never stores App Secrets itself.
import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
function resolveLark() {
  const candidates = [
    process.env.FEISHU_HUB_LARK,
    process.env.LARK_CLI,
    '/opt/homebrew/bin/lark-cli',
    '/usr/local/bin/lark-cli',
    path.join(os.homedir(), '.local/bin/lark-cli'),
  ].filter(Boolean)
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c
    } catch {}
  }
  return candidates[0]
}
const LARK = resolveLark()
const HOME = os.homedir()
const DATA_DIR = path.join(HOME, '.alark')
const LEGACY_DIR = path.join(HOME, '.feishu-accounts')
const STATE_FILE = path.join(DATA_DIR, 'state.json')
const SHIM_ROOT = path.join(DATA_DIR, 'shims')
const NOTES_FILE = path.join(DATA_DIR, 'INTEGRATIONS.md')
const DEFAULT_PORT = Number(process.env.PORT || 7788)

const AGENT_CATALOG = [
  { id: 'dsh', name: 'DeepSeek Harness', how: 'connector binDir → shim 目录', core: true },
  { id: 'codex', name: 'Codex', how: 'AGENTS.md 规则 + shim 目录进 PATH', core: true, instruction: () => path.join(HOME, '.codex', 'AGENTS.md') },
  { id: 'workbuddy', name: 'WorkBuddy', how: 'AGENTS.md 规则（GUI 继承登录 shell 环境）', core: true, instruction: () => path.join(HOME, '.codebuddy', 'AGENTS.md') },
  { id: 'qoder', name: 'Qoder', how: 'AGENTS.md 规则（全局个人指令）+ shim 目录进 PATH', core: true, instruction: () => path.join(HOME, '.qoder-cn', 'AGENTS.md') },
]
const CORE_AGENT_IDS = AGENT_CATALOG.filter((a) => a.core).map((a) => a.id)

const jobs = new Map() // loginId -> { profile, url, code, state, detail }

/* ---------- tiny utils ---------- */

// GUI apps launched from Finder/LaunchServices get a minimal PATH; lark-cli is a
// `#!/usr/bin/env node` script, so we must add the usual Homebrew/system bin dirs
// to its environment or it fails with "env: node: No such file or directory".
function childEnv() {
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
  const current = (process.env.PATH || '').split(':').filter(Boolean)
  const seen = new Set()
  const PATH = [...extra, ...current].filter((d) => (seen.has(d) ? false : seen.add(d))).join(':')
  return { ...process.env, PATH }
}

function runLark(args, { stdin, timeout = 60000 } = {}) {
  return new Promise((resolve) => {
    const child = execFile(LARK, args, { timeout, maxBuffer: 8 << 20, env: childEnv() }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0
      resolve({ code, out: stdout || '', err: stderr || '' })
    })
    if (stdin != null) {
      child.stdin.end(stdin)
    } else {
      child.stdin.end()
    }
  })
}

function parseJson(text, fallback = null) {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

function ensureDirs() {
  // One-time migration from the pre-rename data directory (keeps accounts + bindings).
  try {
    let legacy = null
    try { legacy = fs.lstatSync(LEGACY_DIR) } catch {}
    if (!fs.existsSync(DATA_DIR) && legacy) {
      if (legacy.isSymbolicLink()) fs.unlinkSync(LEGACY_DIR)
      else fs.renameSync(LEGACY_DIR, DATA_DIR)
    }
  } catch (err) {
    console.error(`[alark] migrate ${LEGACY_DIR} -> ${DATA_DIR} failed: ${err.message}`)
  }
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.mkdirSync(SHIM_ROOT, { recursive: true })
  // Keep the old ~/.feishu-accounts path working: running agent sessions and
  // older configs may still reference it. It's just a symlink to ~/.alark.
  try {
    if (!fs.existsSync(LEGACY_DIR)) fs.symlinkSync(DATA_DIR, LEGACY_DIR, 'dir')
  } catch (err) {
    console.error(`[alark] legacy path ${LEGACY_DIR} unavailable: ${err.message}`)
  }
}

function readState() {
  ensureDirs()
  if (!fs.existsSync(STATE_FILE)) {
    const empty = { accounts: {}, bindings: {}, order: [], agents: [...CORE_AGENT_IDS], agentOrder: [...CORE_AGENT_IDS] }
    fs.writeFileSync(STATE_FILE, JSON.stringify(empty, null, 2))
    return empty
  }
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
    s.accounts ||= {}
    s.bindings ||= {}
    s.order = Array.isArray(s.order) ? s.order.filter((id) => s.accounts[id]) : []
    for (const id of Object.keys(s.accounts)) if (!s.order.includes(id)) s.order.push(id)
    s.agents = Array.isArray(s.agents) ? s.agents.filter((id) => AGENT_CATALOG.some((a) => a.id === id)) : [...CORE_AGENT_IDS]
    s.agentOrder = Array.isArray(s.agentOrder) ? s.agentOrder.filter((id) => s.agents.includes(id)) : [...s.agents]
    for (const id of s.agents) if (!s.agentOrder.includes(id)) s.agentOrder.push(id)
    // Existing installs: add the Qoder built-in once, without overriding a later
    // explicit removal by the user.
    if (!s.migrations || typeof s.migrations !== 'object') s.migrations = {}
    if (!s.migrations.qoder) {
      if (!s.agents.includes('qoder')) s.agents.push('qoder')
      if (!s.agentOrder.includes('qoder')) s.agentOrder.push('qoder')
      s.migrations.qoder = true
    }
    for (const id of Object.keys(s.bindings)) if (!s.agents.includes(id)) delete s.bindings[id]
    return s
  } catch {
    return { accounts: {}, bindings: {}, order: [], agents: [...CORE_AGENT_IDS], agentOrder: [...CORE_AGENT_IDS] }
  }
}

function writeState(state) {
  ensureDirs()
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
}

/* ---------- lark-cli adapters ---------- */

async function larkVersion() {
  const { out } = await runLark(['--version'])
  return out.trim().replace(/^lark-cli version\s*/i, '') || 'unknown'
}

async function listProfiles() {
  const { out } = await runLark(['profile', 'list'])
  return parseJson(out, []) || []
}

async function authStatus(profile) {
  let { out } = await runLark(['--profile', profile, 'auth', 'status'])
  let j = parseJson(out, null)
  if (!j || j.ok === false) {
    return { tokenStatus: 'error', user: null, error: j?.error?.message || 'auth status failed' }
  }
  let user = j.identities?.user
  let tokenStatus = user?.tokenStatus || user?.status || 'unknown'
  if (tokenStatus === 'needs_refresh' && user?.available !== false) {
    // Access token expired (common after a reboot/sleep). lark-cli refreshes it
    // automatically on the next user API call, so make a tiny read-only call now
    // and re-read the status; this avoids showing a false "unauthorized" state.
    await runLark(['--profile', profile, 'api', 'GET', '/open-apis/authen/v1/user_info'], { timeout: 30000 })
    const retry = await runLark(['--profile', profile, 'auth', 'status'])
    const j2 = parseJson(retry.out, null)
    if (j2 && j2.ok !== false && j2.identities?.user) {
      j = j2
      user = j2.identities.user
      tokenStatus = user?.tokenStatus || user?.status || 'unknown'
    }
  }
  return {
    tokenStatus: user?.tokenStatus || user?.status || 'unknown',
    identity: j.identity || j.defaultAs || null,
    user: user?.userName || null,
    openId: user?.openId || null,
    scopes: typeof user?.scope === 'string' ? user.scope.split(/\s+/).filter(Boolean).length : 0,
    bot: j.identities?.bot?.status || null,
  }
}

async function addProfile({ appId, appSecret, brand = 'feishu', label }) {
  const args = ['profile', 'add', '--name', appId, '--app-id', appId, '--brand', brand, '--app-secret-stdin']
  const { code, out, err } = await runLark(args, { stdin: `${appSecret}\n` })
  if (code !== 0) {
    const j = parseJson(out)
    throw new Error(j?.error?.message || err.trim() || `profile add failed (exit ${code})`)
  }
  const state = readState()
  state.accounts[appId] = { label: label || appId, brand }
  if (!state.order.includes(appId)) state.order.push(appId)
  writeState(state)
  return state
}

/* ---------- shims ---------- */

function shimPath(agent) {
  return path.join(SHIM_ROOT, agent, 'lark-cli')
}

function shimScript(agent, profile) {
  const head = `#!/bin/bash
# generated by Alark — agent=${agent} account=${profile}
# Safe to edit? No: it is rewritten on every apply.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
`
  if (!profile) {
    return `${head}echo "Alark: agent '${agent}' has no Feishu account bound. Open Alark and pick one." >&2
exit 78
`
  }
  return `${head}# The binding is resolved at call time. Strip any --profile the caller passes:
# an agent may repeat an old profile from earlier conversation context.
args=()
skip=0
for a in "$@"; do
  if [ "$skip" = 1 ]; then skip=0; continue; fi
  case "$a" in
    --profile) skip=1; continue ;;
    --profile=*) continue ;;
  esac
  args+=("$a")
done
exec "${LARK}" --profile "${profile}" "\${args[@]}"
`
}

function enabledAgents(state) {
  return AGENT_CATALOG
    .filter((a) => state.agents.includes(a.id))
    .sort((x, y) => state.agentOrder.indexOf(x.id) - state.agentOrder.indexOf(y.id))
}

const LARK_ROUTER = `#!/bin/bash
# Alark lark-cli router. Installed by Alark; do not edit.
# Some agents (e.g. WorkBuddy) call bare "lark-cli" from their shell. This
# router looks at the calling process/environment and forwards to that
# agent's Alark shim, so the account follows Alark settings even mid-chat.
REAL="/opt/homebrew/bin/lark-cli"
shopt -s nocasematch 2>/dev/null
agent="$ALARK_AGENT"
if [ -z "$agent" ] && { [ -n "$DSH_SESSION_ID" ] || [ -n "$DSH_PROFILE" ]; }; then agent="dsh"; fi
if [ -z "$agent" ] && { [ -n "$QODER_CONFIG_DIR" ] || [ -n "$QODER_CLI_VERSION" ] || [ -n "$QODER_WORKSPACE" ]; }; then agent="qoder"; fi
if [ -z "$agent" ]; then
  pid=$PPID
  i=0
  while [ -n "$pid" ] && [ "$pid" != "0" ] && [ "$pid" != "1" ] && [ "$i" -lt 12 ]; do
    cmd=$(/bin/ps -o command= -p "$pid" 2>/dev/null)
    case "$cmd" in
      *workbuddy*) agent="workbuddy"; break ;;
      *"deepseek harness"*) agent="dsh"; break ;;
      *codex*) agent="codex"; break ;;
      *qoder*) agent="qoder"; break ;;
      *claude*) agent="claude"; break ;;
      *gemini*) agent="gemini"; break ;;
      *opencode*) agent="opencode"; break ;;
    esac
    pid=$(/bin/ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
    i=$((i+1))
  done
fi
shim="$HOME/.alark/shims/$agent/lark-cli"
if [ -n "$agent" ] && [ -x "$shim" ]; then exec "$shim" "$@"; fi
exec "$REAL" "$@"
`

async function installLarkRouter() {
  // ~/.alark/bin is the canonical spot; ~/.mavis/bin is first in this user's
  // shell PATH (zshrc) and is what WorkBuddy's sandbox sees first.
  const dirs = [path.join(HOME, '.alark', 'bin'), path.join(HOME, '.mavis', 'bin')]
  for (const dir of dirs) {
    try {
      await fsp.mkdir(dir, { recursive: true })
      const file = path.join(dir, 'lark-cli')
      await fsp.writeFile(file, LARK_ROUTER)
      await fsp.chmod(file, 0o755)
    } catch (err) {
      console.error(`[alark] router install failed for ${dir}: ${err.message}`)
    }
  }
}

async function applyShims() {
  const state = readState()
  const written = []
  for (const agent of enabledAgents(state)) {
    const profile = state.bindings[agent.id] || null
    const dir = path.join(SHIM_ROOT, agent.id)
    await fsp.mkdir(dir, { recursive: true })
    const file = path.join(dir, 'lark-cli')
    await fsp.writeFile(file, shimScript(agent.id, profile))
    await fsp.chmod(file, 0o755)
    written.push({ agent: agent.id, profile, shim: file })
  }
  await syncWorkBuddyDefault(state)
  return written
}

// WorkBuddy ships its own lark-cli (under ~/.workbuddy/binaries) and runs it
// with the global default profile instead of our shim. Keep that default
// aligned with the account bound to WorkBuddy in Alark, so a switch in Alark
// takes effect immediately (same conversation, no restart).
async function syncWorkBuddyDefault(state) {
  if (!state.agents.includes('workbuddy')) return
  const profile = state.bindings.workbuddy
  if (!profile || !state.accounts[profile]) return
  try {
    const { out } = await runLark(['profile', 'list'])
    const profiles = parseJson(out, []) || []
    const active = profiles.find((p) => p.active)
    if (active && (active.appId || active.name) === profile) return
    const res = await runLark(['profile', 'use', profile])
    if (res.code !== 0) console.error('[alark] profile use failed:', (res.err || res.out).slice(0, 300))
  } catch (err) {
    console.error('[alark] syncWorkBuddyDefault failed:', err.message)
  }
}

/* ---------- agent instruction blocks ---------- */

const MARK_BEGIN = '<!-- alark:begin (managed, do not edit inside) -->'
const MARK_END = '<!-- alark:end -->'

function managedBlock(agent, profile, label) {
  const shim = shimPath(agent.id)
  const safeLabel = String(label || '').replace(/[\r\n]+/g, ' ').trim()
  const account = profile
    ? (safeLabel && safeLabel !== profile ? `${safeLabel}（App ID：${profile}）` : `App ID：${profile}`)
    : ''
  const rule = profile
    ? `本机通过 Alark 管理飞书账号。当前 Alark 给 ${agent.name} 绑定的账号是：${account}。调用飞书时请一律使用 \`${shim}\`；不要自行加 \`--profile\`，也不要用裸 \`lark-cli\`。\`${shim}\` 每次调用都会读取 Alark 里的最新绑定——账号可能在同一个对话中途被切换，所以不要记住或复用之前对话里的账号名、App ID 或 \`--profile\`。`
    : `本机 Alark 尚未给 ${agent.name} 绑定飞书账号。调用飞书请使用 \`${shim}\`；如果它提示未绑定，请让用户在 Alark 里选账号并点“绑定”。不要用裸 \`lark-cli\`。`
  const accountRules = profile ? `
- 如果当前对话是在切换账号之前开始的，旧消息里的文档 / Wiki / 多维表格链接、token 可能属于上一个账号：先提醒用户旧链接可能失效、建议新开对话；继续操作前必须按当前账号重新搜索或确认目标，不要直接复用历史链接。
- 遇到无权限错误（如 \`131006\` Wiki 无权限、\`3380004\` 文档无权限、\`91403\` 多维表格无权限）：立即停止重试该链接，不要切换 profile、不要用其它账号绕过、不要修改账号绑定。明确告诉用户当前绑定账号是「${safeLabel || profile}」，目标链接属于其他账号或未获授权；请用户选择：在飞书中把当前账号加入协作者后重试，或改用当前账号下可访问的文档（先按标题重新搜索并列出候选）。
- 不确定某个 Wiki 是否属于当前账号时，可运行 \`${shim} wiki +space-list --as user --format json\` 查看当前账号可访问的空间；不要用其他账号试探。` : ''
  return `${MARK_BEGIN}
## Feishu 账号绑定

${rule}

- 可用账号以 \`lark-cli profile list\` 为准；不要执行 \`lark-cli profile use\`（会改全局活动账号）。若用户要用另一个飞书账号，请让用户在 Alark 里切换该 Agent 的绑定（不要自行切换 profile）。${accountRules}
- 写操作（发消息、改文档、删记录）先确认目标账号，别跨账号误操作。
- 飞书操作技能说明在 \`${path.join(HOME, '.agents', 'skills')}/lark-*/SKILL.md\`，不确定命令用法时先读对应文件。
${MARK_END}`
}

async function upsertManagedBlock(file, block) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  let text = ''
  if (fs.existsSync(file)) text = await fsp.readFile(file, 'utf8')
  // Also recognise the old "feishu-hub" markers so the block is replaced, not duplicated.
  const beginMatch = text.match(/<!-- (?:alark|feishu-hub):begin[^>]*-->/)
  const endTag = /<!-- (?:alark|feishu-hub):end -->/
  if (beginMatch) {
    const start = beginMatch.index
    const rest = text.slice(start)
    const endMatch = rest.match(endTag)
    if (endMatch) {
      const end = start + endMatch.index + endMatch[0].length
      text = text.slice(0, start) + block + text.slice(end)
    } else {
      text = text.slice(0, start) + block + '\n'
    }
  } else {
    text = text.trimEnd() + (text.trim() ? '\n\n' : '') + block + '\n'
  }
  await fsp.writeFile(file, text)
}

async function removeManagedBlock(file) {
  if (!fs.existsSync(file)) return
  const text = await fsp.readFile(file, 'utf8')
  const beginMatch = text.match(/<!-- (?:alark|feishu-hub):begin[^>]*-->/)
  if (!beginMatch) return
  const start = beginMatch.index
  const rest = text.slice(start)
  const endMatch = rest.match(/<!-- (?:alark|feishu-hub):end -->/)
  const cutEnd = endMatch ? start + endMatch.index + endMatch[0].length : text.length
  const next = (text.slice(0, start) + text.slice(cutEnd)).trim()
  if (next) await fsp.writeFile(file, next + '\n')
  else await fsp.rm(file, { force: true })
}

// Support for unverified optional agents was removed in 0.9.0; clean up any
// shims / managed instruction blocks left over from earlier versions.
async function cleanupRemovedAgents() {
  const removed = [
    { id: 'claude', instruction: path.join(HOME, '.claude', 'CLAUDE.md') },
    { id: 'gemini', instruction: path.join(HOME, '.gemini', 'GEMINI.md') },
    { id: 'opencode', instruction: path.join(HOME, '.config', 'opencode', 'AGENTS.md') },
  ]
  for (const a of removed) {
    try { await fsp.rm(path.join(SHIM_ROOT, a.id), { recursive: true, force: true }) } catch {}
    try { await removeManagedBlock(a.instruction) } catch {}
  }
}

async function writeAgentInstructions() {
  const state = readState()
  const out = []
  for (const agent of enabledAgents(state)) {
    const profile = state.bindings[agent.id] || null
    const label = profile ? state.accounts[profile]?.label || profile : ''
    const block = managedBlock(agent, profile, label)
    if (agent.instruction) {
      const file = agent.instruction()
      await upsertManagedBlock(file, block)
      out.push(file)
    }
  }
  return out
}

async function writeIntegrationsNote() {
  const state = readState()
  const version = await larkVersion()
  const agents = enabledAgents(state)
  const rows = agents.map((a) => {
    const p = state.bindings[a.id]
    const label = p ? state.accounts[p]?.label || p : '（未绑定）'
    return `| ${a.name} | \`${p || '-'}\` | ${label} | \`${shimPath(a.id)}\` |`
  }).join('\n')
  const agentsDetail = agents.map((a) => {
    const file = a.instruction ? a.instruction() : null
    const how = a.id === 'dsh'
      ? '连接器读取 `binDir` 下的 `lark-cli`，把 binDir 指向该 shim 目录即可（Alark 已为你配置）。'
      : file
        ? `Alark 在 \`${file}\` 维护托管规则块；把 shim 目录放到该 Agent 的 PATH 最前面更稳妥。`
        : a.how
    return `### ${a.name}\n\n${how}`
  }).join('\n\n')
  const note = `# Alark 集成说明

由 Alark 生成，切换绑定或增删 Agent 时自动重写。lark-cli: ${LARK} (${version})

| Agent | appId | 账号 | shim |
|---|---|---|---|
${rows}

${agentsDetail}

## 通用说明

- 所有 Agent 调用的都必须是各自 shim 目录下的 \`lark-cli\`；直接使用 \`/opt/homebrew/bin/lark-cli\` 会落到当前活动 profile。
- 共享飞书技能库：\`${path.join(HOME, '.agents', 'skills')}/lark-*\`。
- PATH 引用（仅当该 Agent 需要从命令行找 lark-cli 时）：

\`\`\`sh
${agents.map((a) => `export PATH="${path.join(SHIM_ROOT, a.id)}:$PATH"   # ${a.name}`).join('\n')}
\`\`\`
`
  await fsp.mkdir(DATA_DIR, { recursive: true })
  await fsp.writeFile(NOTES_FILE, note)
  return NOTES_FILE
}

/* ---------- HTTP ---------- */

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (c) => {
      chunks.push(c)
      if (chunks.reduce((n, b) => n + b.length, 0) > 1 << 20) reject(new Error('body too large'))
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      resolve(raw ? parseJson(raw, {}) : {})
    })
    req.on('error', reject)
  })
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  const payload = Buffer.isBuffer(body) ? body : (typeof body === 'string' ? body : JSON.stringify(body))
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(payload)
}

async function statePayload() {
  const state = readState()
  const profiles = await listProfiles()
  const known = new Set(profiles.map((p) => p.appId || p.name))
  const ids = new Set([...known, ...Object.keys(state.accounts)])
  const accounts = []
  for (const appId of ids) {
    const p = profiles.find((x) => (x.appId || x.name) === appId) || {}
    const meta = state.accounts[appId] || {}
    const detail = p.appId ? await authStatus(appId) : { tokenStatus: 'not-configured', user: null }
    accounts.push({
      profile: appId,
      label: meta.label || p.user || appId,
      brand: meta.brand || p.brand || 'feishu',
      user: detail.user || p.user || null,
      tokenStatus: p.tokenStatus || detail.tokenStatus,
      identity: detail.identity || null,
      scopes: detail.scopes ?? null,
      active: !!p.active,
      shim: shimPath('dsh'),
    })
  }
  const order = state.order || []
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length)
  accounts.sort((a, b) => rank(a.profile) - rank(b.profile) || (a.label > b.label ? 1 : -1))
  let version = ''
  try { version = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8')).version || '' } catch {}
  return {
    version,
    larkCli: LARK,
    larkVersion: await larkVersion(),
    dataDir: DATA_DIR,
    accounts,
    agents: enabledAgents(state).map((a) => ({
      id: a.id,
      name: a.name,
      how: a.how,
      shim: shimPath(a.id),
      bound: state.bindings[a.id] || null,
    })),
    bindings: state.bindings,
    catalog: AGENT_CATALOG.map((a) => ({
      id: a.id,
      name: a.name,
      how: a.how,
      core: !!a.core,
      enabled: state.agents.includes(a.id),
      installed: true,
    })),
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  const p = url.pathname
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      const html = await fsp.readFile(path.join(HERE, 'public', 'index.html'), 'utf8')
      return send(res, 200, html, 'text/html; charset=utf-8')
    }
    if (req.method === 'GET' && (p === '/popover' || p === '/popover.html')) {
      const html = await fsp.readFile(path.join(HERE, 'public', 'popover.html'), 'utf8')
      return send(res, 200, html, 'text/html; charset=utf-8')
    }
    if (req.method === 'GET' && (p === '/settings' || p === '/settings.html')) {
      const html = await fsp.readFile(path.join(HERE, 'public', 'settings.html'), 'utf8')
      return send(res, 200, html, 'text/html; charset=utf-8')
    }
    if (req.method === 'GET' && p.startsWith('/support/')) {
      const name = path.basename(p)
      if (!['wechat-pay.png', 'alipay.png'].includes(name)) return send(res, 404, { error: 'not found' })
      const image = await fsp.readFile(path.join(HERE, 'docs', 'support', name))
      return send(res, 200, image, 'image/png')
    }
    if (req.method === 'GET' && p === '/api/state') return send(res, 200, await statePayload())

    if (req.method === 'POST' && p === '/api/account') {
      const body = await readBody(req)
      const appId = String(body.appId || '').trim()
      const appSecret = String(body.appSecret || '').trim()
      if (!appId || !appSecret) return send(res, 400, { error: 'appId 与 appSecret 必填' })
      if (!/^[A-Za-z0-9_-]{3,128}$/.test(appId)) return send(res, 400, { error: 'App ID 格式不正确（仅支持字母、数字、下划线和连字符）' })
      await addProfile({ appId, appSecret, brand: body.brand || 'feishu', label: typeof body.label === 'string' ? body.label.trim() : '' })
      await applyShims()
      return send(res, 200, await statePayload())
    }

    if (req.method === 'POST' && p === '/api/bind') {
      const body = await readBody(req)
      const state = readState()
      if (!state.agents.includes(body.agent)) return send(res, 400, { error: 'unknown agent' })
      if (body.profile) {
        const profiles = await listProfiles()
        const known = new Set([...Object.keys(state.accounts), ...profiles.map((x) => x.appId || x.name)])
        if (!known.has(body.profile)) return send(res, 400, { error: '未知飞书账号' })
        state.bindings[body.agent] = body.profile
      } else delete state.bindings[body.agent]
      writeState(state)
      const shims = await applyShims()
      const files = await writeAgentInstructions()
      const note = await writeIntegrationsNote()
      return send(res, 200, { ok: true, shims, files, note, state: await statePayload() })
    }

    if (req.method === 'POST' && p === '/api/order') {
      const body = await readBody(req)
      if (!Array.isArray(body.order)) return send(res, 400, { error: 'order 必须是数组' })
      const state = readState()
      const next = body.order.filter((id) => typeof id === 'string' && state.accounts[id])
      for (const id of Object.keys(state.accounts)) if (!next.includes(id)) next.push(id)
      state.order = next
      writeState(state)
      return send(res, 200, await statePayload())
    }

    if (req.method === 'POST' && p === '/api/agent-add') {
      const body = await readBody(req)
      const entry = AGENT_CATALOG.find((a) => a.id === body.id)
      if (!entry) return send(res, 400, { error: '不支持的 Agent' })
      const state = readState()
      if (!state.agents.includes(entry.id)) state.agents.push(entry.id)
      if (!state.agentOrder.includes(entry.id)) state.agentOrder.push(entry.id)
      writeState(state)
      const shims = await applyShims()
      const files = await writeAgentInstructions()
      const note = await writeIntegrationsNote()
      return send(res, 200, { ok: true, shims, files, note, state: await statePayload() })
    }

    if (req.method === 'POST' && p === '/api/agent-remove') {
      const body = await readBody(req)
      const state = readState()
      if (!state.agents.includes(body.id)) return send(res, 400, { error: 'Agent 未启用' })
      const entry = AGENT_CATALOG.find((a) => a.id === body.id)
      state.agents = state.agents.filter((id) => id !== body.id)
      state.agentOrder = (state.agentOrder || []).filter((id) => id !== body.id)
      delete state.bindings[body.id]
      writeState(state)
      try { await fsp.rm(path.join(SHIM_ROOT, body.id), { recursive: true, force: true }) } catch {}
      if (entry?.instruction) await removeManagedBlock(entry.instruction())
      const shims = await applyShims()
      const files = await writeAgentInstructions()
      const note = await writeIntegrationsNote()
      return send(res, 200, { ok: true, shims, files, note, state: await statePayload() })
    }

    if (req.method === 'POST' && p === '/api/agent-order') {
      const body = await readBody(req)
      if (!Array.isArray(body.order)) return send(res, 400, { error: 'order 必须是数组' })
      const state = readState()
      const next = body.order.filter((id) => typeof id === 'string' && state.agents.includes(id))
      for (const id of state.agents) if (!next.includes(id)) next.push(id)
      state.agentOrder = next
      writeState(state)
      return send(res, 200, await statePayload())
    }

    if (req.method === 'POST' && p === '/api/apply') {
      const shims = await applyShims()
      const files = await writeAgentInstructions()
      const note = await writeIntegrationsNote()
      return send(res, 200, { ok: true, shims, files, note })
    }

    if (req.method === 'POST' && p === '/api/account/remove') {
      const body = await readBody(req)
      if (!body.profile) return send(res, 400, { error: 'profile 必填' })
      const { code, out } = await runLark(['profile', 'remove', body.profile])
      if (code !== 0) return send(res, 400, { error: parseJson(out)?.error?.message || 'remove failed' })
      const state = readState()
      delete state.accounts[body.profile]
      state.order = (state.order || []).filter((id) => id !== body.profile)
      for (const [agent, prof] of Object.entries(state.bindings)) {
        if (prof === body.profile) delete state.bindings[agent]
      }
      writeState(state)
      await applyShims()
      await writeAgentInstructions()
      await writeIntegrationsNote()
      return send(res, 200, await statePayload())
    }

    if (req.method === 'POST' && p === '/api/account/login') {
      const body = await readBody(req)
      const profile = body.profile
      if (!profile) return send(res, 400, { error: 'profile 必填' })
      const { code, out, err } = await runLark(['--profile', profile, 'auth', 'login', '--no-wait', '--json'])
      const j = parseJson(out)
      if (code !== 0 || !j || j.ok === false) {
        return send(res, 400, { error: j?.error?.message || err.trim() || 'login start failed', raw: out.slice(0, 2000) })
      }
      const deviceCode = j.device_code || j.deviceCode || j.code
      const verificationUrl = j.verification_url || j.verification_uri || j.verificationUrl || j.url
      if (!deviceCode) return send(res, 400, { error: '登录响应缺少 device code', raw: out.slice(0, 2000) })
      const id = crypto.randomUUID()
      jobs.set(id, { profile, state: 'pending', url: verificationUrl, code: deviceCode })
      runLark(['--profile', profile, 'auth', 'login', '--device-code', deviceCode, '--json'], { timeout: 300000 }).then(async (r) => {
        const job = jobs.get(id)
        if (!job) return
        job.state = r.code === 0 ? 'done' : 'failed'
        job.detail = (parseJson(r.out)?.error?.message) || r.err.trim() || ''
        if (r.code === 0) {
          try {
            await applyShims()
            await writeAgentInstructions()
            await writeIntegrationsNote()
          } catch (err) {
            console.error('[alark] post-login refresh failed:', err.message)
          }
        }
      }).catch((err) => {
        const job = jobs.get(id)
        if (job) { job.state = 'failed'; job.detail = err?.message || String(err) }
      })
      return send(res, 200, { id, url: verificationUrl, code: deviceCode, raw: j })
    }

    if (req.method === 'GET' && p.startsWith('/api/login/')) {
      const id = p.slice('/api/login/'.length)
      const job = jobs.get(id)
      if (!job) return send(res, 404, { error: 'unknown login job' })
      return send(res, 200, job)
    }

    return send(res, 404, { error: 'not found' })
  } catch (err) {
    return send(res, 500, { error: err?.message || String(err) })
  }
})

export function startServer({ port = DEFAULT_PORT, host = '127.0.0.1' } = {}) {
  ensureDirs()
  writeState(readState()) // persist migrated/default fields (order, agents, agentOrder)
  // Refresh generated shims and agent instruction blocks on every launch so
  // upgrades (including the current-account rules in AGENTS.md) take effect immediately.
  applyShims().catch((err) => console.error('[alark] applyShims failed:', err.message))
  writeAgentInstructions().catch((err) => console.error('[alark] writeAgentInstructions failed:', err.message))
  writeIntegrationsNote().catch((err) => console.error('[alark] writeIntegrationsNote failed:', err.message))
  installLarkRouter().catch((err) => console.error('[alark] installLarkRouter failed:', err.message))
  cleanupRemovedAgents().catch((err) => console.error('[alark] cleanupRemovedAgents failed:', err.message))
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, async () => {
      const v = await larkVersion().catch(() => '?')
      const actual = server.address().port
      const info = { port: actual, url: `http://${host}:${actual}`, larkCli: LARK, larkVersion: v, dataDir: DATA_DIR }
      resolve({ ...info, close: () => new Promise((r) => server.close(r)) })
    })
  })
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirectRun) {
  startServer().then(({ url, larkCli, larkVersion }) => {
    console.log(`alark       ${url}`)
    console.log(`lark-cli    ${larkCli} (${larkVersion})`)
    console.log(`data        ${DATA_DIR}`)
  }).catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
