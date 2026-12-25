# tech-article-writing

English | [简体中文](README.zh-CN.md)

A skill for AI coding assistants (Claude Code, Codex and others) that works inside a static blog repository. It writes technical articles, reviews, rewrites and polishes old posts so the Chinese reads naturally, sorts content by where it belongs, and turns blog posts into WeChat Official Account versions that you can preview, check and send to the draft box from a local workbench.

It works with any static blog, such as Astro, Hugo, Hexo or VitePress. Project-specific rules are generated into the blog's own `.tech-writing/` directory on first use, so the skill itself is not tied to any blog. The skill's instructions and the workbench UI are in Chinese.

## Contents

| Path | Description |
| --- | --- |
| `SKILL.md` | Entry point: working modes, hard rules, content sorting, workflow |
| `references/` | Default writing style, polishing rules, project profile template, WeChat rules |
| `scripts/` | WeChat workbench, single-file preview and side-by-side polish comparison (Node.js) |
| `third_party/` | Sources and licenses of adapted material |
| `.env.example` | Template for WeChat credentials |

## Installation

Requires Node.js 18.17 or later.

```bash
git clone https://github.com/Olsondy/tech-article-writing.git tech-article-writing
cd tech-article-writing && npm install
```

Put this directory in (or link it from) your assistant's skills directory, for example `~/.claude/skills/tech-article-writing`, or `.claude/skills/` or `.agents/skills/` inside a blog project. To update, pull the latest code and run `npm install` again.

## First use

Ask your assistant to use this skill in a blog repository. It scans the repository, generates `.tech-writing/profile.md` (the project profile) and asks you to confirm it. To keep your own writing style, have it extract `.tech-writing/style.md` from two or three articles you are happy with.

## WeChat credentials (optional)

Credentials are only needed to send articles to the draft box. Writing, rewriting, previewing and copying work without them.

They are stored in your home directory at `~/.config/tech-article-writing/.env`, outside both this repository and your blog. Set them up once per computer and every blog project uses them. Choose either way:

- **In the workbench**: click 「微信接口 → 配置」 at the top and enter the AppID and AppSecret. The file is created for you and the credentials are tested right away.
- **From the template**: run these commands in this directory, then edit the copied file and fill in both values.

  ```bash
  mkdir -p ~/.config/tech-article-writing
  cp -n .env.example ~/.config/tech-article-writing/.env
  chmod 600 ~/.config/tech-article-writing/.env
  ```

Do not put real credentials in `.env.example` itself.

For how to get the AppID and AppSecret, the IP whitelist, and using more than one account, see [`references/wechat.md`](references/wechat.md) (Chinese).

## License

[MIT](LICENSE). The polishing rules are adapted from [qu-ai-wei](https://github.com/LifelongLazyLearner/qu-ai-wei) (MIT, © 2026 @LifelongLazyLearner); see [`third_party/qu-ai-wei`](third_party/qu-ai-wei/README.md).
