/** 工作台前端页面（纯 HTML + 原生 JS，由本地服务直接返回）。 */
export function pageHtml({ themes, scriptCmd }) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>公众号工作台</title>
<style>
:root{--bg:#efeff2;--card:#fff;--ink:#1d1d1f;--muted:#6e6e73;--line:rgba(0,0,0,.08);--ok:#07a35a;--warn:#c27c0e;--fail:#d93025;--wx:#07c160}
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:12px;padding:10px 20px;background:var(--card);border-bottom:1px solid var(--line);flex-wrap:wrap}
header h1{font-size:16px;margin:0 8px 0 0}
.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#f5f5f7;font-size:12px;color:var(--muted)}
.chip b{color:var(--ink);font-weight:600}.dot{width:7px;height:7px;border-radius:50%;background:#bbb}
.dot.ok{background:var(--ok)}.dot.warn{background:var(--warn)}.dot.fail{background:var(--fail)}
.spacer{flex:1}
.btn{border:1px solid rgba(0,0,0,.14);background:#fff;border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;color:var(--ink);white-space:nowrap}
.btn:hover{background:#f5f5f7}.btn.on{background:var(--ink);color:#fff;border-color:var(--ink)}
.btn.primary{background:var(--wx);border-color:var(--wx);color:#fff}.btn.primary:hover{filter:brightness(.95)}
.btn:disabled{opacity:.45;cursor:not-allowed}.btn.sm{padding:3px 8px;font-size:12px}
.layout{flex:1;min-height:0;display:grid;grid-template-columns:260px 440px 1fr;gap:0}
aside.list{border-right:1px solid var(--line);overflow-y:auto;padding:12px;background:#f7f7f9}
.list h2,.side h2{font-size:12px;color:var(--muted);font-weight:600;margin:4px 6px 10px;letter-spacing:.5px}
.item{padding:10px 12px;border-radius:10px;cursor:pointer;margin-bottom:6px;border:1px solid transparent}
.item:hover{background:#fff}.item.on{background:#fff;border-color:var(--line);box-shadow:0 1px 3px rgba(0,0,0,.05)}
.item .t{font-weight:600;font-size:13px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.item .p{font-size:11px;color:var(--muted);margin-top:4px;word-break:break-all}
.item .m{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}
.tag{font-size:11px;padding:1px 7px;border-radius:999px;background:#eee;color:var(--muted)}
.tag.ok{background:#e6f6ee;color:var(--ok)}.tag.fail{background:#fdecea;color:var(--fail)}.tag.warn{background:#fff4e0;color:var(--warn)}.tag.wx{background:#e7f8ef;color:#05864b}
.stage{display:flex;justify-content:center;align-items:flex-start;padding:20px 0;overflow-y:auto}
.empty{color:var(--muted);padding:40px;text-align:center}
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
.side{overflow-y:auto;padding:16px 20px 40px;border-left:1px solid var(--line)}
.panel{background:var(--card);border-radius:14px;padding:14px 16px;margin-bottom:14px;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.panel h3{margin:0 0 10px;font-size:13px;display:flex;align-items:center;gap:8px}
.panel h3 .sub{font-weight:400;color:var(--muted);font-size:12px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.bar{height:6px;border-radius:3px;background:#eee;overflow:hidden;flex:1}.bar i{display:block;height:100%;background:var(--ok)}
.checks{list-style:none;margin:10px 0 0;padding:0}.checks li{display:flex;gap:8px;padding:5px 0;border-top:1px dashed var(--line);font-size:13px}
.checks li:first-child{border-top:0}.checks .ic{width:16px;flex:none;font-weight:700}.checks .ok{color:var(--ok)}.checks .warn{color:var(--warn)}.checks .fail{color:var(--fail)}
.checks .lb{width:72px;flex:none;font-weight:600}.checks .dt{color:var(--muted);word-break:break-all}
.todo{list-style:none;margin:0;padding:0}.todo li{display:flex;gap:8px;padding:6px 0;border-top:1px dashed var(--line);font-size:13px}.todo li:first-child{border-top:0}
.todo .k{flex:none;font-size:11px;padding:1px 7px;border-radius:4px;background:#fff4e0;color:var(--warn);height:fit-content}
.todo .k.fail{background:#fdecea;color:var(--fail)}.todo .s{color:var(--muted);font-size:12px}
.notice{font-size:12px;padding:8px 10px;border-radius:8px;background:#fff4e0;color:#8a5a00;margin-bottom:10px}
.notice.fail{background:#fdecea;color:#a3271c}.notice.info{background:#eef4ff;color:#2a4a8a}
.summary{font-size:13px;margin:0 0 10px;line-height:1.6}
.sec{border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-top:8px}
.sec .hd{display:flex;align-items:center;gap:8px;font-weight:600;font-size:13px}
.sec .v{font-size:11px;padding:1px 7px;border-radius:999px}.v.good{background:#e6f6ee;color:var(--ok)}.v.warn{background:#fff4e0;color:var(--warn)}.v.bad{background:#fdecea;color:var(--fail)}.v.none{background:#eee;color:var(--muted)}
.sec .st{font-weight:400;color:var(--muted);font-size:11px;margin-left:auto}
.sec p{margin:6px 0 0;font-size:13px;line-height:1.6}.sec .sg{color:#2a4a8a}
.sec .iss{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.sec .iss span{font-size:11px;padding:1px 7px;border-radius:4px;background:#f5f5f7;color:var(--muted)}
.feed{border-radius:10px;overflow:hidden;border:1px solid #eee}.feed img,.feed .nocover{width:100%;aspect-ratio:2.35/1;object-fit:cover;display:block}
.feed .nocover{background:#f2f2f2;color:#aaa;display:flex;align-items:center;justify-content:center;font-size:13px}
.feed .t{padding:10px 12px 4px;font-size:15px;font-weight:600;line-height:1.4}.feed .d{padding:0 12px 12px;font-size:12px;color:#888;line-height:1.5}
.steps{list-style:none;margin:10px 0 0;padding:0;font-size:13px}.steps li{padding:3px 0;display:flex;gap:8px}
.steps .ok{color:var(--ok)}.steps .fail{color:var(--fail)}.steps .warn{color:var(--warn)}.steps .info{color:var(--muted)}
.field{display:flex;align-items:center;gap:8px;margin-top:8px}.field:first-of-type{margin-top:0}.field label{width:72px;flex:none;font-size:13px;font-weight:600}
.field input{flex:1;min-width:0;border:1px solid rgba(0,0,0,.14);border-radius:8px;padding:6px 10px;font:13px -apple-system,sans-serif}.field input:focus{outline:2px solid rgba(7,193,96,.35);border-color:var(--wx)}
.hint{font-size:12px;color:var(--muted);margin:8px 0 0;line-height:1.6}
code{font:12px Menlo,monospace;background:#f2f2f4;padding:1px 4px;border-radius:4px}
.toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:rgba(0,0,0,.82);color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;opacity:0;transition:opacity .2s;pointer-events:none;z-index:9}.toast.show{opacity:1}
.share{display:flex;gap:12px;align-items:flex-start;margin-top:12px;padding:12px;border:1px solid var(--line);border-radius:10px}.share>div{flex:1;min-width:0}.share .t{font-size:14px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.share .d{font-size:12px;color:var(--muted);margin-top:4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.share img{width:64px;height:64px;object-fit:cover;border-radius:4px;flex:none}
dialog.cred{border:0;border-radius:14px;padding:20px 22px;width:380px;box-shadow:0 20px 60px rgba(0,0,0,.25)}dialog.cred::backdrop{background:rgba(0,0,0,.3)}
dialog.cred h3{margin:0 0 14px;font-size:15px}dialog.cred .field{margin-bottom:10px}dialog.cred .field label{width:84px;font-size:13px;color:var(--muted)}
dialog.cred .msg{font-size:12px;min-height:18px;margin:4px 0 12px;color:var(--muted);word-break:break-all}dialog.cred .msg.fail{color:#d93025}dialog.cred .msg.ok{color:var(--wx)}
dialog.cred .acts{display:flex;justify-content:flex-end;gap:8px}
@media (max-width:1180px){.layout{grid-template-columns:220px 430px 1fr}}
</style></head><body>
<header>
  <h1>公众号工作台</h1>
  <span class="chip" id="apiChip"><span class="dot"></span>微信接口：检测中</span>
  <span class="chip" id="ipChip"><span class="dot"></span>公网 IP：查询中</span>
  <span class="spacer"></span>
  <button class="btn" id="refresh">重新扫描</button>
</header>
<div class="layout">
  <aside class="list"><h2>文章（_wechat.md）</h2><div id="list"></div></aside>
  <section class="stage"><div id="stage" class="empty">左侧选择一篇文章</div></section>
  <section class="side" id="side"></section>
</div>
<dialog class="cred" id="cred"><form method="dialog" id="credForm">
  <h3>公众号开发者凭据</h3>
  <div class="field"><label for="credId">AppID</label><input id="credId" autocomplete="off" spellcheck="false" placeholder="wx…"></div>
  <div class="field"><label for="credSecret">AppSecret</label><input id="credSecret" type="password" autocomplete="off" spellcheck="false"></div>
  <div class="msg" id="credMsg"></div>
  <div class="acts"><button class="btn" value="cancel" formnovalidate>关闭</button><button class="btn primary" id="credSave" value="default">保存并测试</button></div>
</form></dialog>
<div class="toast" id="toast"></div>
<script>
const THEMES=${JSON.stringify(themes)};const SCRIPT_CMD=${JSON.stringify(scriptCmd)};
const S={articles:[],current:null,detail:null,theme:null,ip:null,wechat:null,check:null,sending:false,lastSend:null};
const $=(s)=>document.querySelector(s);
const esc=(s)=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const toast=(m)=>{const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(t._t);t._t=setTimeout(()=>t.classList.remove('show'),1800)};
const api=(u,o)=>fetch(u,o).then(r=>r.json());
const post=(u,b)=>api(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});

async function copy(html,text){
  try{const items={'text/plain':new Blob([text],{type:'text/plain'})};if(html)items['text/html']=new Blob([html],{type:'text/html'});
    await navigator.clipboard.write([new ClipboardItem(items)]);return true}
  catch{const ta=document.createElement('textarea');ta.value=text;document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();return true}
}

async function loadState(){
  const st=await api('/api/state');S.articles=st.articles;S.wechat=st.wechat;renderHeader();renderList();
  if(!S.current){const want=new URLSearchParams(location.search).get('a');const hit=want&&S.articles.find(a=>a.id===want);
    if(want)history.replaceState(null,'',location.pathname);if(hit)select(hit.id);else if(S.articles.length)select(S.articles[0].id);if(want&&!hit)toast('没找到 '+want);}
  else select(S.current,true);
}
async function loadIp(){S.ip=await api('/api/ip');renderHeader()}
async function loadCheck(){S.check=await api('/api/check');renderHeader()}
const CHECK_TXT={ok:['ok','可发送'],missing:['fail','未配置'],ip:['fail','IP 不在白名单'],invalid:['fail','凭据无效']};
function checkMsg(r){return r.status==='ok'?'已保存，可以发送':r.status==='ip'?'已保存。把 '+(r.ip||'当前公网 IP')+' 加入公众号后台 IP 白名单后点「重新扫描」':r.error||'未配置'}
function openCred(){const r=S.check||{};$('#credId').value='';$('#credSecret').value='';
  const m=$('#credMsg');m.className='msg'+(r.status&&r.status!=='ok'&&r.status!=='missing'?' fail':'');m.textContent=r.status&&r.status!=='missing'?checkMsg(r):(S.wechat?.userEnvFile||'');$('#cred').showModal();$('#credId').focus()}
$('#credForm').onsubmit=async(e)=>{if(e.submitter?.value!=='default')return;e.preventDefault();const b=$('#credSave'),m=$('#credMsg');b.disabled=true;m.className='msg';m.textContent='测试中…';
  const r=await api('/api/credentials',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({appId:$('#credId').value,appSecret:$('#credSecret').value})});b.disabled=false;
  if(r.error&&!r.status){m.className='msg fail';m.textContent=r.error;return}
  $('#credSecret').value='';S.check=r;await loadState();
  m.className='msg '+(r.status==='ok'&&!r.shadowed?'ok':'fail');m.textContent=r.shadowed?'已保存，但项目里的 '+r.source+' 优先生效':checkMsg(r);
  if(r.status==='ok'&&!r.shadowed)setTimeout(()=>$('#cred').close(),900)};

function renderHeader(){
  const w=S.wechat;if(w){const c=S.check;const [cls,txt]=w.mock?['warn','模拟模式']:c?CHECK_TXT[c.status]||['fail',c.status]:w.configured?['','检测中']:CHECK_TXT.missing;
    $('#apiChip').innerHTML='<span class="dot '+cls+'"></span>微信接口：<b>'+txt+'</b>'+(w.mock?'':' <button class="btn sm" id="credBtn">'+(w.configured?'修改':'配置')+'</button>')+(w.proxyEnv?' · 注意：NODE_USE_ENV_PROXY 已开启，请求会走代理':'');
    const cb=$('#credBtn');if(cb)cb.onclick=openCred;if(c?.status==='ip'&&c.ip)$('#apiChip').title='白名单需加入 '+c.ip;}
  const ip=S.ip;$('#ipChip').innerHTML=ip?(ip.ip?'<span class="dot ok"></span>公网 IP：<b>'+esc(ip.ip)+'</b> <button class="btn sm" id="copyIp">复制</button>':'<span class="dot fail"></span>公网 IP：查询失败'):'<span class="dot"></span>公网 IP：查询中';
  const b=$('#copyIp');if(b)b.onclick=()=>copy(null,ip.ip).then(()=>toast('已复制 IP，粘贴到公众号后台 IP 白名单'));
}

function renderList(){
  $('#list').innerHTML=S.articles.length?S.articles.map(a=>{const r=a.readiness;const cls=r.blocking?'fail':r.pass===r.total?'ok':'warn';
    return '<div class="item'+(a.id===S.current?' on':'')+'" data-id="'+esc(a.id)+'"><div class="t">'+esc(a.title)+'</div><div class="p">'+esc(a.id)+'</div><div class="m"><span class="tag '+cls+'">就绪 '+r.pass+'/'+r.total+'</span><span class="tag">'+esc(THEMES[a.theme]||a.theme)+'</span>'+(a.draftMediaId?'<span class="tag wx">已在草稿箱</span>':'')+'</div></div>'}).join('')
    :'<div class="empty">没有找到 _wechat.md</div>';
  document.querySelectorAll('.item').forEach(el=>el.onclick=()=>select(el.dataset.id));
}

async function select(id,keepTheme){
  const changed=S.current!==id;S.current=id;if(changed)S.lastSend=null;renderList();
  const d=await api('/api/article?id='+encodeURIComponent(id));if(d.error){toast(d.error);return}
  S.detail=d;if(!keepTheme||changed)S.theme=THEMES[d.meta.theme]?d.meta.theme:'plain';renderStage(!changed);renderSide();
}

function renderStage(keep){
  const d=S.detail;const date=new Date().toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'});
  const top=keep?($('.scroll')?.scrollTop||0):0;
  $('#stage').className='';$('#stage').innerHTML='<div class="phone"><div class="screen"><div class="island"></div><div class="status"><span>22:10</span><span style="font-size:13px">5G ▮</span></div><div class="wxnav"><span>✕</span><span>···</span></div><div class="scroll"><div class="article"><h1 class="a-title">'+esc(d.meta.title)+'</h1><div class="a-meta"><span class="orig">原创</span>'+(d.meta.author?'<span>'+esc(d.meta.author)+'</span>':'')+'<span class="acct">'+esc(d.meta.account||'公众号名称')+'</span><span>'+date+'</span></div><div id="content">'+d.variants[S.theme]+'</div></div><div class="a-foot">'+(d.meta.sourceUrl?'<span class="read">阅读原文</span>':'')+'<div class="stat">阅读 —</div></div></div><div class="wxbottom"><div class="input">写留言</div><div class="ic"><span>↗</span><span>👍</span><span>♡</span></div></div><div class="home-ind"></div></div></div>';
  $('.scroll').scrollTop=top;
}

const ICON={pass:['✓','ok'],warn:['!','warn'],fail:['✕','fail']};
const VERDICT={good:['可以','good'],warn:['待改','warn'],bad:['需重写','bad']};

function renderSide(){
  const d=S.detail,m=d.meta;const pass=d.checks.filter(c=>c.status==='pass').length,blocking=d.checks.filter(c=>c.status==='fail').length;
  const themeBtns=Object.entries(THEMES).map(([k,v])=>'<button class="btn'+(k===S.theme?' on':'')+'" data-theme="'+k+'">'+esc(v)+'</button>').join('');

  // 待补素材
  const todos=[];
  if(!m.cover)todos.push(['fail','封面','主图 2.35:1（建议 900×383），在 front-matter 写 <code>cover</code>']);
  else if(!d.coverUrl)todos.push(['fail','封面','文件不存在：'+esc(m.cover)]);
  d.sections.forEach(s=>s.figures.forEach(f=>todos.push(['warn','配图','<b>'+esc(f)+'</b><div class="s">所在章节：'+esc(s.heading)+'。可以在 _wechat.md 里把 <code>&lt;!-- figure: … --&gt;</code> 换成图片；也可以先发草稿，在公众号编辑器里把黄色占位框换成图</div>'])));
  d.images.filter(i=>!i.exists).forEach(i=>todos.push(['fail','图片','文件不存在：'+esc(i.url)]));
  if(!m.digest)todos.push(['fail','摘要','在 front-matter 写 <code>digest</code>（≤120 字）']);
  if(!m.sourceUrl)todos.push(['warn','阅读原文','在 front-matter 写 <code>sourceUrl</code>']);
  d.bodyWarnings.forEach(w=>todos.push(['warn','排版',esc(w)]));

  // 章节评审：Agent 评审 + 脚本检查
  const rv=d.review;const rmap=new Map(((rv.data&&rv.data.sections)||[]).map(s=>[s.heading,s]));
  let reviewHead='';
  if(rv.missing)reviewHead='<div class="notice">还没有 Agent 评审。改写完成后执行：<br><code>'+esc(SCRIPT_CMD)+' review-init '+esc(d.id)+'</code><br>再让 Agent 填写 <code>'+esc(d.reviewFile)+'</code>。下面只显示脚本规则检查。</div>';
  else if(rv.invalid)reviewHead='<div class="notice fail">评审文件格式错误：'+esc(rv.error)+'</div>';
  else{if(rv.stale)reviewHead+='<div class="notice">正文在评审之后改过，评审可能已过期，建议让 Agent 重新评审。</div>';
    if(rv.data.summary)reviewHead+='<p class="summary"><b>总评：</b>'+esc(rv.data.summary)+'</p>';
    if((rv.data.titleSuggestions||[]).length)reviewHead+='<p class="summary"><b>备选标题：</b><br>'+rv.data.titleSuggestions.map(t=>'· '+esc(t)).join('<br>')+'</p>';}
  const secs=d.sections.map(s=>{const r=rmap.get(s.heading);const [vt,vc]=r?(VERDICT[r.verdict]||['—','none']):['未评审','none'];
    const stat=s.proseChars+' 字'+(s.codeLines?' · 代码 '+s.codeLines+' 行':'')+(s.images?' · 图 '+s.images:'');
    return '<div class="sec"><div class="hd">'+esc(s.heading)+'<span class="v '+vc+'">'+vt+'</span><span class="st">'+stat+'</span></div>'+
      (r&&r.comment?'<p>'+esc(r.comment)+'</p>':'')+(r&&r.suggestion?'<p class="sg">建议：'+esc(r.suggestion)+'</p>':'')+
      (s.issues.length?'<div class="iss">'+s.issues.map(i=>'<span>'+esc(i)+'</span>').join('')+'</div>':'')+'</div>'}).join('');

  // 发送状态
  const sent=S.lastSend;let sendBox='';
  if(sent){sendBox='<ul class="steps">'+sent.steps.map(s=>'<li class="'+s.status+'">'+({ok:'✓',fail:'✕',warn:'!',info:'·'}[s.status])+' '+esc(s.text)+'</li>').join('')+'</ul>';
    if(sent.ok)sendBox+='<div class="notice info" style="margin-top:10px">'+(sent.mock?'模拟完成，没有真的发到公众号。':'已进入草稿箱。')+'接下来到公众号后台「草稿箱」检查并手动点「发布」（个人号不能用接口发布）。</div>';
    else{sendBox+='<div class="notice fail" style="margin-top:10px">'+esc(sent.error)+'</div>';if(sent.errcode===40164&&sent.ip)sendBox+='<div class="notice">把 <b>'+esc(sent.ip)+'</b> 加入公众号 IP 白名单后重试。</div>';}}
  const canSend=!blocking&&!S.sending&&S.wechat&&(S.wechat.mock||S.wechat.configured);
  const sendHint=blocking?'就绪度有 '+blocking+' 项未通过，处理后才能发送':!S.wechat||(!S.wechat.mock&&!S.wechat.configured)?'未配置 WECHAT_APP_ID / WECHAT_APP_SECRET':(m.draftMediaId?'已有草稿，再次发送会更新同一篇':'会新建一篇草稿');

  const pf=d.profile;
  const authorHint=(d.authorOverride?'本篇单独指定了作者，默认作者是「'+esc(pf.author||'不显示')+'」。':'当前用的是默认作者，修改只写入本篇 _wechat.md。')+'留空则不显示作者，最多 8 个字。';
  $('#side').innerHTML=
   '<div class="panel"><h3>封面</h3><div class="feed">'+(d.coverUrl?'<a href="'+esc(d.coverUrl)+'" target="_blank" title="查看原图"><img src="'+esc(d.coverUrl)+'" alt="封面"></a>':'<div class="nocover">缺少封面</div>')+'<div class="t">'+esc(m.title)+'</div><div class="d">'+esc(m.digest||'（缺少摘要）')+'</div></div>'+
     (d.coverUrl?'<div class="share"><div><div class="t">'+esc(m.title)+'</div><div class="d">'+esc(m.digest||'')+'</div></div><img src="'+esc(d.coverUrl)+'" alt="转发卡片的方形裁切" title="转发时封面裁成方形"></div>':'')+'</div>'+
   '<div class="panel"><h3>署名 <span class="sub">回车或离开输入框即保存</span></h3>'+
     '<div class="field"><label for="pfAccount">公众号名称</label><input id="pfAccount" value="'+esc(pf.account)+'" placeholder="你的公众号名称"></div>'+
     '<p class="hint">所有文章共用，保存在 <code>'+esc(pf.file)+'</code>；只影响预览，发出去后显示的是公众号的真实名称。</p>'+
     '<div class="field" style="margin-top:12px"><label for="mtAuthor">作者</label><input id="mtAuthor" maxlength="8" value="'+esc(m.author)+'" placeholder="不显示作者"><button class="btn sm" id="setDefAuthor"'+(m.author===pf.author?' disabled':'')+'>设为默认</button></div>'+
     '<p class="hint">'+authorHint+'</p></div>'+
   '<div class="panel"><h3>主题 <span class="sub">选择会写回 _wechat.md</span></h3><div class="row" id="themes">'+themeBtns+'</div></div>'+
   '<div class="panel"><h3>就绪度 <span class="sub">'+pass+'/'+d.checks.length+(blocking?'，'+blocking+' 项阻止发送':'')+'</span></h3><div class="row"><div class="bar"><i style="width:'+(pass/d.checks.length*100)+'%;background:'+(blocking?'var(--fail)':pass===d.checks.length?'var(--ok)':'var(--warn)')+'"></i></div></div><ul class="checks">'+
     d.checks.map(c=>'<li><span class="ic '+ICON[c.status][1]+'">'+ICON[c.status][0]+'</span><span class="lb">'+esc(c.label)+'</span><span class="dt">'+esc(c.detail)+'</span></li>').join('')+'</ul></div>'+
   '<div class="panel"><h3>待补素材与内容 <span class="sub">'+todos.length+' 项</span></h3>'+(todos.length?'<ul class="todo">'+todos.map(([k,t,x])=>'<li><span class="k '+k+'">'+t+'</span><span>'+x+'</span></li>').join('')+'</ul>':'<p class="hint" style="margin:0">没有缺的</p>')+'</div>'+
   '<div class="panel"><h3>章节评审 <span class="sub">Agent 评审 + 脚本规则检查</span></h3>'+reviewHead+secs+'</div>'+
   '<div class="panel"><h3>发布</h3><div class="row"><button class="btn" id="cpTitle">复制标题</button><button class="btn" id="cpDigest">复制摘要</button><button class="btn" id="cpBody">复制正文</button></div>'+
     '<p class="hint">复制正文适合纯文字文章；正文里的本地图片不会自动上传，带图的文章用下面的「发送到草稿箱」。</p>'+
     '<div class="row" style="margin-top:12px"><button class="btn primary" id="send" '+(canSend?'':'disabled')+'>'+(S.sending?'发送中…':'发送到草稿箱')+'</button><span class="hint" style="margin:0">'+esc(sendHint)+'</span></div>'+sendBox+'</div>';

  document.querySelectorAll('#themes .btn').forEach(b=>b.onclick=async()=>{S.theme=b.dataset.theme;renderStage(true);renderSide();
    const r=await post('/api/meta',{id:S.current,theme:S.theme});toast(r.ok?'已切换为「'+THEMES[S.theme]+'」并写回 _wechat.md':'保存失败：'+r.error);
    const a=S.articles.find(x=>x.id===S.current);if(a){a.theme=S.theme;renderList()}});
  $('#cpTitle').onclick=()=>copy(null,m.title||'').then(()=>toast('已复制标题'));
  $('#cpDigest').onclick=()=>copy(null,m.digest||'').then(()=>toast('已复制摘要'));
  $('#cpBody').onclick=()=>{const el=$('#content');copy(el.innerHTML,el.innerText).then(()=>toast('已复制正文，可粘贴到公众号编辑器'))};
  const sb=$('#send');if(sb)sb.onclick=sendDraft;
  const onSave=(el,old,save)=>{const run=async()=>{const v=el.value.trim();if(v===old)return;old=v;
      const r=await save(v);if(!r.ok){toast('保存失败：'+r.error);return}toast('已保存');await select(S.current,true)};
    el.onchange=run;el.onkeydown=e=>{if(e.key==='Enter')el.blur()}};
  onSave($('#pfAccount'),pf.account,v=>post('/api/profile',{account:v}));
  onSave($('#mtAuthor'),m.author,v=>post('/api/meta',{id:S.current,author:v}));
  $('#setDefAuthor').onclick=async()=>{const r=await post('/api/profile',{author:m.author});toast(r.ok?'默认作者已设为「'+(m.author||'不显示')+'」':'保存失败：'+r.error);await select(S.current,true)};
}

async function sendDraft(){
  S.sending=true;S.lastSend=null;renderSide();
  try{S.lastSend=await post('/api/draft',{id:S.current,theme:S.theme})}catch(e){S.lastSend={ok:false,steps:[],error:String(e)}}
  S.sending=false;toast(S.lastSend.ok?'已发送到草稿箱':'发送失败');
  const st=await api('/api/state');S.articles=st.articles;renderList();await select(S.current,true);
}

$('#refresh').onclick=()=>Promise.all([loadState(),loadCheck()]).then(()=>toast('已重新扫描'));
loadState();loadIp();loadCheck();
</script></body></html>`
}
