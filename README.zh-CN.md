# tech-article-writing

[English](README.md) | 简体中文

一个给 AI 编程助手（Claude Code、Codex 等）用的技能：在静态博客仓库里写技术文章、审校、改写和润色旧文（去 AI 味）、给内容分流，并把博客文章改写成微信公众号版本，在本地工作台里预览、检查并发送到草稿箱。

适用于 Astro、Hugo、Hexo、VitePress 等任意静态博客。项目相关的规则由技能在第一次使用时生成到博客仓库的 `.tech-writing/` 目录里，技能本身不绑定任何博客。

## 目录

| 路径 | 内容 |
| --- | --- |
| `SKILL.md` | 技能入口：工作模式、红线、内容分流、执行流程 |
| `references/` | 默认写作风格、润色规则、项目档案模板、公众号同步规则 |
| `scripts/` | 公众号工作台、单文件预览与润色对比页（Node.js） |
| `third_party/` | 改编内容的来源与许可证 |
| `.env.example` | 公众号凭据模板 |

## 安装

需要 Node.js 18.17 或更高版本。

```bash
git clone https://github.com/Olsondy/tech-article-writing.git tech-article-writing
cd tech-article-writing && npm install
```

把这个目录放进（或链接到）你的 AI 助手的技能目录，例如 `~/.claude/skills/tech-article-writing`，或博客项目内的 `.claude/skills/`、`.agents/skills/`。更新时拉取最新代码，再执行一次 `npm install`。

## 第一次使用

在博客仓库里让 AI 助手使用这个技能，它会先扫描仓库并生成 `.tech-writing/profile.md`（项目档案），交给你确认。想保留个人写作口味时，可以让它从你满意的 2–3 篇文章里提炼出 `.tech-writing/style.md`。

## 配置公众号（可选）

只有发送到草稿箱才需要配置；写作、改写、预览和复制都不需要。

凭据存放在用户主目录的 `~/.config/tech-article-writing/.env`，不在本仓库，也不在博客仓库里。每台电脑配置一次，所有博客项目共用。两种方式任选：

- **在工作台里填写**：点顶部「微信接口 → 配置」，填入 AppID 和 AppSecret。文件会自动创建，并立即测试。
- **从模板复制**：在本目录执行下面的命令，然后编辑复制出来的文件，填入两个值。

  ```bash
  mkdir -p ~/.config/tech-article-writing
  cp -n .env.example ~/.config/tech-article-writing/.env
  chmod 600 ~/.config/tech-article-writing/.env
  ```

不要直接在 `.env.example` 里填写真实凭据。

AppID、AppSecret 的获取方式，IP 白名单，以及多个公众号的配置，见 [`references/wechat.md`](references/wechat.md)。

## 许可证

[MIT](LICENSE)。润色规则改编自 [qu-ai-wei](https://github.com/LifelongLazyLearner/qu-ai-wei)（MIT，© 2026 @LifelongLazyLearner），详见 [`third_party/qu-ai-wei`](third_party/qu-ai-wei/README.md)。
