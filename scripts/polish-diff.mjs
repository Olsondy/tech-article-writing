#!/usr/bin/env node
/**
 * 润色对比页（本地小服务，只读）。在博客项目目录里运行，任选两版并排，标出增删和挪动。
 *
 * 改稿放在 .tech-writing/drafts/<名字>/<文章原路径>，一个名字一版，源文件保持不动。
 * main 是主对话写的最终版，其他名字是各个 agent 出的方案（如 agy、codex）。
 *
 * 启动：
 *   node <skill>/scripts/polish-diff.mjs [--open] [--article <路径>] [--draft <名字>] [--base <git 版本>] [--port 4330] [--host] [--root <项目根>]
 *     --open     启动后在浏览器打开
 *     --article  打开时直接选中这篇（源文件路径）
 *     --draft    打开时右边显示哪一版；不传时取 main，没有 main 就取最近更新的一版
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
const FINAL = 'main'
const draftLabel = (name) => (name === FINAL ? '最终版' : name)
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

/** 有改稿的文章 → 各版名字，最终版在前，其余最近更新的在前 */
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
  for (const [f, names] of map) names.sort((a, b) => (b === FINAL) - (a === FINAL) || mtime(draftPath(b, f)) - mtime(draftPath(a, f)))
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
const labelOf = (v) => ({ [BEFORE]: `改动前（${BASE.slice(0, 7)}）`, [SOURCE]: '原文（源文件）' })[v] ?? draftLabel(v.slice(6))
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

/** 行首标记（标题、列表、引用）：决定这一行的样式，标记本身淡化显示 */
function lineOf(text) {
  const [, indent, mark] = text.match(/^(\s*)(#{1,6} |[-*+] |\d+[.)] |> ?)?/)
  const type = !mark ? '' : mark[0] === '#' ? `h h${mark.trim().length}` : mark[0] === '>' ? 'quote' : 'item'
  return { type, indent: Math.min(4, Math.floor(indent.length / 2)), lead: mark ? indent.length + mark.length : 0 }
}

/** 逐字标出行内样式：m 语法标记，c 行内代码，b 粗体，l 链接文字 */
function inlineStyles(text, lead) {
  const styles = new Array(text.length).fill('')
  const fill = (from, to, s) => {
    for (let i = from; i < to; i++) if (!styles[i]) styles[i] = s
  }
  fill(0, lead, 'm lead')
  for (const { 0: s, index: i } of text.matchAll(/`[^`]+`/g)) {
    fill(i, i + 1, 'm')
    fill(i + 1, i + s.length - 1, 'c')
    fill(i + s.length - 1, i + s.length, 'm')
  }
  for (const { 0: s, 1: label, index: i } of text.matchAll(/!?\[([^\]]*)\]\([^)]*\)/g)) {
    const at = i + s.indexOf('[') + 1
    fill(i, at, 'm')
    fill(at, at + label.length, 'l')
    fill(at + label.length, i + s.length, 'm')
  }
  for (const { 0: s, index: i } of text.matchAll(/\*\*[^*]+\*\*/g)) {
    fill(i, i + 2, 'm')
    fill(i + 2, i + s.length - 2, 'b')
    fill(i + s.length - 2, i + s.length, 'm')
  }
  return styles
}

/** 一栏里的一段。保留 Markdown 原文，只加样式，这样语法上的改动也看得见 */
function renderSide(parts, key, tag, kind) {
  const chunks = parts.filter((p) => p[key])
  if (kind === 'code' || kind === 'meta')
    return `<pre>${chunks.map((p) => (p.type === 'same' ? esc(p[key]) : `<${tag}>${esc(p[key])}</${tag}>`)).join('')}</pre>`

  const text = chunks.map((p) => p[key]).join('')
  const changed = chunks.flatMap((p) => new Array(p[key].length).fill(p.type !== 'same'))
  const isTable = text.split('\n').every((line) => /^\|.*\|\s*$/.test(line))
  let at = 0
  const lines = text.split('\n').map((line) => {
    const { type, indent, lead } = isTable ? { type: '', indent: 0, lead: 0 } : lineOf(line)
    const styles = inlineStyles(line, lead)
    const isBar = (i) => isTable && line[i] === '|' && line[i - 1] !== '\\'
    let html = ''
    for (let i = 0; i < line.length; ) {
      let end = i + 1
      if (isBar(i)) {
        // 竖线用来分列，留在文本里但不显示
        html += `${i ? '</span>' : ''}<span class="bar">|</span>${end < line.trimEnd().length ? '<span class="td">' : ''}`
        i = end
        continue
      }
      while (end < line.length && !isBar(end) && styles[end] === styles[i] && changed[at + end] === changed[at + i]) end++
      const piece = styles[i] ? `<span class="${styles[i]}">${esc(line.slice(i, end))}</span>` : esc(line.slice(i, end))
      html += changed[at + i] ? `<${tag}>${piece}</${tag}>` : piece
      i = end
    }
    const isRule = isTable && /^[|\s:-]+$/.test(line) && !changed.slice(at, at + line.length).includes(true)
    at += line.length + 1
    return `<div class="line ${isRule ? 'rule' : type}"${indent ? ` style="--indent:${indent}"` : ''}>${html || '<br>'}</div>`
  })
  return isTable ? `<div class="table">${lines.join('')}</div>` : lines.join('')
}

function renderRow({ type, kind, parts }) {
  const left = type === 'add' || type === 'move-to' ? '' : renderSide(parts, 'del', 'del', kind)
  const right = type === 'remove' || type === 'move-from' ? '' : renderSide(parts, 'ins', 'ins', kind)
  const [noteLeft, noteRight] = { 'move-from': ['挪走了，内容在右栏别处', ''], 'move-to': ['', '从原文别处挪来'] }[type] ?? ['', '']
  const cell = (note, html) => (html ? `<div class="cell">${note ? `<p class="note">${note}</p>` : ''}${html}</div>` : '<div class="cell none"></div>')
  return `<div class="row ${type} ${kind}">${cell(noteLeft, left)}${cell(noteRight, right)}</div>`
}

/** 连续没改动的段落之间插一行说明，只在「只看改动」时显示 */
function renderRows(rows) {
  let same = 0
  const gap = () => {
    const html = same ? `<p class="gap">${same} 段没有改动</p>` : ''
    same = 0
    return html
  }
  return (
    rows
      .map((row) => {
        if (row.type !== 'same') return gap() + renderRow(row)
        same++
        return renderRow(row)
      })
      .join('') + gap()
  )
}

function renderCheck(before, after) {
  const bad = checkProtected(before, after).filter((c) => c.lost.length || c.added.length)
  if (!bad.length) return '<span class="check ok">文章信息、代码、链接、数字都没变</span>'
  const list = (label, xs) =>
    xs.length
      ? `<dd><b>${label}</b>${xs.slice(0, 8).map((x) => `<code>${esc(x.length > 60 ? `${x.slice(0, 60)}…` : x)}</code>`).join(' ')}${xs.length > 8 ? ` 等 ${xs.length} 处` : ''}</dd>`
      : ''
  return `<details class="check"><summary>需核对：${bad.map((c) => c.label).join('、')}</summary><dl>${bad.map((c) => `<dt>${c.label}</dt>${list('少了', c.lost)}${list('多了', c.added)}`).join('')}</dl></details>`
}

const CSS = `
:root{color-scheme:light dark;--desk:#eceef0;--paper:#fff;--ink:#1f2429;--soft:#656e78;--faint:#7b848e;--line:#dfe3e7;--hover:#e1e4e8;--accent:#2f5bd0;
--del:#ffdcd6;--del-ink:#8c1d12;--del-bar:#d9503f;--ins:#c9f0d3;--ins-ink:#0c4a22;--ins-bar:#2c9a4f;--move:#e6edff;--move-bar:#5b82e6;--warn:#fff1d2;--warn-ink:#6d4700;--code:#f1f3f5}
@media(prefers-color-scheme:dark){:root{--desk:#121417;--paper:#1b1e22;--ink:#dde1e6;--soft:#9aa3ad;--faint:#8a939d;--line:#2d3238;--hover:#262a30;--accent:#8fb0ff;
--del:#54241f;--del-ink:#ffc9c1;--del-bar:#e06a5a;--ins:#1b4a2b;--ins-ink:#bff0cd;--ins-bar:#45b86a;--move:#222d47;--move-bar:#6f93f0;--warn:#443512;--warn-ink:#ffdf9a;--code:#262a30}}
*{box-sizing:border-box}
body{margin:0;font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:var(--desk);display:grid;grid-template-columns:264px minmax(0,1fr)}
button,select,summary{font:inherit;color:inherit;cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
nav{position:sticky;top:0;height:100vh;overflow:auto;padding:22px 12px}
nav h1{font-size:13px;font-weight:600;color:var(--soft);margin:0 12px 10px}
nav a{display:block;padding:9px 12px;border-radius:8px;color:inherit;text-decoration:none;line-height:1.5}
nav a+a{margin-top:2px}nav a:hover{background:var(--hover)}nav a[aria-current]{background:var(--paper);font-weight:600;box-shadow:0 1px 2px #0000001a}
nav small{display:block;margin-top:2px;font-size:12px;font-weight:400;color:var(--soft)}
main{padding:0 24px 80px 8px;max-width:1560px;width:100%}
.jump{display:none}
.top{position:sticky;top:0;z-index:2;background:var(--desk);padding:18px 0 0}
h2{font-size:22px;line-height:1.35;letter-spacing:-.01em;margin:0 0 12px;text-wrap:balance}
.tools{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;margin-bottom:12px}
.steps{display:flex;align-items:center;gap:6px}.steps output{min-width:62px;text-align:center;font-variant-numeric:tabular-nums}
.steps button{width:30px;height:30px;border:1px solid var(--line);border-radius:8px;background:var(--paper)}.steps button:hover{background:var(--hover)}.steps button:disabled{opacity:.4;cursor:default}
.key{display:flex;gap:14px;color:var(--soft)}.key span::before{content:"";display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;background:var(--c)}
.tools label{display:flex;align-items:center;gap:6px;cursor:pointer}.tools input{accent-color:var(--accent);margin:0}
.check{position:relative}.check.ok{color:var(--soft)}.check.ok::before{content:"✓ ";color:var(--ins-bar);font-weight:700}
.check summary{list-style:none;padding:3px 12px;border-radius:99px;background:var(--warn);color:var(--warn-ink)}.check summary::-webkit-details-marker{display:none}
.check dl{position:absolute;left:0;top:calc(100% + 8px);width:min(520px,86vw);max-height:60vh;overflow:auto;margin:0;padding:14px 18px;background:var(--paper);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 30px #0003;overflow-wrap:anywhere}
.check dt{font-weight:600}.check dt:not(:first-child){margin-top:12px}.check dd{margin:4px 0 0;color:var(--soft)}.check dd b{font-weight:400;margin-right:8px}.check code{color:var(--ink);background:var(--code);padding:1px 6px;border-radius:4px}
.pick,.row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.pick{background:var(--paper);border:1px solid var(--line);border-radius:12px 12px 0 0}
.pick label{padding:7px 24px}.pick label+label{border-left:1px solid var(--line)}
.pick select{max-width:100%;padding:3px 6px;margin-left:-6px;border:0;border-radius:6px;background:var(--paper);font-weight:600}.pick select:hover{background:var(--hover)}
.sheet{background:linear-gradient(var(--line),var(--line)) center/1px 100% no-repeat var(--paper);border:1px solid var(--line);border-top:0;border-radius:0 0 12px 12px;padding:14px 0 30px;font-size:16px;line-height:1.85}
.cell{position:relative;padding:7px 28px;overflow-wrap:anywhere;min-width:0}
.change>.cell::before,.remove>.cell:first-child::before,.add>.cell:last-child::before,.move-from>.cell:first-child::before,.move-to>.cell:last-child::before{content:"";position:absolute;left:10px;top:10px;bottom:10px;width:3px;border-radius:3px;background:var(--bar)}
.cell:first-child{--bar:var(--del-bar)}.cell:last-child{--bar:var(--ins-bar)}.move-from>.cell,.move-to>.cell{--bar:var(--move-bar)}.none::before{display:none}
.move-from>.cell:first-child,.move-to>.cell:last-child{background:var(--move)}
.row.now>.cell:not(.none)::before{width:6px;left:8px}
.note{margin:0;font-size:13px;color:var(--accent)}
.line.item,.line.quote{margin-left:calc(var(--indent,0)*1.4em);padding-left:1.2em;text-indent:-1.2em}.item .lead{display:inline-block;min-width:1.2em;text-indent:0}.line.quote{color:var(--soft)}
.line.h{font-weight:700;line-height:1.5}.h1,.h2{font-size:21px}.h3{font-size:18px}.heading>.cell{padding-top:24px}.heading>.cell::before{top:26px!important}
.m{color:var(--faint);font-weight:400}.h .m{font-size:.75em}.b{font-weight:700}.l{color:var(--accent)}.c{font:.88em/1.6 ui-monospace,Menlo,Consolas,monospace}
pre{margin:4px 0;font:13px/1.75 ui-monospace,Menlo,Consolas,"PingFang SC",monospace;background:var(--code);border-radius:8px;padding:12px 16px;overflow-x:auto;white-space:pre-wrap}
.table{display:table;width:100%;margin:4px 0;font-size:14px;line-height:1.6}.table .line{display:table-row}.table .td{display:table-cell;padding:7px 14px 7px 0;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:break-word}.td .c{overflow-wrap:anywhere}.table .line:first-child .td{font-weight:600}.bar{position:absolute;opacity:0;font-size:0}.table .rule{display:none}
.meta pre{color:var(--soft)}
del,ins{border-radius:3px;padding:1px 0;-webkit-box-decoration-break:clone;box-decoration-break:clone}
del{background:var(--del);color:var(--del-ink);text-decoration:line-through;text-decoration-color:color-mix(in srgb,currentColor 45%,transparent)}ins{background:var(--ins);color:var(--ins-ink);text-decoration:none}
del span,ins span{color:inherit}
.gap{display:none;margin:8px 28px;padding:6px 0;background:var(--paper);text-align:center;font-size:13px;color:var(--soft)}.only .same{display:none}.only .gap{display:block}
.empty{grid-column:1/-1;margin-top:28vh;text-align:center;color:var(--soft);font-size:16px}
@media(max-width:900px){body{display:block}nav{display:none}main{padding:0 0 40px}.jump{display:block;width:100%;margin-bottom:12px;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--paper);font-weight:600}h2{display:none}
.top{position:static;padding:12px 12px 0}.pick{border-radius:12px 12px 0 0}.pick label{padding:7px 14px}.sheet{margin:0 12px;padding:8px 0 20px}.row{grid-template-columns:1fr}.cell{padding:6px 18px 6px 22px}.sheet{background:var(--paper)}.none,.same>.cell:last-child{display:none}}
@media(prefers-reduced-motion:no-preference){nav a,button{transition:background-color .12s}}`

const CLIENT = `
const $=(s)=>document.querySelector(s),all=(s)=>[...document.querySelectorAll(s)];
const go=(set)=>{const u=new URL(location);for(const k in set)u.searchParams.set(k,set[k]);location=u};
const box=$('#only'),KEY='polish-only';
if(box){
  box.checked=localStorage.getItem(KEY)==='1';
  const apply=()=>{document.body.classList.toggle('only',box.checked);localStorage.setItem(KEY,box.checked?'1':'0')};
  box.onchange=apply;apply();
  $('.jump').onchange=(e)=>{location='/?a='+encodeURIComponent(e.target.value)};
  all('select[data-key]').forEach((s)=>s.onchange=()=>{const set={a:PAGE.file};all('select[data-key]').forEach((x)=>set[x.dataset.key]=x.value);go(set)});
  const list=all('.row:not(.same):not(.move-from)'),out=$('.steps output');let at=-1;
  const step=(d)=>{if(!list.length)return;list[at]?.classList.remove('now');at=at<0&&d<0?list.length-1:(at+d+list.length)%list.length;const row=list[at];row.classList.add('now');
    const fixed=getComputedStyle($('.top')).position==='sticky'?$('.top').offsetHeight:0;
    scrollTo({top:row.getBoundingClientRect().top+scrollY-fixed-(innerHeight-fixed)*.22});out.value=(at+1)+' / '+list.length};
  $('#prev').onclick=()=>step(-1);$('#next').onclick=()=>step(1);
  addEventListener('keydown',(e)=>{if(e.metaKey||e.ctrlKey||e.altKey||/^(SELECT|INPUT)$/.test(e.target.tagName))return;if(e.key==='j')step(1);if(e.key==='k')step(-1)});
  addEventListener('click',(e)=>{const d=$('details.check');if(d&&!d.contains(e.target))d.open=false});
}
setInterval(async()=>{if(document.hidden)return;try{const r=await fetch('/api/state'+location.search);const s=await r.json();if(s.stamp!==PAGE.stamp)location.reload()}catch{}},2000);`

function renderPage({ articles, article, versions, left, right }) {
  const items = articles.map(({ file, drafts, edited }) => ({
    file,
    title: titleOf(readFileSync(abs(file), 'utf8'), file),
    tags: [...drafts.map(draftLabel), ...(edited ? ['源文件已改'] : [])].join('，'),
  }))
  let body = `<p class="empty">还没有改稿<br><small>改稿放进 ${esc(toPosix(DRAFTS))}/ 后会自动出现</small></p>`
  let title = '润色对比'
  if (article) {
    const before = readVersion(article.file, left)
    const after = readVersion(article.file, right)
    const rows = diffArticle(before, after)
    title = titleOf(after, article.file)
    const n = rows.filter((r) => r.type !== 'same' && r.type !== 'move-from').length
    const off = n ? '' : ' disabled'
    const menu = (key, label, value) =>
      `<label><select data-key="${key}" aria-label="${label}">${versions.map((v) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(labelOf(v))}</option>`).join('')}</select></label>`
    const nav = items
      .map((x) => `<a href="/?a=${encodeURIComponent(x.file)}" title="${esc(x.file)}"${x.file === article.file ? ' aria-current="page"' : ''}>${esc(x.title)}<small>${esc(x.tags)}</small></a>`)
      .join('')
    const jump = items.map((x) => `<option value="${esc(x.file)}"${x.file === article.file ? ' selected' : ''}>${esc(x.title)}</option>`).join('')
    body = `<nav aria-label="文章"><h1>${items.length} 篇文章</h1>${nav}</nav><main><div class="top"><select class="jump" aria-label="文章">${jump}</select><h2>${esc(title)}</h2>
<div class="tools"><div class="steps"><button id="prev" type="button" aria-label="上一处改动" title="上一处（K）"${off}>↑</button><output>${n ? `${n} 处` : '没有改动'}</output><button id="next" type="button" aria-label="下一处改动" title="下一处（J）"${off}>↓</button></div>
<label><input type="checkbox" id="only"> 只看改动</label><div class="key"><span style="--c:var(--del-bar)">删掉</span><span style="--c:var(--ins-bar)">新写</span><span style="--c:var(--move-bar)">挪动</span></div>${renderCheck(before, after)}</div>
<div class="pick">${menu('l', '左边的版本', left)}${menu('r', '右边的版本', right)}</div></div><div class="sheet">${renderRows(rows)}</div></main>`
  }
  const page = JSON.stringify({ file: article?.file ?? '', stamp: stampOf({ articles, article }) }).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · 润色对比</title><style>${CSS}</style></head><body>${body}<script>const PAGE=${page};${CLIENT}</script></body></html>`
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
    if (url.pathname === '/api/state') return send(200, 'application/json', JSON.stringify({ app: 'polish-diff', version: 4, root: ROOT, base: BASE, lan: LAN, stamp: stampOf(view) }))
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
      if (running?.app === 'polish-diff' && running.version === 4 && running.root === ROOT && running.base === BASE && (running.lan || !LAN)) return announce(port, '已在运行')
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
