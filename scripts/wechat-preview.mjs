#!/usr/bin/env node
/**
 * 公众号版单文件预览（不启动服务，生成一个可以直接双击打开的 HTML）。
 * 日常审查和发送草稿请用 wechat-workbench.mjs。
 *
 * 用法：
 *   node <skill>/scripts/wechat-preview.mjs <path/to/_wechat.md> [--open]
 *
 * 输出：与输入同目录的 `_wechat.html`（已在 .gitignore 中忽略）。
 */
import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { buildArticle, esc, loadArticle, THEMES } from './lib/render.mjs'

function page({ meta, variants, warnings, refCount }) {
  const date = new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
  const themeBtns = Object.entries(THEMES)
    .map(([id, t]) => `<button class="btn theme" data-theme="${id}">${t.name}</button>`)
    .join('')
  const contents = Object.entries(variants)
    .map(([id, html]) => `<div class="content" data-theme="${id}" hidden>${html}</div>`)
    .join('')
  const warnHtml = warnings.length
    ? `<ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`
    : '<p class="ok">没有发现问题</p>'
  const cover = meta.cover
    ? `<img src="${esc(meta.cover)}" alt="">`
    : '<div class="nocover">缺少封面</div>'

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.title ?? '公众号预览')} · 预览</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#e9e9ec;color:#1d1d1f;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
.wrap{max-width:1100px;margin:0 auto;padding:28px 24px 60px;display:flex;gap:40px;align-items:flex-start;flex-wrap:wrap;justify-content:center}
.side{flex:1;min-width:300px;max-width:440px;display:flex;flex-direction:column;gap:18px;position:sticky;top:20px}
.panel{background:#fff;border-radius:14px;padding:16px 18px;box-shadow:0 1px 2px rgba(0,0,0,.05)}
.panel h3{margin:0 0 10px;font-size:13px;color:#6e6e73;font-weight:600}
.row{display:flex;gap:8px;flex-wrap:wrap}
.btn{border:1px solid rgba(0,0,0,.12);background:#fff;border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;color:#1d1d1f}
.btn:hover{background:#f5f5f7}.btn.on{background:#1d1d1f;color:#fff;border-color:#1d1d1f}
.btn.primary{background:#07c160;border-color:#07c160;color:#fff}
.panel ul{margin:0;padding-left:18px;font-size:13px;line-height:1.7;color:#b45309}.ok{margin:0;font-size:13px;color:#07c160}
.note{font-size:12px;color:#6e6e73;line-height:1.6;margin:10px 0 0}
.feed{display:flex;flex-direction:column;border-radius:10px;overflow:hidden;border:1px solid #eee}
.feed img,.feed .nocover{width:100%;aspect-ratio:2.35/1;object-fit:cover;display:block}
.feed .nocover{background:#f2f2f2;color:#aaa;display:flex;align-items:center;justify-content:center;font-size:13px}
.feed .t{padding:10px 12px 4px;font-size:15px;font-weight:600;line-height:1.4}.feed .d{padding:0 12px 12px;font-size:12px;color:#888;line-height:1.5}
.phone{width:400px;height:820px;flex:none;border-radius:54px;background:#111;padding:12px;box-shadow:0 30px 60px -20px rgba(0,0,0,.35),inset 0 0 0 2px #2a2a2a}
.screen{position:relative;width:100%;height:100%;border-radius:42px;overflow:hidden;background:#fff;display:flex;flex-direction:column}
.status{height:46px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:6px 30px 0;font:600 15px/1 -apple-system,sans-serif}
.island{position:absolute;top:10px;left:50%;transform:translateX(-50%);width:110px;height:30px;background:#000;border-radius:20px}
.wxnav{height:44px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:20px}
.scroll{flex:1;overflow-y:auto;overflow-x:hidden;scrollbar-width:none}.scroll::-webkit-scrollbar{display:none}
.article{padding:8px 16px 24px}.a-title{font-size:22px;line-height:1.4;font-weight:500;color:rgba(0,0,0,.9);margin:4px 0 14px}
.a-meta{font-size:15px;color:rgba(0,0,0,.3);margin-bottom:22px;display:flex;flex-wrap:wrap;gap:2px 8px;align-items:center}
.a-meta .orig{font-size:12px;background:rgba(0,0,0,.05);padding:1px 4px;border-radius:2px}.a-meta .acct{color:#576b95}
.a-foot{padding:6px 16px 22px;font-size:15px}.a-foot .read{color:#576b95}.a-foot .stat{color:rgba(0,0,0,.3);margin-top:14px}
.wxbottom{height:78px;flex:none;border-top:1px solid rgba(0,0,0,.06);display:flex;gap:14px;padding:10px 16px 0;background:#fff}
.wxbottom .input{flex:1;height:34px;border-radius:6px;background:#f2f2f2;color:rgba(0,0,0,.3);font-size:14px;display:flex;align-items:center;padding:0 12px}
.wxbottom .ic{display:flex;gap:18px;align-items:center;height:34px;font-size:18px;color:rgba(0,0,0,.7)}
.home-ind{position:absolute;bottom:8px;left:50%;transform:translateX(-50%);width:130px;height:5px;border-radius:3px;background:#000}
.dark .screen,.dark .wxbottom{background:#191919}.dark .status,.dark .wxnav,.dark .wxbottom .ic{color:#ddd}
.dark .a-title{color:rgba(255,255,255,.85)}.dark .home-ind{background:#ddd}.dark .wxbottom .input{background:#2c2c2c}
.dark .content{filter:invert(.9) hue-rotate(180deg)}.dark .content img{filter:invert(1) hue-rotate(180deg)}
.toast{position:fixed;left:50%;bottom:32px;transform:translateX(-50%);background:rgba(0,0,0,.8);color:#fff;padding:10px 18px;border-radius:10px;font-size:14px;opacity:0;transition:opacity .2s;pointer-events:none}.toast.show{opacity:1}
</style></head><body>
<div class="wrap">
  <div class="phone" id="phone"><div class="screen">
    <div class="island"></div>
    <div class="status"><span>22:10</span><span style="font-size:13px;">5G ▮</span></div>
    <div class="wxnav"><span>✕</span><span>···</span></div>
    <div class="scroll"><div class="article">
      <h1 class="a-title">${esc(meta.title ?? '')}</h1>
      <div class="a-meta"><span class="orig">原创</span>${meta.author ? `<span>${esc(meta.author)}</span>` : ''}<span class="acct">${esc(meta.account || '公众号名称')}</span><span>${date}</span></div>
      ${contents}
    </div>
    <div class="a-foot">${meta.sourceUrl ? '<span class="read">阅读原文</span>' : ''}<div class="stat">阅读 —</div></div></div>
    <div class="wxbottom"><div class="input">写留言</div><div class="ic"><span>↗</span><span>👍</span><span>♡</span></div></div>
    <div class="home-ind"></div>
  </div></div>
  <div class="side">
    <div class="panel"><h3>主题</h3><div class="row">${themeBtns}</div>
      <p class="note">front-matter 里的 <code>theme</code> 是默认主题，这里切换只影响预览和复制。</p></div>
    <div class="panel"><h3>发布</h3><div class="row"><button class="btn primary" id="copy">复制正文</button><button class="btn" id="dark">深色模式</button></div>
      <p class="note">复制后在公众号编辑器直接粘贴。本地图片需要在编辑器里确认已上传成功。${refCount ? `正文 ${refCount} 个外链已转为文末参考资料，「阅读原文」填：${esc(meta.sourceUrl ?? '（未设置）')}` : ''}</p></div>
    <div class="panel"><h3>检查（${warnings.length}）</h3>${warnHtml}</div>
    <div class="panel"><h3>消息列表卡片</h3><div class="feed">${cover}<div class="t">${esc(meta.title ?? '')}</div><div class="d">${esc(meta.digest ?? '')}</div></div></div>
  </div>
</div>
<div class="toast" id="toast"></div>
<script>
const contents=[...document.querySelectorAll('.content')],btns=[...document.querySelectorAll('.theme')];
let current=${JSON.stringify(THEMES[meta.theme] ? meta.theme : 'plain')};
function use(id){current=id;contents.forEach(c=>c.hidden=c.dataset.theme!==id);btns.forEach(b=>b.classList.toggle('on',b.dataset.theme===id));}
btns.forEach(b=>b.onclick=()=>use(b.dataset.theme));use(current);
const toast=m=>{const t=document.getElementById('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),1600)};
document.getElementById('copy').onclick=async()=>{const el=contents.find(c=>c.dataset.theme===current);const html=el.innerHTML;
try{await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([html],{type:'text/html'}),'text/plain':new Blob([el.innerText],{type:'text/plain'})})]);toast('已复制，可直接粘贴到公众号编辑器')}
catch{const r=document.createRange();r.selectNodeContents(el);const s=getSelection();s.removeAllRanges();s.addRange(r);document.execCommand('copy');s.removeAllRanges();toast('已复制')}};
document.getElementById('dark').onclick=e=>{document.body.classList.toggle('dark');e.currentTarget.classList.toggle('on')};
</script></body></html>`
}

async function main() {
  const args = process.argv.slice(2)
  const file = args.find((a) => !a.startsWith('--'))
  if (!file) {
    process.stderr.write('用法: wechat-preview.mjs <path/to/_wechat.md> [--open]\n')
    process.exit(1)
  }
  const article = loadArticle(file)
  const built = await buildArticle(article)
  const warnings = built.checks.filter((c) => c.status !== 'pass').map((c) => `${c.label}：${c.detail}`)
  warnings.push(...built.bodyWarnings)

  const out = path.join(article.dir, path.basename(article.file, '.md') + '.html')
  writeFileSync(out, page({ meta: article.meta, variants: built.variants, warnings, refCount: built.refCount }))
  process.stdout.write(`预览已生成: ${out}\n检查项: ${warnings.length}\n${warnings.map((w) => `  - ${w}`).join('\n')}\n`)
  if (args.includes('--open')) execFile('open', [out])
}

main().catch((err) => {
  process.stderr.write(`生成失败: ${err.message}\n`)
  process.exit(1)
})
