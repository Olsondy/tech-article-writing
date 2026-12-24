/**
 * 项目相关的定位与配置：项目根目录、项目档案（.tech-writing/profile.md）、.env。
 * 脚本不假设自己装在哪个目录，一律以「被处理文章所在的项目」为准。
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import YAML from 'yaml'

export const PROFILE_REL = path.join('.tech-writing', 'profile.md')

const FM_RE = /^---\n([\s\S]*?)\n---\n?/

/** 从 start 向上找 git 根目录；找不到就用 start 本身。 */
export function findRoot(start = process.cwd()) {
  let dir = path.resolve(start)
  for (;;) {
    if (existsSync(path.join(dir, '.git'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return path.resolve(start)
    dir = parent
  }
}

/** 读取项目档案 front-matter 中脚本会用到的部分。档案不存在时返回空配置。 */
export function loadProject(root) {
  const file = path.join(root, PROFILE_REL)
  let data = {}
  if (existsSync(file)) {
    const m = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').match(FM_RE)
    data = (m && YAML.parse(m[1])) ?? {}
  }
  const wechat = data.wechat ?? {}
  return {
    root,
    file,
    exists: existsSync(file),
    site: data.site ?? {},
    wechat: {
      account: String(wechat.account ?? ''),
      author: String(wechat.author ?? ''),
      scanDirs: Array.isArray(wechat.scanDirs) ? wechat.scanDirs.map(String) : [],
    },
  }
}

/** 更新档案 front-matter 里的 wechat 字段（保留其余内容与注释）；档案不存在时新建一个最小档案。 */
export function saveWechatProfile(root, patch) {
  const file = path.join(root, PROFILE_REL)
  let fm = ''
  let body = '\n# 项目档案\n\n首次使用时由 Agent 按技能的 references/project-profile.md 补全。\n'
  if (existsSync(file)) {
    const raw = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
    const m = raw.match(FM_RE)
    fm = m ? m[1] : ''
    body = m ? raw.slice(m[0].length) : `\n${raw}`
  } else {
    mkdirSync(path.dirname(file), { recursive: true })
  }
  const doc = YAML.parseDocument(fm)
  for (const [k, v] of Object.entries(patch)) doc.setIn(['wechat', k], v)
  writeFileSync(file, `---\n${String(doc).trimEnd()}\n---\n${body}`)
  return loadProject(root).wechat
}

/** 读取项目根目录 .env（只取 KEY=VALUE 形式）。 */
/** 用户级凭据文件：所有项目共用；项目根目录的 .env 可以覆盖（一个博客对应另一个公众号时） */
export const USER_ENV_FILE = path.join(
  process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
  'tech-article-writing',
  '.env'
)

function parseEnvFile(file) {
  const env = {}
  if (!existsSync(file)) return env
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
  }
  return env
}

/** 凭据来源：项目 .env 里有 WECHAT_APP_ID 就整套用项目的，否则用用户级文件 */
export function readEnv(root) {
  const project = parseEnvFile(path.join(root, '.env'))
  if (project.WECHAT_APP_ID) return { ...project, source: path.join(root, '.env') }
  const user = parseEnvFile(USER_ENV_FILE)
  return user.WECHAT_APP_ID ? { ...user, source: USER_ENV_FILE } : {}
}

/** 写用户级凭据（权限 600）。格式在边界校验，不合法直接报错，不写文件。 */
export function saveUserEnv({ appId, appSecret }) {
  if (!/^wx[0-9a-f]{16}$/.test(appId ?? '')) throw new Error('AppID 格式不对：应为 wx 开头的 18 位')
  if (!/^[0-9a-f]{32}$/i.test(appSecret ?? '')) throw new Error('AppSecret 格式不对：应为 32 位十六进制')
  const keep = Object.entries(parseEnvFile(USER_ENV_FILE)).filter(([k]) => !k.startsWith('WECHAT_APP_'))
  const lines = [...keep.map(([k, v]) => `${k}=${v}`), `WECHAT_APP_ID=${appId}`, `WECHAT_APP_SECRET=${appSecret}`]
  mkdirSync(path.dirname(USER_ENV_FILE), { recursive: true, mode: 0o700 })
  writeFileSync(USER_ENV_FILE, lines.join('\n') + '\n', { mode: 0o600 })
  chmodSync(USER_ENV_FILE, 0o600)
}
