# xiaohongshu-cli

小红书（xiaohongshu.com）命令行工具：复用浏览器 Cookie 自动登录，浏览笔记、搜索、查看用户主页。

> 灵感来自 [xueqiu-cli](https://github.com/fanxinqi/xueqiu-cli)，采用相同的 Cookie 复用 + Puppeteer 架构。

## 特性

- **自动登录**：从本地 Chrome 读取并解密 Cookie（macOS），无需手动复制粘贴
- **多种登录方式**：Chrome 自动读取 / Puppeteer 浏览器 / 手动粘贴
- **多 Profile 支持**：可同时保存多个账号，随时切换
- **浏览推荐流**：查看首页推荐笔记列表
- **搜索笔记**：按关键词搜索，支持排序和类型筛选
- **查看笔记详情**：支持笔记 ID 或 URL，展示正文、互动数据、图片、标签
- **查看用户主页**：支持用户 ID 或 URL，展示个人信息和笔记列表
- **安全存储**：Cookie 配置文件权限设为 `0600`，仅当前用户可读

## 安装

```bash
git clone https://github.com/fanxinqi/xiaohongshu-cli.git
cd xiaohongshu-cli
npm install
npm link    # 可选：全局安装 xhs 命令
```

### 依赖

- Node.js >= 16
- Google Chrome（用于签名生成和 Cookie 读取）
- puppeteer-core（可选依赖，自动安装）

## 使用

### 登录

```bash
# 默认方式：自动从本地 Chrome 读取 Cookie（macOS）
xhs login

# 手动粘贴 Cookie
xhs login --manual

# 使用 Puppeteer 浏览器登录（跨平台）
xhs login --browser

# 直接传入 Cookie 字符串
xhs login --cookie "a1=xxx; web_session=yyy; ..."
```

### 查看当前用户

```bash
xhs whoami              # 显示当前登录用户
xhs whoami --list       # 列出所有已登录的 profile
xhs whoami --json       # JSON 输出
```

### 浏览推荐流

```bash
xhs feed                # 加载首页推荐笔记
xhs feed --num 10       # 指定加载条数
xhs feed --json         # JSON 输出
```

### 发布笔记

```bash
# 发布图文笔记（会打开可见浏览器，自动填写并发布）
xhs publish ./photo.jpg -t "笔记标题" -d "笔记正文内容"

# 多张图片
xhs publish img1.jpg img2.jpg img3.jpg -t "我的旅行" -d "记录美好瞬间"

# 传入目录（自动扫描目录下所有图片）
xhs publish ./photos/ -t "相册" -d "今日随拍"

# 预览模式（不实际发布）
xhs publish ./photo.jpg -t "测试" -d "仅预览" --dry-run

# 跳过确认
xhs publish ./photo.jpg -t "标题" -d "正文" -y
```

> 发布笔记使用可见浏览器模式（非 headless），自动化创作者中心的发布流程。你可以看到浏览器中的操作过程，必要时手动干预。

### 搜索笔记

```bash
xhs search "美食"                   # 综合搜索
xhs search "旅行" --sort hot        # 按热门排序
xhs search "穿搭" --sort new        # 按最新排序
xhs search "健身" --type 1          # 只搜视频
xhs search "摄影" --page 2          # 翻页
xhs search "美妆" --json            # JSON 输出
```

### 查看笔记详情

```bash
# 使用笔记 ID
xhs note 69de0672000000001a028ada

# 使用完整 URL
xhs note https://www.xiaohongshu.com/explore/69de0672000000001a028ada

# 同时加载评论
xhs note <id> --comments

# JSON 输出
xhs note <id> --json
```

### 查看用户主页

```bash
# 使用用户 ID
xhs user 5a1234567890abcdef012345

# 使用主页 URL
xhs user https://www.xiaohongshu.com/user/profile/5a1234567890abcdef012345

# 同时加载笔记列表
xhs user <id> --notes

# JSON 输出
xhs user <id> --json
```

### 配置管理

```bash
xhs config show         # 显示配置（Cookie 已脱敏）
xhs config use <name>   # 切换 profile
```

### 登出

```bash
xhs logout              # 清除当前 profile 的 Cookie
```

## 技术架构

```
xiaohongshu-cli/
├── bin/xhs.js              # CLI 入口
├── src/
│   ├── cli.js              # Commander.js 命令注册
│   ├── config.js           # 配置文件管理（~/.xiaohongshu-cli/config.json）
│   ├── api.js              # API 客户端（混合模式：浏览器签名 + Node.js 请求）
│   ├── client.js           # 客户端工厂
│   ├── chrome-cookie.js    # Chrome Cookie 读取与解密（macOS）
│   ├── puppeteer-login.js  # Puppeteer 浏览器登录
│   └── commands/           # 各命令实现
│       ├── login.js
│       ├── logout.js
│       ├── whoami.js
│       ├── search.js
│       ├── note.js
│       ├── user.js
│       ├── feed.js
│       └── configCmd.js
├── package.json
└── .gitignore
```

### 签名机制

小红书 Web API 要求请求携带 `X-s` / `X-t` 签名头，由前端 JS 动态生成。本工具采用混合策略：

1. **启动 headless Chrome**，导航到小红书首页加载签名函数 `window._webmsxyw`
2. **GET 请求**：浏览器生成签名 → Node.js axios 发送（绕过 CORS）
3. **页面数据**：直接导航到目标页面，从 `__INITIAL_STATE__` 或 DOM 提取数据

## 配置文件

配置存储在 `~/.xiaohongshu-cli/config.json`，权限 `0600`：

```json
{
  "current": "default",
  "profiles": {
    "default": {
      "cookie": "a1=...; web_session=...",
      "user_id": "606678620000000001004508",
      "nickname": "范先生",
      "red_id": "2655431728",
      "source": "chrome",
      "updated_at": "2026-04-16T10:23:46.250Z"
    }
  }
}
```

## 调试

```bash
XHS_DEBUG=1 xhs whoami    # 打印详细错误堆栈
```

## License

MIT
