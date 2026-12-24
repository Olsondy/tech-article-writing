/* 公众号排版主题：只使用公众号编辑器会保留的内联 CSS。新增主题时保持同样的键。 */

export const LIMITS = {
  titleMax: 64, // 公众号标题上限
  digestMax: 120, // 摘要上限
  codeLines: 15,
  tableCols: 3,
  authorMax: 8, // 公众号作者名上限，超出接口报 45110
}
export const DEFAULT_THEME = 'plain'
export const BASE_FONT = `-apple-system,BlinkMacSystemFont,'PingFang SC','Helvetica Neue',sans-serif`
export const MONO = `Menlo,Consolas,'SF Mono',monospace`
const pad = (n) => String(n).padStart(2, '0')


export const THEMES = {
  plain: {
    name: '素白',
    section: `font-family:${BASE_FONT};font-size:15px;line-height:1.85;color:#3f3f3f;letter-spacing:.5px;`,
    p: 'margin:0 0 20px;',
    lead: 'margin:0 0 28px;font-size:16px;font-weight:600;color:#111;',
    strong: 'font-weight:600;color:#111;',
    em: 'font-style:italic;color:#555;',
    code: `font-family:${MONO};font-size:13px;background:#f3f3f3;color:#333;padding:2px 5px;border-radius:3px;`,
    link: 'color:#111;border-bottom:1px solid #ccc;',
    sup: 'color:#aaa;font-size:11px;',
    h2: (n, s) =>
      `<p style="margin:40px 0 4px;font:500 12px/1 ${MONO};color:#aaa;letter-spacing:2px;">${pad(n)}</p><h2 style="margin:0 0 18px;font-size:18px;line-height:1.5;font-weight:700;color:#111;">${s}</h2>`,
    h3: 'margin:28px 0 12px;font-size:16px;font-weight:600;color:#222;',
    quote: 'margin:0 0 22px;padding:2px 0 2px 14px;border-left:3px solid #e5e5e5;color:#888;',
    bullet: () => `<span style="color:#bbb;margin-right:8px;">—</span>`,
    li: 'margin:0 0 10px;',
    pre: 'margin:0 0 22px;padding:14px 16px;background:#f7f7f7;border-radius:6px;',
    img: 'display:block;max-width:100%;margin:0 auto;border-radius:4px;',
    figure: 'margin:0 0 24px;',
    caption: 'margin:8px 0 0;text-align:center;font-size:12px;color:#aaa;',
    table: 'width:100%;border-collapse:collapse;margin:0 0 22px;font-size:13px;',
    th: 'text-align:left;padding:8px 6px;border-bottom:1px solid #222;font-weight:600;color:#111;',
    td: 'padding:8px 6px;border-bottom:1px solid #eee;',
    hr: '<p style="margin:34px 0;text-align:center;color:#ccc;letter-spacing:8px;">···</p>',
    refsTitle: 'margin:30px 0 8px;font-size:13px;color:#aaa;',
    refs: 'margin:0 0 4px;font-size:12px;line-height:1.6;color:#aaa;word-break:break-all;',
  },
  note: {
    name: '橙记',
    section: `font-family:${BASE_FONT};font-size:15px;line-height:1.85;color:#44403c;letter-spacing:.5px;`,
    p: 'margin:0 0 20px;',
    lead: 'margin:0 0 30px;text-align:center;font-size:16px;font-weight:700;color:#1c1917;',
    strong: 'font-weight:700;color:#1c1917;background:linear-gradient(transparent 58%,#fed7aa 0);',
    em: 'font-style:italic;color:#78716c;',
    code: `font-family:${MONO};font-size:13px;background:#fff7ed;color:#c2410c;padding:2px 5px;border-radius:4px;`,
    link: 'color:#c2410c;',
    sup: 'color:#fb923c;font-size:11px;',
    h2: (_n, s) =>
      `<section style="margin:40px 0 18px;text-align:center;"><span style="display:inline-block;padding:4px 16px;background:#f97316;color:#fff;border-radius:999px;font-size:16px;font-weight:700;line-height:1.6;">${s}</span></section>`,
    h3: 'margin:26px 0 12px;font-size:16px;font-weight:700;color:#c2410c;',
    quote: 'margin:0 0 22px;padding:14px 16px;background:#fff7ed;border-radius:12px;color:#9a3412;font-size:14px;',
    bullet: () => `<span style="color:#f97316;margin-right:8px;">●</span>`,
    li: 'margin:0 0 10px;',
    pre: 'margin:0 0 22px;padding:14px 16px;background:#fafaf9;border-radius:12px;border:1px solid #f5f5f4;',
    img: 'display:block;max-width:100%;margin:0 auto;border-radius:12px;',
    figure: 'margin:0 0 24px;',
    caption: 'margin:8px 0 0;text-align:center;font-size:12px;color:#a8a29e;',
    table: 'width:100%;border-collapse:separate;border-spacing:0;margin:0 0 22px;font-size:13px;',
    th: 'text-align:left;padding:8px;background:#ffedd5;color:#9a3412;font-weight:700;',
    td: 'padding:8px;border-bottom:1px dashed #fed7aa;',
    hr: '<p style="margin:34px 0;text-align:center;color:#fdba74;letter-spacing:6px;">✦ ✦ ✦</p>',
    refsTitle: 'margin:30px 0 8px;font-size:13px;color:#a8a29e;font-weight:700;',
    refs: 'margin:0 0 4px;font-size:12px;line-height:1.6;color:#a8a29e;word-break:break-all;',
  },
  ink: {
    name: '墨绿',
    section: `font-family:${BASE_FONT};font-size:15px;line-height:1.85;color:#3a3f3d;letter-spacing:.5px;`,
    p: 'margin:0 0 20px;',
    lead: 'margin:0 0 28px;padding-left:12px;border-left:3px solid #0f766e;font-size:16px;font-weight:700;color:#0f2e2a;',
    strong: 'font-weight:700;color:#0f766e;',
    em: 'font-style:italic;color:#5f716d;',
    code: `font-family:${MONO};font-size:13px;background:#f0fdfa;color:#0f766e;padding:2px 5px;border-radius:3px;`,
    link: 'color:#0f766e;border-bottom:1px solid #a7d3ca;',
    sup: 'color:#7fb3a8;font-size:11px;',
    h2: (n, s) =>
      `<h2 style="margin:38px 0 16px;padding-bottom:8px;border-bottom:1px solid #cfe5e0;font-size:18px;line-height:1.5;font-weight:700;color:#0f2e2a;"><span style="display:inline-block;width:24px;height:24px;line-height:24px;text-align:center;border-radius:50%;background:#0f766e;color:#fff;font-size:13px;margin-right:10px;vertical-align:2px;">${n}</span>${s}</h2>`,
    h3: 'margin:26px 0 12px;font-size:16px;font-weight:700;color:#134e4a;',
    quote: 'margin:0 0 22px;padding:12px 14px;background:#f0fdf9;border-radius:4px;color:#3f6b63;font-size:14px;',
    bullet: () => `<span style="color:#0f766e;margin-right:8px;">▸</span>`,
    li: 'margin:0 0 10px;',
    pre: 'margin:0 0 22px;padding:14px 16px;background:#f6faf9;border-radius:6px;border:1px solid #e3efec;',
    img: 'display:block;max-width:100%;margin:0 auto;border-radius:6px;',
    figure: 'margin:0 0 24px;',
    caption: 'margin:8px 0 0;text-align:center;font-size:12px;color:#94a3a0;',
    table: 'width:100%;border-collapse:collapse;margin:0 0 22px;font-size:13px;',
    th: 'text-align:left;padding:8px 6px;border-bottom:2px solid #0f766e;color:#0f2e2a;font-weight:700;',
    td: 'padding:8px 6px;border-bottom:1px solid #e3efec;',
    hr: '<p style="margin:32px auto;width:40px;border-top:2px solid #0f766e;"></p>',
    refsTitle: 'margin:30px 0 8px;font-size:13px;color:#94a3a0;font-weight:700;',
    refs: 'margin:0 0 4px;font-size:12px;line-height:1.6;color:#94a3a0;word-break:break-all;',
  },
}
