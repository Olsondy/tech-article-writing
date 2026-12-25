# 项目档案

项目档案放在 `<项目根>/.tech-writing/profile.md`，记录这个博客仓库特有的事实，供 Agent 写作和改写时遵守，也供脚本读取署名等配置。它应当随仓库提交。

## 生成步骤（第一次在项目中使用时）

1. **识别框架**：看 `package.json`、`astro.config.*`、`hugo.toml` / `config.*`、`_config.yml`、`.vitepress/` 等，确定博客框架和包管理器。
2. **找内容集合**：找出文章所在目录，以及每个集合对应的线上 URL 规则（文件路径如何映射成 URL）。区分正式文章、短笔记等公开集合。
3. **找 front-matter 权威源**：schema 定义文件（如 Astro 的 content config、Hugo 的 archetypes），列出必填字段和发布时间字段。识别草稿字段（如 `draft: true`）。
4. **找重定向方式**：Netlify `_redirects`、`vercel.json`、Hugo `aliases`、框架插件等。
5. **找检查命令**：类型检查、构建命令。
6. **确认公众号版文件不会被发布**：`_wechat.md` 放在文章目录里，必须确认框架会排除它。例如：
   - Astro content collections：glob 模式排除 `_` 开头的文件时成立；
   - 其他框架：查清楚它是否会把 `_wechat.md` 当成页面渲染。不会排除时，在档案里写明公众号版的存放位置（比如单独的、不参与构建的目录），并配置工作台扫描该目录。
7. **已有规范**：项目有 `AGENTS.md`、`CLAUDE.md`、`CONTRIBUTING.md` 等时，引用它们，不重复抄写。
8. **生成档案草稿**，把无法确认的点列出来问作者，确认后保存。

## 模板

```markdown
---
site:
  name: 站点名
  url: https://example.com          # 用于生成公众号「阅读原文」链接
wechat:
  account: 公众号名称                 # 只用于工作台预览
  author: 默认作者                    # 发草稿时的作者，≤ 8 字；单篇可在 _wechat.md 用 author 覆盖
  scanDirs:                         # 工作台扫描 _wechat.md 的目录；不写则扫描整个项目
    - src/content/blog
---

# 项目档案

## 已有规范

（列出项目内的规范文件，说明本档案只补充写作相关内容。）

## 内容集合与 URL

| 集合 | 目录 | URL 规则 | 说明 |
| --- | --- | --- | --- |

- 带图片的文章怎么组织（如 `<slug>/index.md` + 同目录图片）。
- 草稿怎么标记，草稿是否会出现在线上。

## Front-matter

- 权威源：（schema 文件路径）
- 必填字段、发布时间字段、分类取值、标签规则。
- 旧文中需要清理的历史字段。

## URL 变更与重定向

- 重定向写在哪、什么格式，必须保留的已有规则。

## 公众号版

- `_wechat.md` 放在哪，如何保证不被发布。
- 「阅读原文」链接格式：如 `https://example.com/post/<YYYY>/<slug>`。

## 改稿对比

- 博客自己有改稿预览或对比页时，写明启动命令和网址规则（没有就省略本节，用技能自带的 `polish-diff.mjs`）。

## 素材来源

- 文章常取材的项目，以及其中 ADR、工单、实测笔记的位置（没有就省略本节）。本机绝对路径和不公开的项目名不写在这里，写进不提交的 `.tech-writing/sources/README.md`。

## 交付检查

- 检查命令（如 `pnpm check`、`pnpm build`），以及已知的、可以忽略的存量错误。

## 其他约束

- 编辑环境（如在 Obsidian 中编辑）、不得改动的文件等。
```

`wechat` 下的字段可以在工作台「署名」面板中修改，工作台会直接写回这个文件的 front-matter，其余内容不动。
