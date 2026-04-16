'use strict';

/**
 * 使用 Puppeteer 驱动本地 Chrome 登录小红书并提取 Cookie。
 *
 * 设计：
 *   - 用 puppeteer-core，复用用户已装的 Chrome，不下载 Chromium
 *   - 用独立的 userDataDir（~/.xiaohongshu-cli/chrome-profile），不影响主 Chrome
 *   - 默认模式：从用户主 Chrome 的 Cookies 数据库文件直接克隆 → 免扫码
 *   - 兜底模式：如果 Chrome 未登录 / 克隆失败，弹窗让用户扫码
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { findCookieDb } = require('./chrome-cookie');

const PROFILE_DIR = path.join(os.homedir(), '.xiaohongshu-cli', 'chrome-profile');
const DEFAULT_LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const POLL_INTERVAL_MS = 1500;

function findLocalChrome() {
  const byPlatform = {
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ],
    linux: [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
    ],
    win32: [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
    ],
  };
  const list = byPlatform[process.platform] || [];
  for (const p of list) {
    try { if (fs.existsSync(p)) return p; } catch (_) {}
  }
  return null;
}

function loadPuppeteer() {
  try {
    return require('puppeteer-core');
  } catch (err) {
    throw new Error(
      '缺少依赖 puppeteer-core。请在项目目录执行：\n' +
        '  npm install puppeteer-core\n' +
        '或重新安装依赖：npm install',
    );
  }
}

function dedupeCookies(cookies) {
  const seen = new Map();
  for (const c of cookies) {
    if (!c || !c.name || c.value == null || c.value === '') continue;
    const prev = seen.get(c.name);
    if (!prev) {
      seen.set(c.name, c);
      continue;
    }
    const prevIsWild = prev.domain && prev.domain.startsWith('.');
    const curIsWild = c.domain && c.domain.startsWith('.');
    if (prevIsWild === curIsWild) {
      if (String(c.value).length > String(prev.value).length) seen.set(c.name, c);
    } else if (prevIsWild && !curIsWild) {
      seen.set(c.name, c);
    }
  }
  return Array.from(seen.values());
}

function cookiesToString(cookies) {
  return dedupeCookies(cookies)
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function cloneChromeCookiesInto(profileDir, opts = {}) {
  const srcCookies = findCookieDb(opts.chromeProfile);
  if (!srcCookies) {
    return { ok: false, reason: '未找到 Chrome 的 Cookies 数据库（确认已用 Chrome 登录过小红书）' };
  }

  const defaultDir = path.join(profileDir, 'Default');
  fs.mkdirSync(defaultDir, { recursive: true });

  const dstCookies = path.join(defaultDir, 'Cookies');
  try {
    fs.copyFileSync(srcCookies, dstCookies);
    for (const ext of ['-journal', '-wal', '-shm']) {
      const s = srcCookies + ext;
      if (fs.existsSync(s)) fs.copyFileSync(s, dstCookies + ext);
    }
  } catch (err) {
    return { ok: false, reason: '复制 Chrome Cookies 失败：' + err.message };
  }

  if (process.platform !== 'darwin') {
    const chromeRoot = path.dirname(path.dirname(srcCookies));
    const srcLocalState = path.join(chromeRoot, 'Local State');
    if (fs.existsSync(srcLocalState)) {
      try { fs.copyFileSync(srcLocalState, path.join(profileDir, 'Local State')); } catch (_) {}
    }
  }

  return { ok: true };
}

/**
 * 启动浏览器让用户登录小红书，返回整行 Cookie 字符串。
 */
async function loginWithBrowser(opts = {}) {
  const {
    executablePath,
    timeout = DEFAULT_LOGIN_TIMEOUT_MS,
    freshProfile = false,
    useChromeCookies = true,
    chromeProfile,
    onProgress = () => {},
  } = opts;

  const puppeteer = loadPuppeteer();

  const chromePath = executablePath || findLocalChrome();
  if (!chromePath) {
    throw new Error(
      '未找到本地 Chrome 可执行文件。\n' +
        '  · 请先安装 Google Chrome（或 Chromium / Edge）\n' +
        '  · 或通过 --chrome-path 显式指定 Chrome 可执行文件路径',
    );
  }

  if (freshProfile && fs.existsSync(PROFILE_DIR)) {
    fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(PROFILE_DIR, { recursive: true, mode: 0o700 });

  let clonedFromChrome = false;
  if (useChromeCookies) {
    const result = cloneChromeCookiesInto(PROFILE_DIR, { chromeProfile });
    if (result.ok) {
      clonedFromChrome = true;
      onProgress('已从本地 Chrome 克隆 Cookies（免扫码）');
    } else {
      onProgress(`克隆 Chrome Cookies 失败：${result.reason}（将回退到扫码登录）`);
    }
  }

  onProgress(`启动浏览器：${chromePath}`);
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: false,
    userDataDir: PROFILE_DIR,
    defaultViewport: null,
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-blink-features=AutomationControlled',
      '--window-size=1100,820',
    ],
    ignoreDefaultArgs: ['--enable-automation'],
  });

  try {
    const pages = await browser.pages();
    const page = pages[0] || (await browser.newPage());

    onProgress('打开 https://www.xiaohongshu.com/ ...');
    await page.goto('https://www.xiaohongshu.com/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});

    if (clonedFromChrome) {
      onProgress('校验登录态...');
    } else {
      onProgress('请在弹出的浏览器窗口内完成登录（支持扫码 / 手机验证码）...');
    }
    const deadline = Date.now() + timeout;
    let lastHint = 0;

    while (Date.now() < deadline) {
      if (!browser.isConnected()) {
        throw new Error('浏览器被关闭，登录取消');
      }

      // 在浏览器上下文中调用 selfinfo 接口检测登录状态
      let userInfo = null;
      try {
        userInfo = await page.evaluate(async () => {
          try {
            const r = await fetch('https://edith.xiaohongshu.com/api/sns/web/v1/user/selfinfo', {
              credentials: 'include',
              headers: { 'Accept': 'application/json' },
            });
            if (!r.ok) return null;
            const data = await r.json();
            if (data && data.success && data.data) return data.data;
            return null;
          } catch (_) { return null; }
        });
      } catch (_) {
        // 页面跳转/关闭时 evaluate 会失败，忽略
      }

      if (userInfo && userInfo.user_id) {
        onProgress(`检测到登录：${userInfo.nickname || ''}（id=${userInfo.user_id}），提取 Cookie ...`);
        await sleep(500);
        const finalCookies = await page.cookies('https://www.xiaohongshu.com');
        return cookiesToString(finalCookies);
      }

      const elapsed = timeout - (deadline - Date.now());
      if (elapsed - lastHint >= 30000) {
        lastHint = elapsed;
        const remainSec = Math.max(0, Math.round((deadline - Date.now()) / 1000));
        onProgress(`仍在等待登录...（剩余 ${remainSec}s，关闭窗口可取消）`);
      }

      await sleep(POLL_INTERVAL_MS);
    }

    throw new Error('登录超时。请在浏览器中完成登录后重试，或加大 --browser-timeout。');
  } finally {
    try { await browser.close(); } catch (_) {}
  }
}

module.exports = {
  loginWithBrowser,
  findLocalChrome,
  PROFILE_DIR,
  DEFAULT_LOGIN_TIMEOUT_MS,
};
