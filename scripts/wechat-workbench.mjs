#!/usr/bin/env node
/**
 * 公众号工作台（本地小服务）。在博客项目目录里运行，项目根目录 = 当前目录向上最近的 git 根目录。
 *
 * 启动：
 *   node <skill>/scripts/wechat-workbench.mjs [--open] [--article <路径>] [--mock] [--port 4319] [--dir <目录>] [--root <项目根>]
 *     --open     启动后在浏览器打开
 *     --article  打开时直接选中这篇（_wechat.md 或它所在的文章目录）
 *     --mock     不连微信，模拟「发送到草稿箱」的返回，用于没配置 AppID 时演示
 *     --dir      扫描 _wechat.md 的目录，可重复；不传时用项目档案的 wechat.scanDirs，再没有就扫描整个项目
 *   端口上已经有同一项目的工作台在运行时，不重复启动，只打开页面（带 --open 时）。
 *
 * 检查发送条件（凭据、白名单）：Agent 发送前先跑，按输出引导作者补配置
 *   node <skill>/scripts/wechat-workbench.mjs check
 *
 * 发送到草稿箱（命令行，和工作台里的按钮走同一套流程）：
 *   node <skill>/scripts/wechat-workbench.mjs send <path/to/_wechat.md|文章目录> [--theme <主题>]
 *
 * 生成评审骨架（Agent 改写完公众号版后执行，再填写评审内容）：
 *   node <skill>/scripts/wechat-workbench.mjs review-init <path/to/_wechat.md> [--force]
 *
 * 只监听 127.0.0.1；AppID / AppSecret 默认读 ~/.config/tech-article-writing/.env，项目根目录 .env 有值时优先：
 *   WECHAT_APP_ID=...
 *   WECHAT_APP_SECRET=...
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import YAML from 'yaml'

import { findRoot, loadProject, PROFILE_REL, readEnv as readProjectEnv, saveUserEnv, saveWechatProfile, USER_ENV_FILE } from './lib/project.mjs'
import { buildArticle, LIMITS, loadArticle, renderArticle, REVIEW_FILE, reviewSkeleton, splitFrontmatter, THEMES } from './lib/render.mjs'
import { createWechatClient, getPublicIp, ipFromErrmsg } from './lib/wechat-api.mjs'
import { pageHtml } from './lib/workbench-page.mjs'

const args = process.argv.slice(2)
const ROOT = findRoot(argValue(args, '--root', process.cwd()))
const SCRIPT = fileURLToPath(import.meta.url)
// 页面里提示命令时用：脚本在项目内就给相对路径，否则给绝对路径
const SCRIPT_CMD = `node ${SCRIPT.startsWith(ROOT + path.sep) ? path.relative(ROOT, SCRIPT) : SCRIPT}`
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'public'])
const WECHAT_FILE = '_wechat.md'
const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml',
}

/* ============================ 工具 ============================ */

function argValue(list, name, fallback) {
  const i = list.indexOf(name)
  return i >= 0 && list[i + 1] ? list[i + 1] : fallback
}

const readEnv = () => readProjectEnv(ROOT)

function openUrl(url) {
  const [cmd, cmdArgs] =
    process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]]
  execFile(cmd, cmdArgs, () => {})
}

/** --article 指向的文章 → 工作台里的文章 ID（相对项目根的 _wechat.md 路径） */
function articleId(target) {
  if (!target) return null
  const abs = path.resolve(process.cwd(), target)
  const dir = /\.mdx?$/.test(abs) ? path.dirname(abs) : abs
  return path.relative(ROOT, path.join(dir, WECHAT_FILE))
}

function findWechatFiles(dirs) {
  const out = []
  const walk = (dir) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name === WECHAT_FILE) out.push(full)
    }
  }
  dirs.forEach((d) => walk(path.resolve(ROOT, d)))
  return out.sort()
}

/** 改写 _wechat.md 的 front-matter（保留原有字段顺序与注释），正文不动。 */
function updateFrontmatter(file, patch) {
  const raw = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const { fm, body } = splitFrontmatter(raw)
  const doc = YAML.parseDocument(fm || '')
  for (const [k, v] of Object.entries(patch)) doc.set(k, v)
  writeFileSync(file, `---\n${String(doc).trimEnd()}\n---\n${body}`)
}

const fileHash = (abs) => createHash('sha1').update(readFileSync(abs)).digest('hex').slice(0, 12)
const assetUrl = (abs) => `/asset?p=${encodeURIComponent(path.relative(ROOT, abs))}`

/* ============================ 业务 ============================ */

function resolveArticle(id) {
  const abs = path.resolve(ROOT, id ?? '')
  if (!abs.startsWith(ROOT + path.sep) || path.basename(abs) !== WECHAT_FILE || !existsSync(abs)) return null
  return loadArticle(abs, ROOT)
}

async function articleSummary(file, mockDrafts) {
  const article = loadArticle(file, ROOT)
  const built = await buildArticle(article)
  const pass = built.checks.filter((c) => c.status === 'pass').length
  return {
    id: article.id,
    title: article.meta.title ?? '(未命名)',
    theme: article.meta.theme,
    readiness: { pass, total: built.checks.length, blocking: built.checks.filter((c) => c.status === 'fail').length },
    draftMediaId: mockDrafts.get(article.id) ?? article.meta.draftMediaId ?? null,
    lastSentAt: article.meta.lastSentAt ?? null,
  }
}

async function articleDetail(article) {
  const mapImage = (url) => (/^https?:/.test(url) ? url : assetUrl(path.resolve(article.dir, url)))
  const built = await buildArticle(article, { mapImage })
  const coverAbs = article.meta.cover && !/^https?:/.test(article.meta.cover) ? path.resolve(article.dir, article.meta.cover) : null
  return {
    id: article.id,
    meta: article.meta,
    authorOverride: article.authorOverride,
    profile: { ...loadProject(ROOT).wechat, file: PROFILE_REL },
    coverUrl: article.meta.cover ? (coverAbs ? (existsSync(coverAbs) ? assetUrl(coverAbs) : null) : article.meta.cover) : null,
    ...built,
    reviewFile: path.relative(ROOT, path.join(article.dir, REVIEW_FILE)),
  }
}

async function sendDraft(article, themeId, { env, mock, mockDrafts }) {
  const steps = []
  const log = (text, status = 'ok') => steps.push({ text, status })
  try {
    const built = await buildArticle(article)
    const blocking = built.checks.filter((c) => c.status === 'fail')
    if (blocking.length) {
      blocking.forEach((c) => log(`${c.label}：${c.detail}`, 'fail'))
      return { ok: false, steps, error: '就绪度检查未通过，先处理标红的项' }
    }
    if (!mock && (!env.WECHAT_APP_ID || !env.WECHAT_APP_SECRET))
      return { ok: false, steps, error: `未配置 WECHAT_APP_ID / WECHAT_APP_SECRET（写入 ${USER_ENV_FILE}）` }

    const client = createWechatClient({ appId: env.WECHAT_APP_ID, appSecret: env.WECHAT_APP_SECRET, mock, log: (t) => log(t, 'info') })
    await client.getToken()
    log(mock ? '获取 access_token（模拟）' : '获取 access_token')

    const uploaded = new Map()
    for (const img of built.images) {
      if (!img.abs) {
        log(`外链图片保持原样，公众号可能不显示：${img.url}`, 'warn')
        continue
      }
      if (uploaded.has(img.url)) continue
      uploaded.set(img.url, await client.uploadContentImage(img.abs))
      log(`上传正文图片 ${path.basename(img.abs)}`)
    }

    const coverAbs = path.resolve(article.dir, article.meta.cover)
    const coverHash = fileHash(coverAbs)
    let thumbMediaId = article.meta.thumbMediaId
    if (!mock && thumbMediaId && article.meta.coverHash === coverHash) {
      log('封面未变化，复用已上传的封面素材')
    } else {
      thumbMediaId = await client.uploadCover(coverAbs)
      log(`上传封面 ${path.basename(coverAbs)}`)
    }

    const { html } = await renderArticle(article, themeId, { mapImage: (url) => uploaded.get(url) ?? url })
    const existing = mock ? mockDrafts.get(article.id) : article.meta.draftMediaId
    const { mediaId, updated } = await client.saveDraft(
      {
        title: article.meta.title,
        author: article.meta.author,
        digest: article.meta.digest,
        content: html,
        content_source_url: article.meta.sourceUrl ?? '',
        thumb_media_id: thumbMediaId,
        need_open_comment: 1,
        only_fans_can_comment: 0,
      },
      existing
    )
    log(updated ? '更新草稿箱中的已有草稿' : '新建草稿')
    const figures = built.sections.reduce((n, s) => n + s.figures.length, 0)
    if (figures) log(`草稿里还有 ${figures} 个配图位（黄色虚线框），发布前在公众号编辑器里补图并删掉占位框`, 'warn')

    const lastSentAt = new Date().toISOString()
    if (mock) {
      mockDrafts.set(article.id, mediaId)
      log('模拟模式：不写回 _wechat.md', 'info')
    } else {
      updateFrontmatter(article.file, { draftMediaId: mediaId, thumbMediaId, coverHash, lastSentAt })
      log('草稿 ID 已写回 _wechat.md，下次发送会更新同一篇草稿')
    }
    return { ok: true, steps, mediaId, updated, mock }
  } catch (err) {
    log(err.message, 'fail')
    const result = { ok: false, steps, error: err.message, errcode: err.errcode }
    if (err.errcode === 40164) result.ip = ipFromErrmsg(err.errmsg) ?? (await getPublicIp()).ip
    return result
  }
}

/** 发送条件检查：凭据从哪来、能否拿到 token；白名单不对时给出微信看到的 IP */
async function checkCredentials(env = readEnv()) {
  const tilde = (p) => p.replace(os.homedir(), '~')
  const base = { userEnvFile: tilde(USER_ENV_FILE), source: env.source ? tilde(env.source) : null }
  if (!env.WECHAT_APP_ID || !env.WECHAT_APP_SECRET) return { ...base, status: 'missing' }
  try {
    await createWechatClient({ appId: env.WECHAT_APP_ID, appSecret: env.WECHAT_APP_SECRET }).getToken()
    return { ...base, status: 'ok' }
  } catch (err) {
    const ip = err.errcode === 40164 ? ipFromErrmsg(err.errmsg) ?? (await getPublicIp()).ip : null
    return { ...base, status: err.errcode === 40164 ? 'ip' : 'invalid', errcode: err.errcode ?? null, error: err.message, ip }
  }
}

/* ============================ 服务 ============================ */

function startServer({ port, mock, dirs, open, article }) {
  const mockDrafts = new Map()

  const json = (res, code, data) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(data))
  }
  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let data = ''
      req.on('data', (c) => (data += c))
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {})
        } catch (err) {
          reject(err)
        }
      })
    })

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`)
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(pageHtml({ themes: Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [k, v.name])), scriptCmd: SCRIPT_CMD }))
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const env = readEnv()
        const articles = await Promise.all(findWechatFiles(dirs).map((f) => articleSummary(f, mockDrafts)))
        return json(res, 200, {
          articles,
          wechat: {
            configured: Boolean(env.WECHAT_APP_ID && env.WECHAT_APP_SECRET),
            mock,
            proxyEnv: Boolean(process.env.NODE_USE_ENV_PROXY),
            envSource: env.source ? env.source.replace(os.homedir(), '~') : null,
            userEnvFile: USER_ENV_FILE.replace(os.homedir(), '~'),
          },
          dirs,
          root: ROOT,
          profileExists: loadProject(ROOT).exists,
        })
      }
      if (req.method === 'GET' && url.pathname === '/api/article') {
        const article = resolveArticle(url.searchParams.get('id'))
        if (!article) return json(res, 404, { error: '文章不存在' })
        const detail = await articleDetail(article)
        if (mock && mockDrafts.has(article.id)) detail.meta = { ...detail.meta, draftMediaId: mockDrafts.get(article.id) }
        return json(res, 200, detail)
      }
      if (req.method === 'GET' && url.pathname === '/api/ip') return json(res, 200, await getPublicIp())
      if (req.method === 'GET' && url.pathname === '/asset') {
        const abs = path.resolve(ROOT, url.searchParams.get('p') ?? '')
        const type = MIME[path.extname(abs).toLowerCase()]
        if (!abs.startsWith(ROOT + path.sep) || !type || !existsSync(abs)) return json(res, 404, { error: 'not found' })
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' })
        return res.end(readFileSync(abs))
      }
      if (req.method === 'POST' && url.pathname === '/api/meta') {
        // 单篇设置：主题、作者，写回 _wechat.md
        const { id, theme, author } = await readBody(req)
        const article = resolveArticle(id)
        const patch = {}
        if (theme !== undefined) patch.theme = theme
        if (author !== undefined) patch.author = String(author).trim()
        if (!article || !Object.keys(patch).length || (patch.theme && !THEMES[patch.theme]))
          return json(res, 400, { error: '参数错误' })
        if ([...(patch.author ?? '')].length > LIMITS.authorMax) return json(res, 400, { error: `作者最多 ${LIMITS.authorMax} 个字` })
        updateFrontmatter(article.file, patch)
        return json(res, 200, { ok: true })
      }
      if (req.method === 'POST' && url.pathname === '/api/profile') {
        // 账号级设置：公众号名称、默认作者，写到项目档案 .tech-writing/profile.md 的 wechat 字段
        const { account, author } = await readBody(req)
        const patch = {}
        if (account !== undefined) patch.account = String(account).trim()
        if (author !== undefined) patch.author = String(author).trim()
        if ([...(patch.author ?? '')].length > LIMITS.authorMax) return json(res, 400, { error: `作者最多 ${LIMITS.authorMax} 个字` })
        return json(res, 200, { ok: true, profile: saveWechatProfile(ROOT, patch) })
      }
      if (req.method === 'GET' && url.pathname === '/api/check') {
        return json(res, 200, mock ? { status: 'ok', mock: true } : await checkCredentials())
      }
      if (req.method === 'POST' && url.pathname === '/api/credentials') {
        const { appId, appSecret } = await readBody(req)
        const id = String(appId ?? '').trim()
        const secret = String(appSecret ?? '').trim()
        try {
          saveUserEnv({ appId: id, appSecret: secret })
        } catch (err) {
          return json(res, 400, { error: err.message })
        }
        const result = await checkCredentials()
        // 项目 .env 优先，存进用户级文件不会生效时要说清楚
        const shadowed = Boolean(result.source) && result.source !== USER_ENV_FILE.replace(os.homedir(), '~')
        return json(res, 200, { ...result, shadowed })
      }
      if (req.method === 'POST' && url.pathname === '/api/draft') {
        const { id, theme } = await readBody(req)
        const article = resolveArticle(id)
        if (!article) return json(res, 404, { error: '文章不存在' })
        return json(res, 200, await sendDraft(article, THEMES[theme] ? theme : article.meta.theme, { env: readEnv(), mock, mockDrafts }))
      }
      json(res, 404, { error: 'not found' })
    } catch (err) {
      json(res, 500, { error: err.message })
    }
  })

  const addr = `http://127.0.0.1:${port}`
  const pageUrl = article ? `${addr}/?a=${encodeURIComponent(article)}` : addr

  server.on('error', async (err) => {
    if (err.code !== 'EADDRINUSE') throw err
    // 端口被占：如果是同一项目的工作台，直接复用
    const running = await fetch(`${addr}/api/state`, { signal: AbortSignal.timeout(3000) })
      .then((r) => r.json())
      .catch(() => null)
    if (running?.root === ROOT) {
      process.stdout.write(`工作台已在运行：${pageUrl}${running.wechat?.mock ? '（模拟模式）' : ''}\n`)
      if (open) openUrl(pageUrl)
      return
    }
    process.stderr.write(
      running?.root
        ? `端口 ${port} 上运行的是另一个项目的工作台（${running.root}），请加 --port 换一个端口\n`
        : `端口 ${port} 已被其他程序占用，请加 --port 换一个端口\n`
    )
    process.exit(1)
  })

  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(
      `公众号工作台已启动：${pageUrl}${mock ? '（模拟模式）' : ''}\n项目根目录：${ROOT}\n扫描目录：${dirs.join('、')}\n按 Ctrl+C 退出\n`
    )
    if (open) openUrl(pageUrl)
  })
}

/* ============================ 入口 ============================ */

const printCheck = (r) => {
  const lines = {
    ok: `凭据：已配置（${r.source}），access_token 获取成功，可以发送`,
    missing: `凭据：未配置。写入 ${r.userEnvFile}，或在工作台「微信接口」里填写`,
    ip: `凭据：已配置（${r.source}），但调用 IP 不在白名单。把 ${r.ip ?? '（未查到）'} 加入公众号 IP 白名单`,
    invalid: `凭据：已配置（${r.source}），但无效：${r.error}`,
  }
  process.stdout.write(lines[r.status] + '\n')
}

if (args[0] === 'check') {
  const r = await checkCredentials()
  printCheck(r)
  process.exit(r.status === 'ok' ? 0 : 1)
} else if (args[0] === 'send') {
  const target = args.find((a, i) => i > 0 && !a.startsWith('--') && args[i - 1] !== '--theme')
  const article = target && resolveArticle(articleId(target))
  if (!article) {
    process.stderr.write('用法: wechat-workbench.mjs send <path/to/_wechat.md|文章目录> [--theme <主题>]\n')
    process.exit(1)
  }
  const theme = argValue(args, '--theme', article.meta.theme)
  const r = await sendDraft(article, THEMES[theme] ? theme : article.meta.theme, { env: readEnv(), mock: args.includes('--mock'), mockDrafts: new Map() })
  const mark = { ok: '✓', info: '·', warn: '!', fail: '✗' }
  r.steps.forEach((s) => process.stdout.write(`${mark[s.status] ?? '·'} ${s.text}\n`))
  if (r.ok) process.stdout.write(`${r.updated ? '已更新草稿' : '已新建草稿'}：${r.mediaId}\n`)
  else process.stderr.write(`发送失败：${r.error}${r.ip ? `\n把 ${r.ip} 加入公众号 IP 白名单后重试` : ''}\n`)
  process.exit(r.ok ? 0 : 1)
} else if (args[0] === 'review-init') {
  const file = args.find((a, i) => i > 0 && !a.startsWith('--'))
  if (!file) {
    process.stderr.write('用法: wechat-workbench.mjs review-init <path/to/_wechat.md> [--force]\n')
    process.exit(1)
  }
  const article = loadArticle(file)
  const out = path.join(article.dir, REVIEW_FILE)
  if (existsSync(out) && !args.includes('--force')) {
    process.stderr.write(`${path.relative(ROOT, out)} 已存在。重新评审请加 --force（会覆盖原评审）\n`)
    process.exit(1)
  }
  writeFileSync(out, JSON.stringify(reviewSkeleton(article), null, 2) + '\n')
  process.stdout.write(`已生成评审骨架：${path.relative(ROOT, out)}\n`)
} else {
  const cliDirs = args.flatMap((a, i) => (a === '--dir' && args[i + 1] ? [args[i + 1]] : []))
  const profileDirs = loadProject(ROOT).wechat.scanDirs
  const dirs = [...new Set([...profileDirs, ...cliDirs])]
  if (!dirs.length) dirs.push('.')
  startServer({
    port: Number(argValue(args, '--port', 4319)),
    mock: args.includes('--mock'),
    dirs,
    open: args.includes('--open'),
    article: articleId(argValue(args, '--article', null)),
  })
}
