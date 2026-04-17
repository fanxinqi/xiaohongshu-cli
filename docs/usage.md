# xiaohongshu-cli 使用文档

> 本文档面向人类用户和 AI 助手，包含所有命令的完整参数说明、使用示例和技术细节。

---

## 目录

- [安装](#安装)
- [快速开始](#快速开始)
- [命令参考](#命令参考)
  - [login — 登录](#login--登录)
  - [logout — 登出](#logout--登出)
  - [whoami — 当前用户](#whoami--当前用户)
  - [feed — 推荐流](#feed--推荐流)
  - [search — 搜索笔记](#search--搜索笔记)
  - [note — 笔记详情](#note--笔记详情)
  - [user — 用户主页](#user--用户主页)
  - [publish — 发布笔记](#publish--发布笔记)
  - [config — 配置管理](#config--配置管理)
- [配置文件](#配置文件)
- [环境变量](#环境变量)
- [架构说明](#架构说明)
- [常见问题](#常见问题)

---

## 安装

```bash
git clone https://github.com/fanxinqi/xiaohongshu-cli.git
cd xiaohongshu-cli
npm install
npm link          # 全局安装 xhs / xiaohongshu 命令
```

**系统要求**：
- Node.js >= 16
- Google Chrome 浏览器（用于签名生成和 Cookie 读取）
- macOS（Chrome Cookie 自动读取仅支持 macOS；其他平台请用 `--manual` 或 `--browser`）

---

## 快速开始

```bash
# 1. 登录（自动从 Chrome 读取 Cookie）
xhs login

# 2. 查看当前用户
xhs whoami

# 3. 浏览首页推荐
xhs feed

# 4. 搜索笔记
xhs search "美食"

# 5. 查看某篇笔记
xhs note 69de0672000000001a028ada

# 6. 发布笔记
xhs publish ./photo.jpg -t "标题" -d "正文内容"
```

---

## 命令参考

### 全局选项

所有命令均支持：

| 选项 | 说明 |
|------|------|
| `-p, --profile <name>` | 使用指定 profile（默认取 config 中的 current） |
| `-V, --version` | 显示版本号 |
| `-h, --help` | 显示帮助信息 |

---

### login — 登录

```
xhs login [options]
```

从本地 Chrome 读取 Cookie 或通过其他方式登录小红书，保存到本地配置。

#### 选项

| 选项 | 说明 | 默认值 |
|------|------|--------|
| `--cookie <string>` | 直接传入 Cookie 字符串，跳过所有自动读取 | — |
| `--from-chrome` | 仅从 Chrome 读取，失败不回退手动粘贴 | — |
| `--manual` | 直接进入手动粘贴模式 | — |
| `--browser` | 启动 Puppeteer 浏览器登录，默认复用 Chrome 登录态 | — |
| `--browser-scan` | `--browser` 模式下强制走扫码/验证码，不复用 Cookie | — |
| `--chrome-path <path>` | 自定义 Chrome 可执行文件路径 | 自动检测 |
| `--browser-timeout <seconds>` | 浏览器登录等待超时 | 300 |
| `--fresh-profile` | 丢弃已保存的浏览器 profile，强制全新登录 | — |
| `--chrome-profile <name>` | Chrome profile 目录名（如 Default、Profile 1） | Default |
| `--profile <name>` | 保存到哪个 xhs profile | default |

#### 登录方式优先级

1. `--cookie` → 直接使用传入的 Cookie
2. `--browser` → 启动 Puppeteer 浏览器
3. `--manual` → 提示手动粘贴
4. 默认 → 尝试 Chrome 自动读取，失败回退手动粘贴

#### 示例

```bash
# 最常用：自动从 Chrome 读取
xhs login

# 手动粘贴（从浏览器开发者工具复制 Cookie）
xhs login --manual

# 启动浏览器扫码登录
xhs login --browser --browser-scan

# 直接传入 Cookie
xhs login --cookie "a1=xxx; web_session=yyy"

# 保存到名为 "work" 的 profile
xhs login --profile work
```

#### Cookie 关键字段

登录时会检查以下字段是否存在：

| 字段 | 必要性 | 说明 |
|------|--------|------|
| `a1` | 推荐 | 设备标识 |
| `web_session` | **必需** | 会话令牌 |
| `webId` | 可选 | 浏览器 ID |
| `gid` | 可选 | 分析 ID |
| `customerClientId` | 可选 | 客户端 ID |

校验逻辑：至少需要 `web_session` 或 `a1` 之一。

---

### logout — 登出

```
xhs logout [options]
```

| 选项 | 说明 |
|------|------|
| `--profile <name>` | 指定要清除的 profile |

```bash
xhs logout                # 清除当前 profile
xhs logout --profile work # 清除指定 profile
```

---

### whoami — 当前用户

```
xhs whoami [options]
```

| 选项 | 说明 |
|------|------|
| `--list` | 列出所有已登录的 profile（表格） |
| `--json` | JSON 格式输出 |

#### 输出字段

| 字段 | 说明 |
|------|------|
| `user_id` | 用户 ID（24 位十六进制） |
| `nickname` | 昵称 |
| `red_id` | 小红书号 |
| `desc` | 个人简介 |

```bash
xhs whoami               # 显示当前用户
xhs whoami --list         # 列出所有 profile
xhs whoami --json         # JSON 输出
```

---

### feed — 推荐流

```
xhs feed [options]
```

浏览首页推荐笔记列表。

| 选项 | 说明 | 默认值 |
|------|------|--------|
| `--num <n>` | 加载条数 | 20 |
| `--category <cat>` | 推荐分类 | homefeed_recommend |
| `--json` | JSON 输出 | — |

#### 输出表格列

| 列 | 说明 |
|-----|------|
| `#` | 序号 |
| `标题` | 笔记标题（截断 28 字符） |
| `作者` | 作者昵称（截断 12 字符） |
| `点赞` | 点赞数 |
| `类型` | 图文 / 视频 |
| `note_id` | 笔记 ID（可用于 `xhs note` 命令） |

```bash
xhs feed                 # 默认 20 条
xhs feed --num 5         # 只看 5 条
xhs feed --json          # 机器可读 JSON
```

---

### search — 搜索笔记

```
xhs search <keyword> [options]
```

| 参数 | 说明 |
|------|------|
| `<keyword>` | 搜索关键词（必填） |

| 选项 | 说明 | 默认值 | 可选值 |
|------|------|--------|--------|
| `--page <n>` | 页码 | 1 | — |
| `--page-size <n>` | 每页数量 | 20 | — |
| `--sort <type>` | 排序方式 | general | `general`（综合）、`hot`（热门）、`new`（最新） |
| `--type <n>` | 笔记类型 | 0 | `0`（全部）、`1`（视频）、`2`（图文） |
| `--json` | JSON 输出 | — | — |

```bash
xhs search "美食"                     # 综合搜索
xhs search "旅行" --sort hot          # 热门优先
xhs search "穿搭" --sort new          # 最新优先
xhs search "健身" --type 1            # 只搜视频
xhs search "摄影" --page 2            # 第 2 页
xhs search "美妆" --json              # JSON 输出
```

---

### note — 笔记详情

```
xhs note <id> [options]
```

| 参数 | 说明 |
|------|------|
| `<id>` | 笔记 ID（24 位 hex）或完整 URL |

支持的 URL 格式：
- `https://www.xiaohongshu.com/explore/69de0672000000001a028ada`
- `https://www.xiaohongshu.com/discovery/item/69de0672000000001a028ada`

| 选项 | 说明 |
|------|------|
| `--comments` | 同时加载热门评论（前 10 条） |
| `--json` | JSON 输出 |

#### 输出内容

- 标题、作者、类型、发布/更新时间
- 互动数据（点赞、收藏、评论、分享）
- 正文内容
- 标签列表
- 图片 URL 列表
- 视频 URL（视频笔记）
- 评论（可选）

```bash
xhs note 69de0672000000001a028ada
xhs note https://www.xiaohongshu.com/explore/69de0672000000001a028ada
xhs note 69de0672000000001a028ada --comments
xhs note 69de0672000000001a028ada --json
```

---

### user — 用户主页

```
xhs user <id> [options]
```

| 参数 | 说明 |
|------|------|
| `<id>` | 用户 ID（24 位 hex）或主页 URL |

支持的 URL 格式：
- `https://www.xiaohongshu.com/user/profile/5a1234567890abcdef012345`

| 选项 | 说明 | 默认值 |
|------|------|--------|
| `--notes` | 同时加载笔记列表 | — |
| `--num <n>` | 笔记数量 | 10 |
| `--json` | JSON 输出 | — |

#### 输出内容

- 昵称、小红书号、性别、IP 属地、简介
- 关注数、粉丝数、获赞与收藏数
- 笔记列表（可选）

```bash
xhs user 5a1234567890abcdef012345
xhs user https://www.xiaohongshu.com/user/profile/5a1234567890abcdef012345
xhs user 5a1234567890abcdef012345 --notes
xhs user 5a1234567890abcdef012345 --notes --num 20
xhs user 5a1234567890abcdef012345 --json
```

---

### publish — 发布笔记

```
xhs publish <images...> [options]
```

通过自动化创作者中心发布图文笔记。**会打开可见浏览器窗口**，用户可观察操作过程。

| 参数 | 说明 |
|------|------|
| `<images...>` | 图片路径（支持多个文件或目录） |

| 选项 | 说明 |
|------|------|
| `-t, --title <text>` | 笔记标题（**必填**） |
| `-d, --desc <text>` | 笔记正文（**必填**） |
| `--description <text>` | 同 `--desc` |
| `-y, --yes` | 跳过发布前确认 |
| `-n, --dry-run` | 仅预览内容，不实际发布 |

#### 图片要求

| 约束 | 值 |
|------|-----|
| 支持格式 | `.jpg` `.jpeg` `.png` `.webp` `.heic` `.heif` |
| 最少数量 | 1 张 |
| 最多数量 | 18 张 |
| 目录传入 | 自动扫描目录下所有支持格式的图片，按文件名排序 |

#### 发布流程

1. 启动可见 Chrome 浏览器（独立 profile：`~/.xiaohongshu-cli/chrome-publish`）
2. 导航到 `creator.xiaohongshu.com/publish/publish`
3. 通过 `input[type="file"]` 上传图片
4. 等待缩略图出现（确认上传完成）
5. 填写标题（尝试 DOM 注入，兜底键盘输入）
6. 填写正文（尝试 contentEditable 注入，兜底键盘输入）
7. 点击"发布"按钮
8. 等待结果（页面跳转到成功页 / 出现"发布成功"文字 / 超时 60 秒）

#### 示例

```bash
# 基本用法
xhs publish ./photo.jpg -t "我的第一篇笔记" -d "Hello 小红书！"

# 多张图片
xhs publish img1.jpg img2.jpg img3.jpg -t "旅行日记" -d "记录美好瞬间"

# 传入目录
xhs publish ./photos/ -t "周末随拍" -d "阳光真好"

# 预览（不实际发布）
xhs publish ./photo.jpg -t "测试" -d "内容" --dry-run

# 跳过确认直接发布
xhs publish ./photo.jpg -t "标题" -d "正文" -y
```

---

### config — 配置管理

#### config show

```bash
xhs config show
```

显示当前配置，Cookie 字段会脱敏显示（如 `"a1=abc123…(1050 chars)"`）。

#### config use

```bash
xhs config use <profile>
```

切换当前活动的 profile。

---

## 配置文件

### 路径

```
~/.xiaohongshu-cli/config.json
```

文件权限：`0600`（仅当前用户可读写）

### 结构

```jsonc
{
  "current": "default",           // 当前活动 profile 名称
  "profiles": {
    "default": {
      "cookie": "a1=...; web_session=...",  // 完整 Cookie 字符串
      "user_id": "606678620000000001004508", // 用户 ID
      "nickname": "范先生",                   // 昵称
      "red_id": "2655431728",                // 小红书号
      "source": "chrome",                    // 登录来源
      "updated_at": "2026-04-16T10:23:46.250Z"
    }
  },
  "defaults": {}                  // 预留
}
```

#### source 字段可能的值

| 值 | 含义 |
|-----|------|
| `chrome` | 从本地 Chrome 自动读取 |
| `browser` | 通过 Puppeteer 浏览器登录 |
| `manual` | 手动粘贴 |
| `explicit` | 通过 `--cookie` 参数传入 |
| `chrome-only` | 仅 Chrome 读取（`--from-chrome`） |

### 数据目录

```
~/.xiaohongshu-cli/
├── config.json          # 配置文件（0600）
├── chrome-profile/      # headless 浏览器 profile
└── chrome-publish/      # 发布专用浏览器 profile
```

---

## 环境变量

| 变量 | 说明 | 示例 |
|------|------|------|
| `XHS_DEBUG` | 设置任意值启用调试模式，打印完整错误堆栈 | `XHS_DEBUG=1 xhs whoami` |
| `CHROME_PATH` | 自定义 Chrome 可执行文件路径 | `CHROME_PATH=/usr/bin/chromium xhs login` |

---

## 架构说明

### API 请求策略

```
┌────────────────────────────────────────────────────────────┐
│                    XiaohongshuClient                       │
├────────────┬───────────────────────────────────────────────┤
│ GET 请求    │ _sign(path) → X-s/X-t 签名头                │
│            │ → axios GET（Node.js 侧，绕过 CORS）         │
├────────────┼───────────────────────────────────────────────┤
│ 页面数据    │ Puppeteer 导航到目标 URL                      │
│            │ → 从 __INITIAL_STATE__ 或 DOM 提取数据        │
├────────────┼───────────────────────────────────────────────┤
│ 发布笔记    │ 可见浏览器 → 自动化创作者中心表单              │
│            │ → 上传图片 → 填写表单 → 点击发布               │
└────────────┴───────────────────────────────────────────────┘
```

### 签名机制

小红书前端在页面加载时注入签名函数 `window._webmsxyw`。本工具在 headless Chrome 中加载 `xiaohongshu.com/explore`，等待该函数就绪后，每次 API 请求前调用它生成签名头。

```
_sign(apiPath, body?)
  → page.evaluate(() => window._webmsxyw(path, body))
  → 返回 { 'X-s': 'XYW_...', 'X-t': '1776333898687' }
```

### 方法与端点映射

| 方法 | 模式 | 端点/URL |
|------|------|----------|
| `selfInfo()` | 签名 GET | `edith.xiaohongshu.com/api/sns/web/v1/user/selfinfo` |
| `userNotes()` | 签名 GET | `edith.xiaohongshu.com/api/sns/web/v1/user_posted` |
| `noteComments()` | 签名 GET | `edith.xiaohongshu.com/api/sns/web/v2/comment/page` |
| `noteDetail()` | 页面导航 | `www.xiaohongshu.com/explore/{noteId}` |
| `userInfo()` | 页面导航 | `www.xiaohongshu.com/user/profile/{userId}` |
| `searchNotes()` | 页面导航 | `www.xiaohongshu.com/search_result?keyword=...` |
| `homeFeed()` | 页面导航 | `www.xiaohongshu.com/explore` |
| `publishNote()` | 可见浏览器 | `creator.xiaohongshu.com/publish/publish` |

---

## 常见问题

### Q: 登录失败 "Cookie 校验失败"

**原因**：Cookie 已过期或关键字段缺失。

**解决**：
1. 先在 Chrome 中打开 `xiaohongshu.com` 并登录
2. 重新运行 `xhs login`
3. 或用 `xhs login --manual` 从开发者工具手动复制 Cookie

### Q: 命令很慢（每次要等几秒）

**原因**：首次调用需启动 headless Chrome 并加载签名函数。

**说明**：同一次命令内多个 API 调用会复用同一个浏览器实例，只有第一次慢。

### Q: "未找到本地 Chrome"

**解决**：
1. 安装 Google Chrome
2. 或设置环境变量：`export CHROME_PATH=/path/to/chrome`

### Q: 发布笔记超时

**可能原因**：
- 账号有安全限制（"该账号疑似存在风险"）
- 网络不稳定，图片上传未完成
- 创作者中心页面结构更新

**解决**：发布时会打开可见浏览器窗口，可直接在窗口中手动操作完成发布。

### Q: macOS 以外的系统如何登录

Chrome Cookie 自动读取仅支持 macOS。其他系统请使用：
```bash
xhs login --manual      # 手动粘贴
xhs login --browser     # 浏览器扫码登录
```

### Q: 如何同时管理多个账号

```bash
xhs login --profile account1    # 登录到 account1
xhs login --profile account2    # 登录到 account2
xhs whoami --list                # 查看所有账号
xhs config use account2          # 切换到 account2
xhs -p account1 feed             # 临时使用 account1
```

---

## AI 集成指南

### 结构化调用

所有命令支持 `--json` 输出（除 login/logout/publish/config），返回标准 JSON 便于程序解析。

### 典型 AI 工作流

```bash
# 1. 检查登录状态
xhs whoami --json

# 2. 搜索并解析结果
xhs search "关键词" --json | jq '.items[].note_card.display_title'

# 3. 获取笔记详情
xhs note <id> --json | jq '{title: .display_title, desc: .desc, likes: .interact_info.liked_count}'

# 4. 批量发布
xhs publish ./generated-image.png -t "AI 生成内容" -d "由 AI 助手创作" -y
```

### 返回值结构

**feed / search 的 items**：
```jsonc
{
  "id": "69de0672000000001a028ada",    // note_id
  "note_card": {
    "display_title": "笔记标题",
    "type": "normal",                   // "normal" 或 "video"
    "user": { "nickname": "作者名" },
    "interact_info": { "liked_count": "119" }
  }
}
```

**note 详情**：
```jsonc
{
  "noteId": "69de0672000000001a028ada",
  "title": "笔记标题",
  "display_title": "笔记标题",
  "desc": "笔记正文...",
  "type": "normal",
  "user": { "nickname": "作者", "user_id": "..." },
  "interact_info": {
    "liked_count": "119",
    "collected_count": "45",
    "comment_count": "12",
    "share_count": "8"
  },
  "tag_list": [{ "name": "标签名" }],
  "image_list": [{ "url": "https://..." }],
  "video": null
}
```

**publish 结果**：
```jsonc
{
  "success": true,
  "noteId": "69de0672000000001a028ada",  // 可能为空
  "url": "https://creator.xiaohongshu.com/...",
  "_warning": "可选警告信息"
}
```
