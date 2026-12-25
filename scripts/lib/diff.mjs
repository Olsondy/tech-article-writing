/** 润色对比：把两版 Markdown 按段落对齐，再标出段内的增删。不依赖第三方包。 */

const FM_RE = /^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/

/** 按空行切段；代码块（含其中的空行）和 front-matter 各算一段 */
export function splitBlocks(raw) {
  const text = raw.replace(/\r\n/g, '\n')
  const blocks = []
  const fm = text.match(FM_RE)?.[0]
  if (fm) blocks.push({ kind: 'meta', text: fm })
  let cur = []
  let fence = null
  const flush = (kind) => {
    if (!cur.length) return
    const t = cur.join('\n')
    blocks.push({ kind: kind ?? (/^#{1,6} /.test(t) ? 'heading' : 'text'), text: t })
    cur = []
  }
  for (const line of text.slice(fm?.length ?? 0).split('\n')) {
    const mark = line.match(FENCE_RE)?.[1]
    if (fence) {
      cur.push(line)
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) {
        fence = null
        flush('code')
      }
    } else if (mark) {
      flush()
      fence = mark
      cur.push(line)
    } else if (line.trim()) cur.push(line)
    else flush()
  }
  flush(fence ? 'code' : undefined)
  return blocks
}

function bigrams(s) {
  const map = new Map()
  for (let i = 0; i < Math.max(1, s.length - 1); i++) {
    const g = s.slice(i, i + 2)
    map.set(g, (map.get(g) ?? 0) + 1)
  }
  return map
}

/** 0–1 的相似度（bigram Dice） */
function similarity(a, b) {
  let same = 0
  let total = 0
  for (const n of a.values()) total += n
  for (const [g, n] of b) {
    total += n
    same += Math.min(n, a.get(g) ?? 0)
  }
  return (2 * same) / total
}

const tokenize = (s) => s.match(/[A-Za-z0-9_]+|\s+|[^]/gu) ?? []
const MAX_CELLS = 4_000_000

/** 段内对比，返回 [{ type: 'same' | 'change', del, ins }] */
export function diffText(a, b) {
  const A = tokenize(a)
  const B = tokenize(b)
  let start = 0
  while (start < A.length && start < B.length && A[start] === B[start]) start++
  let endA = A.length
  let endB = B.length
  while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
    endA--
    endB--
  }
  const parts = []
  const push = (type, del, ins) => {
    if (!del && !ins) return
    const last = parts.at(-1)
    if (last?.type === type) {
      last.del += del
      last.ins += ins
    } else parts.push({ type, del, ins })
  }
  const prefix = A.slice(0, start).join('')
  push('same', prefix, prefix)
  const n = endA - start
  const m = endB - start
  if (n * m > MAX_CELLS) push('change', A.slice(start, endA).join(''), B.slice(start, endB).join(''))
  else {
    const w = m + 1
    const L = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        L[i * w + j] = A[start + i] === B[start + j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1])
    let i = 0
    let j = 0
    while (i < n || j < m) {
      if (i < n && j < m && A[start + i] === B[start + j]) {
        push('same', A[start + i], B[start + j])
        i++
        j++
      } else if (j === m || (i < n && L[(i + 1) * w + j] >= L[i * w + j + 1])) push('change', A[start + i++], '')
      else push('change', '', B[start + j++])
    }
  }
  const suffix = A.slice(endA).join('')
  push('same', suffix, suffix)

  // 两处改动之间只隔一两个字时并在一起，避免红绿碎成一片
  const out = []
  parts.forEach((p, i) => {
    const tiny = p.type === 'same' && i > 0 && i < parts.length - 1 && p.del.length < 3 && !p.del.includes('\n')
    const type = tiny ? 'change' : p.type
    const last = out.at(-1)
    if (last?.type === type) {
      last.del += p.del
      last.ins += p.ins
    } else out.push({ ...p, type })
  })
  return out
}

const MATCH_MIN = 0.25
const MOVE_MIN = 0.45

/** 段落级对比。row.type：same / change / move-from / move-to / add / remove */
export function diffArticle(oldRaw, newRaw) {
  const A = splitBlocks(oldRaw)
  const B = splitBlocks(newRaw)
  const ga = A.map((x) => bigrams(x.text))
  const gb = B.map((x) => bigrams(x.text))
  const n = A.length
  const m = B.length
  const sim = A.map((a, i) => B.map((b, j) => (a.kind !== b.kind ? 0 : a.text === b.text ? 1 : similarity(ga[i], gb[j]))))
  const S = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  const gain = (i, j) => sim[i][j] - MATCH_MIN
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) S[i][j] = Math.max(S[i + 1][j], S[i][j + 1], S[i + 1][j + 1] + gain(i, j))

  const pairs = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && gain(i, j) > 0 && S[i][j] === S[i + 1][j + 1] + gain(i, j)) pairs.push([i++, j++])
    else if (j === m || (i < n && S[i][j] === S[i + 1][j])) pairs.push([i++, null])
    else pairs.push([null, j++])
  }

  const freeNew = new Set(pairs.filter(([a]) => a === null).map(([, b]) => b))
  const toNew = new Map()
  const toOld = new Map()
  for (const [a, b] of pairs) {
    if (b !== null) continue
    let best = null
    for (const c of freeNew) if (sim[a][c] >= MOVE_MIN && (best === null || sim[a][c] > sim[a][best])) best = c
    if (best === null) continue
    freeNew.delete(best)
    toNew.set(a, best)
    toOld.set(best, a)
  }

  const whole = (type, text) => [{ type: 'change', del: type === 'del' ? text : '', ins: type === 'ins' ? text : '' }]
  return pairs.map(([a, b]) => {
    const kind = (A[a] ?? B[b]).kind
    if (a !== null && b !== null) {
      const same = A[a].text === B[b].text
      return { type: same ? 'same' : 'change', kind, parts: diffText(A[a].text, B[b].text) }
    }
    if (a !== null) {
      return toNew.has(a)
        ? { type: 'move-from', kind, parts: diffText(A[a].text, B[toNew.get(a)].text) }
        : { type: 'remove', kind, parts: whole('del', A[a].text) }
    }
    return toOld.has(b)
      ? { type: 'move-to', kind, parts: diffText(A[toOld.get(b)].text, B[b].text) }
      : { type: 'add', kind, parts: whole('ins', B[b].text) }
  })
}

/** 受保护内容核对：润色不该动的东西，列出少了什么、多了什么 */
export function checkProtected(oldRaw, newRaw) {
  const pick = (raw) => {
    const blocks = splitBlocks(raw)
    const prose = blocks.filter((b) => b.kind === 'text' || b.kind === 'heading').map((b) => b.text).join('\n')
    // 标题序号和有序列表的编号不算正文数字
    const numbers = prose.replace(/^(#{1,6} +|\s*)\d+[.、)]\s*/gm, '$1')
    return {
      'front-matter': blocks.filter((b) => b.kind === 'meta').map((b) => b.text),
      代码块: blocks.filter((b) => b.kind === 'code').map((b) => b.text),
      行内代码: prose.match(/`[^`\n]+`/g) ?? [],
      链接: [...prose.matchAll(/\]\(([^)\s]+)/g)].map((x) => x[1]),
      数字: numbers.match(/\d+(?:[.,:]\d+)*/g) ?? [],
    }
  }
  const minus = (x, y) => {
    const rest = [...y]
    return x.filter((v) => {
      const k = rest.indexOf(v)
      if (k < 0) return true
      rest.splice(k, 1)
      return false
    })
  }
  const a = pick(oldRaw)
  const b = pick(newRaw)
  return Object.keys(a).map((label) => ({ label, lost: minus(a[label], b[label]), added: minus(b[label], a[label]) }))
}
