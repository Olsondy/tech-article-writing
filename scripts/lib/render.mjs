/**
 * 公众号版文章的解析、检查与渲染（预览脚本和工作台共用）。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { createHighlighter, bundledLanguages } from 'shiki'
import { unified } from 'unified'
import YAML from 'yaml'

import { findRoot, loadProject } from './project.mjs'
import { DEFAULT_THEME, LIMITS, MONO, THEMES } from './themes.mjs'

export { THEMES, LIMITS }

export const REVIEW_FILE = '_wechat.review.json'
const FIGURE_RE = /^<!--\s*figure:\s*([\s\S]+?)\s*-->$/
const PLAIN_LANGS = ['text', 'txt', 'plain', 'plaintext']
// 小标题里手写的序号：「第一步：」「一、」「1.」等（主题会自动编号，手写会重复）
const HEADING_ORDINAL_RE = /^\s*(第[一二三四五六七八九十\d]+[步章节部分点个]\s*[：:、.．]?|[一二三四五六七八九十]+\s*[、.．]|\d+\s*[.、．)）])\s*/
// 中文后面跟着画线字符：ASCII 示意图在手机字体下对不齐
const ASCII_DIAGRAM_RE = /[\u4e00-\u9fff][^\n]*[─│┌┐└┘┤┬┴┼▶◀►]/
const LONG_PARAGRAPH = 150 // 手机上约 5 行
const CONTENT_TEXT_MAX = 20000 // 公众号正文字数上限

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const isRemote = (url) => /^https?:\/\//.test(url)
const isWechatLink = (url) => /^https?:\/\/mp\.weixin\.qq\.com\//.test(url)
const textLen = (s) => [...s.replace(/\s+/g, '')].length

export function toText(node) {
  if (node.value) return node.value
  return (node.children ?? []).map(toText).join('')
}

/* ============================ 读取 ============================ */

export function splitFrontmatter(raw) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?/)
  return m ? { fm: m[1], body: raw.slice(m[0].length) } : { fm: '', body: raw }
}

export function hashBody(body) {
  return createHash('sha1').update(body.trim()).digest('hex').slice(0, 12)
}

/** root 是文章所在项目的根目录，不传则从文章位置向上找 git 根目录。 */
export function loadArticle(file, root) {
  const abs = path.resolve(file)
  root ??= findRoot(path.dirname(abs))
  const raw = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n')
  const { fm, body } = splitFrontmatter(raw)
  const fmData = YAML.parse(fm || '{}') ?? {}
  const { wechat } = loadProject(root)
  const meta = { theme: DEFAULT_THEME, ...fmData, author: String(fmData.author ?? wechat.author), account: wechat.account }
  const tree = unified().use(remarkParse).use(remarkGfm).parse(body)
  return {
    id: path.relative(root, abs),
    file: abs,
    dir: path.dirname(abs),
    meta,
    authorOverride: 'author' in fmData, // 本篇单独指定了作者（含留空）
    body,
    hash: hashBody(body),
    tree,
  }
}

export function loadReview(article) {
  const file = path.join(article.dir, REVIEW_FILE)
  if (!existsSync(file)) return { missing: true }
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    return { data, stale: data.sourceHash !== article.hash }
  } catch (err) {
    return { invalid: true, error: err.message }
  }
}

/* ============================ 分析 ============================ */

/** 按 H2 切分章节，并统计每节的篇幅、代码、配图等信息。 */
export function analyzeSections(article) {
  const sections = [{ heading: '开头', nodes: [] }]
  for (const node of article.tree.children) {
    if (node.type === 'heading' && node.depth <= 2) sections.push({ heading: toText(node), nodes: [] })
    else sections.at(-1).nodes.push(node)
  }
  return sections
    .filter((s, i) => i > 0 || s.nodes.length)
    .map((s, idx) => {
      const stat = { proseChars: 0, codeLines: 0, images: 0, figures: [], longParas: 0, paragraphs: 0 }
      const walk = (n) => {
        if (n.type === 'paragraph') {
          const len = textLen(toText(n))
          stat.proseChars += len
          stat.paragraphs++
          if (len > LONG_PARAGRAPH) stat.longParas++
        }
        if (n.type === 'code') stat.codeLines += n.value.split('\n').length
        if (n.type === 'image') stat.images++
        if (n.type === 'html') {
          const m = n.value.trim().match(FIGURE_RE)
          if (m) stat.figures.push(m[1])
        }
        if (n.type !== 'paragraph') n.children?.forEach(walk)
        else n.children?.forEach((c) => c.type === 'image' && stat.images++)
      }
      s.nodes.forEach(walk)

      const issues = []
      const isOpening = idx === 0 && s.heading === '开头'
      if (isOpening) {
        const first = s.nodes.find((n) => n.type === 'paragraph')
        if (first && textLen(toText(first)) > 100) issues.push('第一段超过 100 字，开头不够抓人')
        if (stat.proseChars > 400) issues.push('开头超过 400 字，读者要滑很久才进正题')
      } else {
        if (stat.proseChars < 80 && stat.codeLines === 0 && !stat.images) issues.push('内容偏薄，像是只有标题')
        if (stat.codeLines > 0 && stat.proseChars < stat.codeLines * 12) issues.push('代码占比高、解释偏少')
        if (stat.proseChars > 600 && !stat.images && !stat.figures.length) issues.push('篇幅较长但没有配图')
      }
      if (stat.longParas) issues.push(`${stat.longParas} 段超过 ${LONG_PARAGRAPH} 字，手机上偏长`)
      return { heading: s.heading, ...stat, issues }
    })
}

function collectImages(article) {
  const list = []
  const walk = (n) => {
    if (n.type === 'image') {
      const abs = isRemote(n.url) ? null : path.resolve(article.dir, n.url)
      list.push({ url: n.url, alt: n.alt ?? '', abs, exists: isRemote(n.url) || existsSync(abs) })
    }
    n.children?.forEach(walk)
  }
  walk(article.tree)
  return list
}

/** 同目录博客版（index.md / index.mdx）是否仍是草稿；是的话返回文件名。 */
function isBlogDraft(dir) {
  for (const name of ['index.md', 'index.mdx']) {
    const file = path.join(dir, name)
    if (!existsSync(file)) continue
    const { fm } = splitFrontmatter(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'))
    try {
      if (YAML.parse(fm || '{}')?.draft === true) return `${name} 里 draft: true`
    } catch {
      return null
    }
  }
  return null
}

/** 就绪度检查：status 为 fail 的项会阻止发送到草稿箱。 */
export function checkReadiness(article, { sections, images, bodyWarnings, review, textLength }) {
  const { meta } = article
  const checks = []
  const add = (label, status, detail = '') => checks.push({ label, status, detail })
  const len = (s) => [...(s ?? '')].length

  if (!meta.title) add('标题', 'fail', '缺少 title')
  else if (len(meta.title) > LIMITS.titleMax) add('标题', 'fail', `${len(meta.title)} 字，上限 ${LIMITS.titleMax}`)
  else add('标题', 'pass', `${len(meta.title)} 字`)

  if (!meta.digest) add('摘要', 'fail', '缺少 digest，分享卡片会没有摘要')
  else if (len(meta.digest) > LIMITS.digestMax) add('摘要', 'fail', `${len(meta.digest)} 字，上限 ${LIMITS.digestMax}`)
  else add('摘要', 'pass', `${len(meta.digest)} 字`)

  const coverAbs = meta.cover && !isRemote(meta.cover) ? path.resolve(article.dir, meta.cover) : null
  if (!meta.cover) add('封面', 'fail', '缺少 cover（主图 2.35:1），发草稿箱必须有封面')
  else if (coverAbs && !existsSync(coverAbs)) add('封面', 'fail', `文件不存在：${meta.cover}`)
  else add('封面', 'pass', meta.cover)

  if (len(meta.author) > LIMITS.authorMax) add('作者', 'fail', `「${meta.author}」${len(meta.author)} 字，上限 ${LIMITS.authorMax}`)
  else add('作者', 'pass', meta.author || '不显示作者')

  const blogDraft = isBlogDraft(article.dir)
  if (!meta.sourceUrl) add('阅读原文', 'warn', '缺少 sourceUrl，读者无法跳回博客')
  else if (blogDraft) add('阅读原文', 'warn', `博客版还是草稿（${blogDraft}），线上看不到，「阅读原文」会打不开；发布公众号前先发布博客`)
  else add('阅读原文', 'pass', meta.sourceUrl)

  const missingImages = images.filter((i) => !i.exists)
  add('正文图片', missingImages.length ? 'fail' : 'pass',
    missingImages.length ? `${missingImages.length} 张图片文件不存在` : `${images.length} 张`)

  const figures = sections.flatMap((s) => s.figures)
  add('待补配图', figures.length ? 'warn' : 'pass', figures.length ? `还有 ${figures.length} 处配图位没补，可先发草稿再在编辑器里补` : '无')

  add('排版限制', bodyWarnings.length ? 'warn' : 'pass',
    bodyWarnings.length ? `${bodyWarnings.length} 项（代码块、表格、小标题等）` : '代码块、表格、小标题都没问题')

  add('正文字数', textLength > CONTENT_TEXT_MAX ? 'fail' : 'pass', `${textLength} 字（上限 ${CONTENT_TEXT_MAX}）`)

  if (review.missing) add('章节评审', 'warn', `缺少 ${REVIEW_FILE}`)
  else if (review.invalid) add('章节评审', 'warn', `评审文件格式错误：${review.error}`)
  else if (review.stale) add('章节评审', 'warn', '正文已修改，评审已过期')
  else {
    const bad = (review.data.sections ?? []).filter((s) => s.verdict === 'bad').length
    add('章节评审', bad ? 'warn' : 'pass', bad ? `${bad} 个章节评为「需重写」` : '已评审')
  }
  return checks
}

/* ============================ 渲染 ============================ */

let highlighterPromise
async function getHighlighter(langs) {
  highlighterPromise ??= createHighlighter({ themes: ['github-light'], langs: [] })
  const hl = await highlighterPromise
  const loaded = hl.getLoadedLanguages()
  for (const lang of langs) if (!loaded.includes(lang)) await hl.loadLanguage(lang)
  return hl
}

function codeLangs(tree) {
  const langs = new Set()
  const walk = (n) => {
    if (n.type === 'code' && n.lang && n.lang.toLowerCase() in bundledLanguages) langs.add(n.lang.toLowerCase())
    n.children?.forEach(walk)
  }
  walk(tree)
  return [...langs]
}

/**
 * 把文章渲染成指定主题的全内联样式 HTML。
 * mapImage(url) 用于替换图片地址（预览时指向本地资源，发送时指向微信图床）。
 */
export async function renderArticle(article, themeId, { mapImage = (u) => u } = {}) {
  const th = THEMES[themeId] ?? THEMES.plain
  const highlighter = await getHighlighter(codeLangs(article.tree))
  const warnings = new Set()
  const refs = []
  let h2Count = 0

  const refIndex = (url, text) => {
    const found = refs.findIndex((r) => r.url === url)
    if (found >= 0) return found + 1
    refs.push({ url, text })
    return refs.length
  }

  const inline = (nodes) => nodes.map(inlineNode).join('')
  function inlineNode(n) {
    switch (n.type) {
      case 'text':
        return esc(n.value)
      case 'strong':
        return `<strong style="${th.strong}">${inline(n.children)}</strong>`
      case 'emphasis':
        return `<em style="${th.em}">${inline(n.children)}</em>`
      case 'delete':
        return `<s>${inline(n.children)}</s>`
      case 'inlineCode':
        return `<code style="${th.code}word-break:break-all;">${esc(n.value)}</code>`
      case 'break':
        return '<br/>'
      case 'link': {
        const text = inline(n.children)
        if (isWechatLink(n.url)) return `<a href="${esc(n.url)}" style="${th.link}">${text}</a>`
        const i = refIndex(n.url, toText(n))
        return `<span style="${th.link}">${text}</span><sup style="${th.sup}">[${i}]</sup>`
      }
      case 'image':
        return `<img src="${esc(mapImage(n.url))}" alt="${esc(n.alt ?? '')}" style="${th.img}"/>`
      case 'html':
        return ''
      default:
        return n.children ? inline(n.children) : esc(n.value ?? '')
    }
  }

  function codeBlock(n) {
    const lines = n.value.split('\n').length
    if (lines > LIMITS.codeLines)
      warnings.add(`代码块 ${lines} 行（建议 ≤ ${LIMITS.codeLines}）：${n.value.split('\n')[0].slice(0, 40)}`)
    if (ASCII_DIAGRAM_RE.test(n.value))
      warnings.add(`代码块里是中文和画线字符混排的示意图，手机上会对不齐，改成列表或配图：${n.value.split('\n')[0].slice(0, 30)}`)
    const lang = (n.lang ?? '').toLowerCase()
    const known = lang && lang in bundledLanguages
    if (lang && !known && !PLAIN_LANGS.includes(lang)) warnings.add(`代码块语言 \`${n.lang}\` 不受支持，按纯文本渲染`)
    const tokens = highlighter.codeToTokensBase(n.value, { lang: known ? lang : 'text', theme: 'github-light' })
    const html = tokens
      .map((line) => line.map((t) => `<span style="color:${t.color};">${esc(t.content)}</span>`).join('') || ' ')
      .join('\n')
    return `<pre style="${th.pre}"><code style="display:block;font-family:${MONO};font-size:12.5px;line-height:1.7;color:#24292e;white-space:pre;overflow-x:auto;">${html}</code></pre>`
  }

  function list(n, depth = 0) {
    return n.children
      .map((item, i) => {
        const marker = n.ordered
          ? `<span style="margin-right:8px;opacity:.6;">${(n.start ?? 1) + i}.</span>`
          : th.bullet(i)
        const indent = depth ? `padding-left:${depth * 18}px;` : ''
        return item.children
          .map((c, ci) => {
            if (c.type === 'list') return list(c, depth + 1)
            const content = c.type === 'paragraph' ? inline(c.children) : block(c)
            return `<p style="${th.li}${indent}">${ci === 0 ? marker : ''}${content}</p>`
          })
          .join('')
      })
      .join('')
  }

  function block(n) {
    switch (n.type) {
      case 'heading': {
        const ordinal = toText(n).match(HEADING_ORDINAL_RE)
        if (ordinal) warnings.add(`小标题手写了序号「${ordinal[0].trim()}」，主题会自动编号：${toText(n).slice(0, 24)}`)
        const s = inline(n.children)
        if (n.depth <= 2) return th.h2(++h2Count, s)
        return `<h3 style="${th.h3}">${s}</h3>`
      }
      case 'paragraph': {
        const only = n.children.length === 1 ? n.children[0] : null
        if (only?.type === 'image') {
          const cap = only.alt ? `<p style="${th.caption}">${esc(only.alt)}</p>` : ''
          return `<section style="${th.figure}">${inlineNode(only)}${cap}</section>`
        }
        if (only?.type === 'strong') return `<p style="${th.lead}">${inline(only.children)}</p>`
        return `<p style="${th.p}">${inline(n.children)}</p>`
      }
      case 'blockquote':
        return `<blockquote style="${th.quote}">${n.children
          .map((c) => (c.type === 'paragraph' ? `<p style="margin:0;">${inline(c.children)}</p>` : block(c)))
          .join('')}</blockquote>`
      case 'list':
        return list(n)
      case 'code':
        return codeBlock(n)
      case 'table': {
        const cols = n.children[0]?.children.length ?? 0
        if (cols > LIMITS.tableCols) warnings.add(`表格 ${cols} 列（建议 ≤ ${LIMITS.tableCols}，手机上会挤）`)
        const [head, ...rows] = n.children
        const cell = (tag, style) => (c) => `<${tag} style="${style}">${inline(c.children)}</${tag}>`
        return `<table style="${th.table}"><thead><tr>${head.children.map(cell('th', th.th)).join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.children.map(cell('td', th.td)).join('')}</tr>`)
          .join('')}</tbody></table>`
      }
      case 'thematicBreak':
        return th.hr
      case 'html': {
        const m = n.value.trim().match(FIGURE_RE)
        return m
          ? `<section data-figure="1" style="margin:0 0 24px;padding:30px 16px;border:2px dashed #f59e0b;border-radius:8px;background:#fffbeb;text-align:center;color:#b45309;font-size:13px;">待补配图：${esc(m[1])}</section>`
          : ''
      }
      default:
        return n.children ? n.children.map(block).join('') : ''
    }
  }

  const body = article.tree.children.map(block).join('')
  const refsHtml = refs.length
    ? `<p style="${th.refsTitle}">参考资料</p>` +
      refs.map((r, i) => `<p style="${th.refs}">[${i + 1}] ${esc(r.text)}：${esc(r.url)}</p>`).join('')
    : ''
  return {
    html: `<section style="${th.section}">${body}${refsHtml}</section>`,
    refCount: refs.length,
    warnings: [...warnings],
  }
}

/** 一次性完成渲染（全部主题）+ 检查，供预览和工作台使用。 */
export async function buildArticle(article, { mapImage } = {}) {
  const variants = {}
  let bodyWarnings = []
  let refCount = 0
  for (const id of Object.keys(THEMES)) {
    const r = await renderArticle(article, id, { mapImage })
    variants[id] = r.html
    bodyWarnings = r.warnings
    refCount = r.refCount
  }
  const sections = analyzeSections(article)
  const images = collectImages(article)
  const review = loadReview(article)
  const textLength = textLen(toText(article.tree))
  const checks = checkReadiness(article, { sections, images, bodyWarnings, review, textLength })
  return { variants, bodyWarnings, refCount, sections, images, review, checks }
}

/** 生成评审文件骨架：Agent 在此基础上填写 verdict / comment / suggestion。 */
export function reviewSkeleton(article) {
  return {
    sourceHash: article.hash,
    reviewedAt: new Date().toISOString(),
    summary: '',
    titleSuggestions: [],
    sections: analyzeSections(article).map((s) => ({
      heading: s.heading,
      verdict: 'good',
      comment: '',
      suggestion: '',
    })),
  }
}
