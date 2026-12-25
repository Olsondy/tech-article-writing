#!/usr/bin/env node
/**
 * 润色对比页（本地小服务，只读）。在博客项目目录里运行，任选两版并排，标出增删和挪动。
 *
 * 改稿放在 .tech-writing/drafts/<名字>/<文章原路径>，一个名字一版（如 agy、claude），源文件保持不动。
 *
 * 启动：
 *   node <skill>/scripts/polish-diff.mjs [--open] [--article <路径>] [--draft <名字>] [--base <git 版本>] [--port 4330] [--host] [--root <项目根>]
 *     --open     启动后在浏览器打开
 *     --article  打开时直接选中这篇（源文件路径）
 *     --draft    打开时右边显示哪一版；不传时取最近更新的一版
 *     --base     源文件被直接改过时，改之前的内容取自哪个版本；不传时用当前分支从默认分支分出来的位置
 *     --host     允许局域网访问（同一网络的人都能看到未发布的改稿）；不传只监听 127.0.0.1
 *
 * 采用某一版（作者确认后才执行）：覆盖源文件并删掉这份改稿，其他版本保留
 *   node <skill>/scripts/polish-diff.mjs apply <文章路径> --draft <名字> [--force]
 *   源文件在改稿之后又改过时会拒绝，避免覆盖作者的修改；确认要覆盖再加 --force
 *
 * 每次打开都重新计算，文件一变页面自动刷新。端口上已有同一项目的对比页时直接复用；被占用时自动换下一个端口。
 */
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { checkProtected, diffArticle } from './lib/diff.mjs'
import { findRoot, loadProject } from './lib/project.mjs'

const args = process.argv.slice(2)
const argValue = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback
}
const ROOT = findRoot(argValue('--root', process.cwd()))
const LAN = args.includes('--host')
const FIRST_PORT = Number(argValue('--port', 4330))
const MAX_PORT_TRIES = 10
const DRAFTS = path.join('.tech-writing', 'drafts')
const SOURCE = 'source'
const BEFORE = 'before'

const fail = (message) => {
  process.stderr.write(`失败：${message}\n`)
  process.exit(1)
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
const tryGit = (...a) => {
  try {
    return git(...a).trim()
  } catch {
    return ''
  }
}

function resolveBase() {
  const wanted = argValue('--base', null)
  if (wanted) {
    const sha = tryGit('rev-parse', '--verify', '--quiet', '--end-of-options', `${wanted}^{commit}`)
    if (!sha) fail(`找不到 git 版本：${wanted}`)
    return sha
  }
  const remote = tryGit('symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD')
  for (const ref of [remote, 'main', 'master'].filter(Boolean)) {
    const sha = tryGit('merge-base', 'HEAD', ref)
    if (sha) return sha
  }
  return tryGit('rev-parse', '--verify', '--quiet', 'HEAD') || fail(`${ROOT} 不是 git 仓库，或还没有提交`)
}

const BASE = resolveBase()
const SCAN = loadProject(ROOT).wechat.scanDirs

const abs = (f) => path.join(ROOT, f)
const mtime = (f) => statSync(abs(f)).mtimeMs
const toPosix = (f) => f.split(path.sep).join('/')
const draftPath = (name, f) => path.join(DRAFTS, name, f)

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) return walk(full)
    return e.isFile() && /\.mdx?$/.test(e.name) ? [full] : []
  })
}

/** 有改稿的文章 → 各版名字，最近更新的在前 */
function findDrafts() {
  const map = new Map()
  const top = abs(DRAFTS)
  if (!existsSync(top)) return map
  for (const e of readdirSync(top, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    for (const full of walk(path.join(top, e.name))) {
      const f = toPosix(path.relative(path.join(top, e.name), full))
      if (existsSync(abs(f))) map.set(f, [...(map.get(f) ?? []), e.name])
    }
  }
  for (const [f, names] of map) names.sort((a, b) => mtime(draftPath(b, f)) - mtime(draftPath(a, f)))
  return map
}

/** 源文件被直接改过的文章 */
const editedSources = () =>
  new Set(git('diff', '--name-only', '-z', '--no-renames', '--diff-filter=M', BASE, '--', '*.md', '*.mdx').split('\0').filter(Boolean))

/** 列表：每篇有哪些版本可看。扫描目录之外的 Markdown（README 等）排在后面 */
function listArticles() {
  const drafts = findDrafts()
  const edited = editedSources()
  const inScan = (f) => SCAN.some((d) => f.startsWith(d.replace(/\/?$/, '/')))
  return [...new Set([...drafts.keys(), ...edited])]
    .filter((f) => existsSync(abs(f)))
    .sort((a, b) => drafts.has(b) - drafts.has(a) || inScan(b) - inScan(a) || b.localeCompare(a))
    .map((file) => ({ file, drafts: drafts.get(file) ?? [], edited: edited.has(file) }))
}

const versionsOf = (a) => [...(a.edited ? [BEFORE] : []), SOURCE, ...a.drafts.map((n) => `draft:${n}`)]
const labelOf = (v) => ({ [BEFORE]: `改动前（${BASE.slice(0, 7)}）`, [SOURCE]: '原文（源文件）' })[v] ?? `${v.slice(6)} 版`
const readVersion = (f, v) =>
  v === BEFORE ? git('show', `${BASE}:${f}`) : readFileSync(abs(v === SOURCE ? f : draftPath(v.slice(6), f)), 'utf8')

/** 从地址参数定出看哪篇、左右各是哪一版；只接受列表里有的，其余回到默认 */
function select(params) {
  const articles = listArticles()
  const article = articles.find((a) => a.file === params.get('a')) ?? articles[0]
  if (!article) return { articles }
  const versions = versionsOf(article)
  const pick = (key, fallback) => (versions.includes(params.get(key)) ? params.get(key) : fallback)
  const hasDraft = article.drafts.length > 0
  return { articles, article, versions, left: pick('l', hasDraft ? SOURCE : BEFORE), right: pick('r', hasDraft ? `draft:${article.drafts[0]}` : SOURCE) }
}

const titleOf = (raw, f) => raw.match(/^title:\s*(.+)$/m)?.[1].trim().replace(/^(['"])(.*)\1$/, '$2') || path.basename(f)

const side = (parts, key, tag) =>
  parts.map((p) => (!p[key] ? '' : p.type === 'same' ? esc(p[key]) : `<${tag}>${esc(p[key])}</${tag}>`)).join('')

function renderRow({ type, kind, parts }) {
  const left = type === 'add' || type === 'move-to' ? '' : side(parts, 'del', 'del')
  const right = type === 'remove' || type === 'move-from' ? '' : side(parts, 'ins', 'ins')
  const note = { 'move-from': ['挪走了，内容在右栏别处', ''], 'move-to': ['', '从原文别处挪来'] }[type] ?? ['', '']
  const cell = (n, html) => (html ? `<div>${n ? `<i>${n}</i>` : ''}${html}</div>` : '<div class="none"></div>')
  return `<div class="row ${type} ${kind}">${cell(note[0], left)}${cell(note[1], right)}</div>`
}

function renderCheck(before, after) {
  const bad = checkProtected(before, after).filter((c) => c.lost.length || c.added.length)
  if (!bad.length) return '<p class="check ok">front-matter、代码、链接、数字都没变</p>'
  const list = (label, xs) => (xs.length ? `${label}${xs.slice(0, 8).map((x) => `<code>${esc(x.length > 60 ? `${x.slice(0, 60)}…` : x)}</code>`).join(' ')}${xs.length > 8 ? ` 等 ${xs.length} 处` : ''}` : '')
  return `<div class="check warn"><b>这些内容有变化，请核对</b><ul>${bad.map((c) => `<li>${c.label}：${[list('少了 ', c.lost), list('多了 ', c.added)].filter(Boolean).join('；')}</li>`).join('')}</ul></div>`
}

const CSS = `
*{box-sizing:border-box}body{margin:0;font:16px/1.8 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#22272e;background:#f3f4f6;display:grid;grid-template-columns:270px minmax(0,1fr)}
nav{position:sticky;top:0;height:100vh;overflow:auto;background:#fff;border-right:1px solid #dde1e5;padding:16px 10px}nav h1{font-size:15px;margin:0 8px 10px}
nav a{display:block;padding:7px 8px;border-radius:6px;color:inherit;text-decoration:none;font-size:14px;line-height:1.5}nav a small{display:block;color:#5b6570;font-size:12px;overflow-wrap:anywhere}nav a:hover,nav a:focus-visible{background:#eceff2}nav a[aria-current]{background:#dfe7f5}
main{padding:0 20px 60px;max-width:1500px;width:100%}.top{position:sticky;top:0;z-index:1;background:#f3f4f6;padding:12px 0 8px}h2{font-size:19px;line-height:1.4;margin:0 0 6px}
.legend{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;font-size:14px}.legend span{padding:1px 8px;border-radius:4px}.legend label{margin-left:auto}
.check{font-size:14px;margin:8px 0;padding:8px 14px;border-radius:6px;overflow-wrap:anywhere}.ok{background:#e2f5e7;color:#0d5426}.warn{background:#fff0d0;color:#6b4400}.check ul{margin:4px 0 0;padding-left:20px}.check code{background:#fff8;padding:0 4px}
.row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-bottom:8px}.row>div{background:#fff;border-radius:6px;padding:9px 16px;white-space:pre-wrap;overflow-wrap:anywhere;border-left:5px solid transparent}.row>.none{background:none}
.same>div{color:#6b7480}.change>div:first-child,.remove>div:first-child{border-color:#d92d20}.change>div:last-child,.add>div:last-child{border-color:#12873d}
.move-from>div:first-child,.move-to>div:last-child{border-color:#2563eb;background:#e3edff}.heading>div{font-size:18px;font-weight:600}.code>div,.meta>div{font:13px/1.7 Menlo,Consolas,monospace}
i{display:block;font-style:normal;font-size:13px;font-weight:600;color:#1d4ed8}del,.d{background:#ffb8b0;color:#7a130b}del{text-decoration:line-through}ins,.a{background:#9be8b0;color:#06421b;text-decoration:none}.m{background:#c7dbff;color:#1d4ed8}
body.only .same{display:none}select{font:inherit;padding:2px 6px;border:1px solid #c5ccd3;border-radius:6px;background:#fff}.pick{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-top:8px;font-size:14px}
.empty{margin-top:20vh;text-align:center;color:#5b6570}
@media(max-width:900px){body{display:block}nav{position:static;height:auto;max-height:35vh;border:0}main{padding:0 12px 40px}.top{position:static}.row{grid-template-columns:1fr;gap:3px}.row>.none,.same>div:last-child{display:none}}`

function renderPage({ articles, article, versions, left, right }) {
  const nav = articles
    .map(({ file, drafts, edited }) => {
      const tags = [...drafts.map((n) => `${n} 版`), ...(edited ? ['源文件已改'] : [])].join(' · ')
      return `<a href="/?a=${encodeURIComponent(file)}"${file === article?.file ? ' aria-current="page"' : ''}>${esc(titleOf(readFileSync(abs(file), 'utf8'), file))}<small>${esc(tags)}</small><small>${esc(file)}</small></a>`
    })
    .join('')
  let body = '<p class="empty">还没有改稿</p>'
  let title = '润色对比'
  if (article) {
    const before = readVersion(article.file, left)
    const after = readVersion(article.file, right)
    const rows = diffArticle(before, after)
    title = titleOf(after, article.file)
    const n = rows.filter((r) => r.type !== 'same' && r.type !== 'move-from').length
    const menu = (key, label, value) =>
      `<label>${label} <select data-key="${key}">${versions.map((v) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(labelOf(v))}</option>`).join('')}</select></label>`
    body = `<div class="top"><h2>${esc(title)}</h2><div class="legend"><span class="d">左边有、右边没有</span><span class="a">右边新写</span><span class="m">挪了位置</span>${n} 段不同<label><input type="checkbox" id="only"> 只看改动</label></div><div class="pick">${menu('l', '左边', left)}${menu('r', '右边', right)}</div></div>${renderCheck(before, after)}${rows.map(renderRow).join('')}`
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · 润色对比</title><style>${CSS}</style></head><body>
<nav><h1>文章（${articles.length}）</h1>${nav}</nav><main>${body}</main><script>
const box=document.getElementById('only'),KEY='polish-only';
if(box){box.checked=localStorage.getItem(KEY)==='1';const f=()=>{document.body.classList.toggle('only',box.checked);localStorage.setItem(KEY,box.checked?'1':'0')};box.onchange=f;f()}
document.querySelectorAll('select').forEach(s=>s.onchange=()=>{const u=new URL(location);u.searchParams.set('a',${JSON.stringify(article?.file ?? '').replace(/</g, '\\u003c')});document.querySelectorAll('select').forEach(x=>u.searchParams.set(x.dataset.key,x.value));location=u});
const stamp=${JSON.stringify(stampOf({ articles, article })).replace(/</g, '\\u003c')};
setInterval(async()=>{if(document.hidden)return;try{const r=await fetch('/api/state'+location.search);const s=await r.json();if(s.stamp!==stamp)location.reload()}catch{}},2000);
</script></body></html>`
}

/** 文章列表、版本或当前这篇的任何一版变了，值就变 */
function stampOf({ articles, article }) {
  const list = articles.map((a) => `${a.file}|${a.edited}|${[...a.drafts].sort()}`).join('\n')
  const times = article ? [article.file, ...[...article.drafts].sort().map((n) => draftPath(n, article.file))].map(mtime) : []
  return createHash('sha1').update(`${list}\n${times}`).digest('hex')
}

const server = createServer((req, res) => {
  const send = (code, type, text) => {
    res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' })
    res.end(text)
  }
  try {
    const url = new URL(req.url, 'http://localhost')
    if (req.method !== 'GET' || !['/', '/api/state'].includes(url.pathname)) return send(404, 'text/plain', 'Not found')
    const view = select(url.searchParams)
    if (url.pathname === '/api/state') return send(200, 'application/json', JSON.stringify({ app: 'polish-diff', version: 2, root: ROOT, base: BASE, lan: LAN, stamp: stampOf(view) }))
    return send(200, 'text/html', renderPage(view))
  } catch (err) {
    process.stderr.write(`${err.stack}\n`)
    return send(500, 'text/plain', `对比页出错：${err.message}`)
  }
})

function openUrl(url) {
  const [cmd, cmdArgs] =
    process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]]
  execFile(cmd, cmdArgs, () => {})
}

const toRel = (target) => toPosix(path.relative(ROOT, path.resolve(process.cwd(), target)))

function announce(port, state) {
  const target = argValue('--article', null)
  const rel = target && toRel(target)
  const article = rel && listArticles().find((a) => a.file === rel)
  if (rel && !article) process.stderr.write(`这篇还没有改稿，源文件也没有改动：${rel}\n`)
  const draft = argValue('--draft', null)
  if (article && draft && !article.drafts.includes(draft)) process.stderr.write(`这篇没有 ${draft} 版\n`)
  const query = article ? `/?a=${encodeURIComponent(rel)}${article.drafts.includes(draft) ? `&r=${encodeURIComponent(`draft:${draft}`)}` : ''}` : '/'
  const local = `http://127.0.0.1:${port}${query}`
  process.stdout.write(`润色对比页${state}：${local}\n`)
  if (LAN)
    for (const net of Object.values(os.networkInterfaces()).flat())
      if (net.family === 'IPv4' && !net.internal) process.stdout.write(`局域网：http://${net.address}:${port}${query}\n`)
  process.stdout.write(`改稿目录：${DRAFTS}\n`)
  if (args.includes('--open')) openUrl(local)
}

/** 端口上有没有程序。只靠 EADDRINUSE 不够：别的程序监听 IPv6 时，127.0.0.1 上的同一端口仍能绑定，会把它挡住 */
const inUse = (port) =>
  Promise.all(
    ['127.0.0.1', '::1'].map(
      (host) =>
        new Promise((resolve) => {
          const socket = connect({ port, host, timeout: 1000 })
          const done = (used) => {
            socket.destroy()
            resolve(used)
          }
          socket.once('connect', () => done(true)).once('error', () => done(false)).once('timeout', () => done(true))
        })
    )
  ).then((r) => r.includes(true))

const tryListen = (port) =>
  new Promise((resolve, reject) => {
    const onError = (err) => (err.code === 'EADDRINUSE' ? resolve(false) : reject(err))
    server.once('error', onError)
    server.listen(port, LAN ? '0.0.0.0' : '127.0.0.1', () => {
      server.off('error', onError)
      resolve(true)
    })
  })

async function start() {
  for (let port = FIRST_PORT; port < FIRST_PORT + MAX_PORT_TRIES; port++) {
    if (await inUse(port)) {
      const running = await fetch(`http://127.0.0.1:${port}/api/state`, { signal: AbortSignal.timeout(3000) })
        .then((r) => r.json())
        .catch(() => null)
      if (running?.app === 'polish-diff' && running.version === 2 && running.root === ROOT && running.base === BASE && (running.lan || !LAN)) return announce(port, '已在运行')
    } else if (await tryListen(port)) return announce(port, '已启动')
  }
  throw new Error(`端口 ${FIRST_PORT}–${FIRST_PORT + MAX_PORT_TRIES - 1} 都被占用，请用 --port 指定一个空闲端口`)
}

/** 采用某一版：覆盖源文件，删掉这份改稿 */
function apply() {
  const target = args[1]
  const name = argValue('--draft', null)
  if (!target || target.startsWith('--') || !name) fail('用法: polish-diff.mjs apply <文章路径> --draft <名字> [--force]')
  const rel = toRel(target)
  if (!findDrafts().get(rel)?.includes(name)) fail(`没有找到 ${name} 版改稿：${rel}`)
  const draft = draftPath(name, rel)
  if (mtime(rel) > mtime(draft) && !args.includes('--force')) fail(`源文件在这份改稿之后又改过，先确认要不要覆盖：${rel}`)
  copyFileSync(abs(draft), abs(rel))
  rmSync(abs(draft))
  process.stdout.write(`已采用 ${name} 版：${rel}\n`)
}

if (args[0] === 'apply') apply()
else start().catch((err) => fail(err.message))
