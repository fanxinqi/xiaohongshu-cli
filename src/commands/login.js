'use strict';

const chalk = require('chalk');
const prompts = require('prompts');
const config = require('../config');
const { XiaohongshuClient } = require('../api');
const { getCookiesForDomain } = require('../chrome-cookie');
const { loginWithBrowser } = require('../puppeteer-login');

function normalizeCookie(raw) {
  if (!raw) return '';
  let s = String(raw).trim();
  s = s.replace(/^\s*cookie\s*:\s*/i, '');
  s = s.replace(/[\r\n]+/g, ' ');
  s = s.replace(/\s{2,}/g, ' ');
  s = s.replace(/;+\s*$/g, '');
  return s.trim();
}

function parseCookieKeys(cookie) {
  const out = {};
  for (const part of cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function summarizeCookie(cookie) {
  const keys = Object.keys(parseCookieKeys(cookie));
  const keyHints = ['a1', 'web_session', 'webId', 'gid', 'customerClientId'];
  const present = keyHints.filter((k) => keys.includes(k));
  return { total: keys.length, keyPresent: present };
}

async function tryChrome({ profile }) {
  const { cookies, cookieString } = getCookiesForDomain('xiaohongshu.com', { profile });
  if (!cookies.length) {
    throw new Error(
      '本地 Chrome 未找到 xiaohongshu.com 的 Cookie。请先用 Chrome 登录 https://www.xiaohongshu.com/ 再试。',
    );
  }
  return cookieString;
}

async function promptPaste() {
  console.log(chalk.gray('从浏览器复制 Cookie：'));
  console.log(chalk.gray('  1) 打开 https://www.xiaohongshu.com/ 并登录'));
  console.log(chalk.gray('  2) 开发者工具 → Network → 刷新 → 任选 xiaohongshu.com 请求'));
  console.log(chalk.gray('  3) Request Headers 里找到 Cookie，整行复制粘贴到这里\n'));
  const resp = await prompts({
    type: 'password',
    name: 'cookie',
    message: '粘贴 Cookie',
    validate: (v) => (v && v.length > 20 ? true : 'Cookie 过短，请确认'),
  });
  return resp.cookie;
}

async function run(opts) {
  const profileName = opts.profile || 'default';

  let source = 'chrome';
  if (opts.cookie) source = 'explicit';
  else if (opts.browser) source = 'browser';
  else if (opts.manual) source = 'manual';
  else if (opts.fromChrome) source = 'chrome-only';

  let cookie;

  if (source === 'explicit') {
    cookie = opts.cookie;
  } else if (source === 'manual') {
    cookie = await promptPaste();
  } else if (source === 'browser') {
    const useChromeCookies = !opts.browserScan;
    if (useChromeCookies) {
      console.log(chalk.gray('启动 Puppeteer 浏览器并复用本地 Chrome 登录态...'));
    } else {
      console.log(chalk.gray('启动 Puppeteer 浏览器窗口，请在其中完成登录...'));
    }
    const timeoutMs = opts.browserTimeout ? Number(opts.browserTimeout) * 1000 : undefined;
    cookie = await loginWithBrowser({
      executablePath: opts.chromePath,
      timeout: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : undefined,
      freshProfile: !!opts.freshProfile,
      useChromeCookies,
      chromeProfile: opts.chromeProfile,
      onProgress: (msg) => console.log(chalk.gray('  ' + msg)),
    });
    console.log(chalk.green('✔ 浏览器登录完成，已提取 Cookie'));
  } else {
    try {
      console.log(chalk.gray('正在从 Chrome 读取 Cookie（可能会弹出 Keychain 授权框）...'));
      cookie = await tryChrome({ profile: opts.chromeProfile });
      console.log(chalk.green('✔ 已从 Chrome 读取到 Cookie'));
    } catch (err) {
      if (source === 'chrome-only') {
        console.error(chalk.red('从 Chrome 读取失败：' + err.message));
        process.exit(1);
      }
      console.warn(chalk.yellow('⚠ 自动读取 Chrome 失败，改为手动粘贴模式：'));
      console.warn(chalk.gray('  ' + err.message.split('\n')[0]));
      console.log('');
      cookie = await promptPaste();
    }
  }

  cookie = normalizeCookie(cookie);
  if (!cookie) {
    console.error(chalk.red('未获得 Cookie，已取消。'));
    process.exit(1);
  }

  const summary = summarizeCookie(cookie);
  const missing = ['a1', 'web_session'].filter((k) => !summary.keyPresent.includes(k));
  if (missing.length) {
    console.warn(chalk.yellow(`⚠ 未检测到关键字段 [${missing.join(', ')}]，可能会登录失败。继续尝试...`));
  } else {
    console.log(chalk.gray(`  识别到 ${summary.total} 个 cookie 字段（含 ${summary.keyPresent.join(', ')}）`));
  }

  let userInfo;
  const client = new XiaohongshuClient({ cookie });
  try {
    console.log(chalk.gray('正在启动无头浏览器校验 Cookie（首次可能需要几秒）...'));
    userInfo = await client.whoami();
  } catch (err) {
    console.error(chalk.red('Cookie 校验失败：' + err.message));
    console.error(chalk.gray('常见原因：Cookie 过期 / 缺 web_session / 复制不完整'));
    process.exit(1);
  } finally {
    await client.close();
  }

  if (!userInfo || (!userInfo.nickname && !userInfo.red_id)) {
    console.error(chalk.red('Cookie 校验失败：返回内容不含用户信息'));
    console.error(JSON.stringify(userInfo, null, 2));
    process.exit(1);
  }

  // 用 red_id 作为 user_id 的后备
  const userId = userInfo.user_id || userInfo.red_id || '';
  config.setProfile(profileName, {
    cookie,
    user_id: userId,
    nickname: userInfo.nickname || '',
    red_id: userInfo.red_id || '',
    source,
  });
  const cfg = config.read();
  cfg.current = profileName;
  config.write(cfg);

  const label = userInfo.nickname;
  const idLabel = userId || userInfo.red_id;
  console.log(
    chalk.green(
      `✔ 登录成功：${label ? `${label}（${idLabel}）` : idLabel}，已保存到 profile "${profileName}"`,
    ),
  );
  console.log(chalk.gray(`配置文件：${config.CONFIG_FILE}`));
}

module.exports = { run };
