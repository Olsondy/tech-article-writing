#!/usr/bin/env node
/**
 * 润色对比页（本地小服务，只读）。在博客项目目录里运行，左边原文、右边改后，标出增删和挪动。
 *
 *   node <skill>/scripts/polish-diff.mjs [--open] [--article <路径>] [--base <git 版本>] [--port 4330] [--host] [--root <项目根>]
 *     --open     启动后在浏览器打开
 *     --article  打开时直接选中这篇
 *     --base     原文取自哪个版本；不传时用当前分支从默认分支分出来的位置，在默认分支上就是最新提交
 *     --host     允许局域网访问（同一网络的人都能看到未发布的改稿）；不传只监听 127.0.0.1
 *
 * 列出工作区里相对原文改过的 .md / .mdx。每次打开都重新计算，文件一变页面自动刷新。
 * 端口上已有同一项目、同一原文版本的对比页时直接复用；被别的程序占用时自动换下一个端口。
 */
import { execFile, execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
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

const fail = (message) => {
  process.stderr.write(`对比页启动失败：${message}\n`)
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

/** 相对原文改过的文章。扫描目录之外的 Markdown（README 等）排在后面 */
function changedFiles() {
  const inScan = (f) => SCAN.some((d) => f.startsWith(d.replace(/\/?$/, '/')))
  return git('diff', '--name-only', '-z', '--no-renames', '--diff-filter=M', BASE, '--', '*.md', '*.mdx')
    .split('\0')
    .filter(Boolean)
    .sort((a, b) => inScan(b) - inScan(a) || b.localeCompare(a))
}

const readPair = (f) => ({ before: git('show', `${BASE}:${f}`), after: readFileSync(path.join(ROOT, f), 'utf8') })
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
body.only .same{display:none}.empty{margin-top:20vh;text-align:center;color:#5b6570}
@media(max-width:900px){body{display:block}nav{position:static;height:auto;max-height:35vh;border:0}main{padding:0 12px 40px}.top{position:static}.row{grid-template-columns:1fr;gap:3px}.row>.none,.same>div:last-child{display:none}}`

function renderPage(files, current) {
  const nav = files
    .map((f) => `<a href="/?a=${encodeURIComponent(f)}"${f === current ? ' aria-current="page"' : ''}>${esc(titleOf(readFileSync(path.join(ROOT, f), 'utf8'), f))}<small>${esc(f)}</small></a>`)
    .join('')
  let body = '<p class="empty">没有改动过的文章</p>'
  let title = '润色对比'
  if (current) {
    const { before, after } = readPair(current)
    const rows = diffArticle(before, after)
    title = titleOf(after, current)
    const n = rows.filter((r) => r.type !== 'same' && r.type !== 'move-from').length
    body = `<div class="top"><h2>${esc(title)}</h2><div class="legend"><span class="d">删掉</span><span class="a">新写</span><span class="m">挪了位置</span>${n} 段有改动<label><input type="checkbox" id="only"> 只看改动</label></div></div>${renderCheck(before, after)}${rows.map(renderRow).join('')}`
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · 润色对比</title><style>${CSS}</style></head><body>
<nav><h1>改过的文章（${files.length}）</h1>${nav}</nav><main>${body}</main><script>
const box=document.getElementById('only'),KEY='polish-only';
if(box){box.checked=localStorage.getItem(KEY)==='1';const f=()=>{document.body.classList.toggle('only',box.checked);localStorage.setItem(KEY,box.checked?'1':'0')};box.onchange=f;f()}
let stamp=${JSON.stringify(stampOf(files, current))};
setInterval(async()=>{if(document.hidden)return;try{const r=await fetch('/api/state?a='+encodeURIComponent(${JSON.stringify(current ?? '').replace(/</g, '\\u003c')}));const s=await r.json();if(s.stamp!==stamp)location.reload()}catch{}},2000);
</script></body></html>`
}

const stampOf = (files, current) => `${files.length}:${current ? statSync(path.join(ROOT, current)).mtimeMs : 0}`

const server = createServer((req, res) => {
  const send = (code, type, text) => {
    res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' })
    res.end(text)
  }
  try {
    const url = new URL(req.url, 'http://localhost')
    if (req.method !== 'GET' || !['/', '/api/state'].includes(url.pathname)) return send(404, 'text/plain', 'Not found')
    const files = changedFiles()
    const wanted = url.searchParams.get('a')
    // 只允许读改动列表里的文件
    const current = files.includes(wanted) ? wanted : files[0]
    if (url.pathname === '/api/state') return send(200, 'application/json', JSON.stringify({ app: 'polish-diff', root: ROOT, base: BASE, lan: LAN, stamp: stampOf(files, files.includes(wanted) ? wanted : files[0]) }))
    return send(200, 'text/html', renderPage(files, current))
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

function announce(port, state) {
  const target = argValue('--article', null)
  const rel = target && path.relative(ROOT, path.resolve(process.cwd(), target)).split(path.sep).join('/')
  if (rel && !changedFiles().includes(rel)) process.stderr.write(`这篇相对原文没有改动，或不在 git 里：${rel}\n`)
  const query = rel ? `/?a=${encodeURIComponent(rel)}` : '/'
  const local = `http://127.0.0.1:${port}${query}`
  process.stdout.write(`润色对比页${state}：${local}\n`)
  if (LAN)
    for (const net of Object.values(os.networkInterfaces()).flat())
      if (net.family === 'IPv4' && !net.internal) process.stdout.write(`局域网：http://${net.address}:${port}${query}\n`)
  process.stdout.write(`原文版本：${BASE.slice(0, 7)}\n`)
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
      if (running?.app === 'polish-diff' && running.root === ROOT && running.base === BASE && (running.lan || !LAN)) return announce(port, '已在运行')
    } else if (await tryListen(port)) return announce(port, '已启动')
  }
  throw new Error(`端口 ${FIRST_PORT}–${FIRST_PORT + MAX_PORT_TRIES - 1} 都被占用，请用 --port 指定一个空闲端口`)
}

start().catch((err) => fail(err.message))
