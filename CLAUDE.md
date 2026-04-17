# CLAUDE.md — xiaohongshu-cli

> AI 协作指南：给 Claude、Copilot 等 AI 助手的项目上下文。

## 项目定位

小红书（xiaohongshu.com）命令行工具。通过复用本地 Chrome 浏览器 Cookie 实现免密登录，提供浏览、搜索、发布笔记等功能。架构参考 [xueqiu-cli](https://github.com/fanxinqi/xueqiu-cli)。

## 技术栈

- Node.js >= 16, CommonJS (`require`)
- Commander.js CLI 框架
- Puppeteer-core 浏览器自动化（不下载 Chromium，复用本地 Chrome）
- Axios HTTP 客户端
- Chalk + cli-table3 终端输出

## 核心架构

### 签名机制

小红书 Web API 要求 `X-s` / `X-t` 签名头，由前端 JS 函数 `window._webmsxyw(path, body?)` 生成。本项目的策略：

1. **GET 请求**：headless Chrome 加载签名函数 → 调用生成签名 → Node.js axios 发送（绕过 CORS）
2. **页面数据**：Puppeteer 导航到目标页面 → 从 `__INITIAL_STATE__`（Vue SSR 数据）或 DOM 提取
3. **发布笔记**：可见浏览器模式 → 自动化创作者中心表单

### 浏览器生命周期

| 场景 | 模式 | Profile 目录 | 说明 |
|------|------|-------------|------|
| 签名 + 数据提取 | `headless: 'new'` | `~/.xiaohongshu-cli/chrome-profile` | 随 client 实例创建，`close()` 销毁 |
| 发布笔记 | `headless: false` | `~/.xiaohongshu-cli/chrome-publish` | 每次发布独立启动，finally 销毁 |
| Puppeteer 登录 | `headless: false` | `~/.xiaohongshu-cli/chrome-profile` | 登录流程专用 |

### Vue Proxy 注意事项

`__INITIAL_STATE__` 是 Vue 3 reactive Proxy 对象，`JSON.parse(JSON.stringify())` 会丢失深层属性。必须在 `page.evaluate()` 内逐字段手动拷贝。

## 目录结构

```
bin/xhs.js              # 入口
src/cli.js              # 命令注册（Commander.js）
src/api.js              # XiaohongshuClient 类（核心）
src/client.js           # 工厂：从 config profile 创建 client
src/config.js           # ~/.xiaohongshu-cli/config.json 读写
src/chrome-cookie.js    # macOS Chrome Cookie 解密
src/puppeteer-login.js  # Puppeteer 浏览器登录
src/commands/           # 各命令实现
```

## 开发约定

- 所有命令的 `run()` 函数必须在 `finally` 中调用 `client.close()`
- 环境变量 `XHS_DEBUG=1` 打印完整错误堆栈
- 环境变量 `CHROME_PATH` 可覆盖 Chrome 路径
- Cookie 配置文件权限强制 `0600`
- 错误用 `chalk.red` 输出，进度用 `chalk.gray`
