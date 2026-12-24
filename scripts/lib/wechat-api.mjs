/**
 * 公众号接口：access_token、正文图片上传、封面素材上传、草稿箱新增/更新。
 *
 * - 只用 Node 自带的 fetch。Node 默认不走 HTTP(S)_PROXY，请求会直连微信，
 *   这样微信看到的才是本机公网 IP（白名单按它校验）。
 * - mock 模式不连微信，只模拟返回，用于没配置 AppID 时演示流程。
 */
import { readFileSync, statSync } from 'node:fs'
import https from 'node:https'
import { isIPv4 } from 'node:net'
import path from 'node:path'

const API = 'https://api.weixin.qq.com'

const ERROR_HINTS = {
  40001: 'AppSecret 无效或 access_token 已失效',
  40013: 'AppID 无效，检查 WECHAT_APP_ID',
  40125: 'AppSecret 无效，检查 WECHAT_APP_SECRET',
  40164: '调用 IP 不在白名单：到公众号后台「设置与开发 → 开发接口管理」（或微信开发者平台）的 IP 白名单里加入下面的 IP',
  40007: '草稿 media_id 无效（可能已在后台删除）',
  45009: '接口调用次数已达今日上限',
  48001: '账号没有这个接口的权限（个人号已被回收「发布」接口，草稿箱接口应可用）',
  40009: '图片尺寸或格式不符合要求',
  45110: '作者名超过长度限制（最多 8 个字）',
}

export class WechatError extends Error {
  constructor(errcode, errmsg, step) {
    super(`${step}失败：${ERROR_HINTS[errcode] ?? errmsg}（errcode ${errcode}）`)
    this.errcode = errcode
    this.errmsg = errmsg
    this.step = step
  }
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }

function getIpv4Json(url) {
  return new Promise((resolve) => {
    https
      .get(url, { family: 4, timeout: 6000 }, (res) => {
        let data = ''
        res.on('data', (c) => (data += c))
        res.on('end', () => {
          try {
            resolve(JSON.parse(data))
          } catch {
            resolve(null)
          }
        })
      })
      .on('error', () => resolve(null))
      .on('timeout', function () {
        this.destroy()
      })
  })
}

/**
 * 查询访问微信接口时的公网出口 IP。
 * api.weixin.qq.com 只有 IPv4 地址，所以强制 IPv4；优先用国内服务，
 * 因为分流代理通常让国内域名直连，国外服务查到的可能是代理出口。
 */
export async function getPublicIp() {
  const sources = [
    ['https://myip4.ipip.net/json', (j) => j?.data?.ip],
    ['https://api.ipify.org?format=json', (j) => j?.ip],
  ]
  for (const [url, pick] of sources) {
    const ip = pick(await getIpv4Json(url))
    if (isIPv4(ip ?? '')) return { ip, source: new URL(url).host }
  }
  return { ip: null, source: null }
}

/** 40164 的 errmsg 里带着微信实际看到的调用 IP，比任何查询服务都准。 */
export function ipFromErrmsg(errmsg = '') {
  return errmsg.match(/invalid ip ([0-9.]+)/)?.[1] ?? null
}

export function createWechatClient({ appId, appSecret, mock = false, log = (_text) => undefined }) {
  let token = null
  let tokenExpires = 0
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  async function call(step, url, init) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) })
    const json = await res.json()
    if (json.errcode) throw new WechatError(json.errcode, json.errmsg, step)
    return json
  }

  async function getToken() {
    if (mock) {
      await sleep(200)
      return 'MOCK_TOKEN'
    }
    if (token && Date.now() < tokenExpires) return token
    const json = await call('获取 access_token', `${API}/cgi-bin/stable_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'client_credential', appid: appId, secret: appSecret }),
    })
    token = json.access_token
    tokenExpires = Date.now() + (json.expires_in - 300) * 1000
    return token
  }

  function fileForm(abs, maxBytes, step) {
    const ext = path.extname(abs).toLowerCase()
    if (!MIME[ext]) throw new WechatError(40009, `不支持的图片格式 ${ext}`, step)
    const size = statSync(abs).size
    if (size > maxBytes)
      throw new WechatError(40009, `${path.basename(abs)} 为 ${(size / 1024 / 1024).toFixed(1)}MB，超过 ${maxBytes / 1024 / 1024}MB`, step)
    const form = new FormData()
    form.append('media', new Blob([readFileSync(abs)], { type: MIME[ext] }), path.basename(abs))
    return form
  }

  /** 正文图片：返回微信图床 URL（仅 jpg/png，≤1MB）。 */
  async function uploadContentImage(abs) {
    const step = `上传正文图片 ${path.basename(abs)}`
    const form = fileForm(abs, 1024 * 1024, step)
    if (mock) {
      await sleep(250)
      return `https://mmbiz.qpic.cn/mock/${path.basename(abs)}`
    }
    const json = await call(step, `${API}/cgi-bin/media/uploadimg?access_token=${await getToken()}`, {
      method: 'POST',
      body: form,
    })
    return json.url
  }

  /** 封面：上传为永久图片素材，返回 media_id（作为 thumb_media_id）。 */
  async function uploadCover(abs) {
    const step = '上传封面'
    const form = fileForm(abs, 10 * 1024 * 1024, step)
    if (mock) {
      await sleep(300)
      return `MOCK_THUMB_${Date.now()}`
    }
    const json = await call(step, `${API}/cgi-bin/material/add_material?access_token=${await getToken()}&type=image`, {
      method: 'POST',
      body: form,
    })
    return json.media_id
  }

  /** 新建或更新草稿，返回草稿 media_id。 */
  async function saveDraft(article, existingMediaId) {
    if (mock) {
      await sleep(400)
      return { mediaId: existingMediaId ?? `MOCK_DRAFT_${Date.now()}`, updated: Boolean(existingMediaId) }
    }
    const t = await getToken()
    if (existingMediaId) {
      try {
        await call('更新草稿', `${API}/cgi-bin/draft/update?access_token=${t}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ media_id: existingMediaId, index: 0, articles: article }),
        })
        return { mediaId: existingMediaId, updated: true }
      } catch (err) {
        if (err.errcode !== 40007) throw err
        log('原草稿已不存在，改为新建草稿')
      }
    }
    const json = await call('新建草稿', `${API}/cgi-bin/draft/add?access_token=${t}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // 中文不能被转义成 \uXXXX，否则草稿里会显示成乱码
      body: JSON.stringify({ articles: [article] }),
    })
    return { mediaId: json.media_id, updated: false }
  }

  return { getToken, uploadContentImage, uploadCover, saveDraft }
}
