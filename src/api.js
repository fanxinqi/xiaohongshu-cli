'use strict';

/**
 * 小红书 API 客户端 — 混合模式。
 *
 * 小红书 Web API 需要 X-s / X-t / X-s-common 签名头。
 * 策略（按可靠性优先）：
 *   A. GET 请求：浏览器签名 + Node.js axios（绕 CORS）
 *   B. POST 请求 / 需要完整签名的场景：直接导航到页面，从 __INITIAL_STATE__ 提取数据
 *   C. 页面数据提取：导航到小红书网页，从 SSR 数据中读取
 */

const axios = require('axios');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PROFILE_DIR = path.join(os.homedir(), '.xiaohongshu-cli', 'chrome-profile');

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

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
  } catch (_) {
    throw new Error('缺少依赖 puppeteer-core。请执行：npm install puppeteer-core');
  }
}

class XiaohongshuClient {
  constructor({ cookie } = {}) {
    if (!cookie) throw new Error('未提供 Cookie，请先执行 `xhs login`');
    this.cookie = cookie;
    this._browser = null;
    this._page = null;
    this._ready = false;

    this.http = axios.create({
      timeout: 15000,
      validateStatus: () => true,
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Cookie': this.cookie,
        'Origin': 'https://www.xiaohongshu.com',
        'Referer': 'https://www.xiaohongshu.com/',
      },
    });
  }

  // ── 浏览器管理 ──

  async _ensureBrowser() {
    if (this._ready) return;

    const puppeteer = loadPuppeteer();
    const chromePath = process.env.CHROME_PATH || findLocalChrome();
    if (!chromePath) {
      throw new Error('未找到本地 Chrome。请安装 Google Chrome 或通过环境变量 CHROME_PATH 指定路径。');
    }

    fs.mkdirSync(PROFILE_DIR, { recursive: true, mode: 0o700 });

    this._browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: 'new',
      userDataDir: PROFILE_DIR,
      args: [
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-blink-features=AutomationControlled',
        '--disable-gpu',
        '--no-sandbox',
      ],
      ignoreDefaultArgs: ['--enable-automation'],
    });

    this._page = await this._browser.newPage();
    await this._page.setUserAgent(USER_AGENT);

    const cookies = parseCookiesToPuppeteer(this.cookie);
    if (cookies.length) await this._page.setCookie(...cookies);

    // 导航到首页加载签名函数
    await this._page.goto('https://www.xiaohongshu.com/explore', {
      waitUntil: 'networkidle2',
      timeout: 30000,
    }).catch(() => {});

    // 等待签名函数
    for (let i = 0; i < 20; i++) {
      const ok = await this._page.evaluate(() => typeof window._webmsxyw === 'function').catch(() => false);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    this._ready = true;
  }

  // 浏览器签名 → 返回 { 'X-s': ..., 'X-t': ... }
  async _sign(apiPath, body) {
    await this._ensureBrowser();
    return this._page.evaluate((p, b) => {
      if (typeof window._webmsxyw !== 'function') return {};
      try {
        const r = window._webmsxyw(p, b || undefined);
        if (!r) return {};
        const out = {};
        for (const [k, v] of Object.entries(r)) out[k] = String(v);
        return out;
      } catch (_) { return {}; }
    }, apiPath, body);
  }

  // GET 请求：签名 + axios
  async _signedGet(url, params) {
    let fullUrl = url;
    if (params) {
      const qs = new URLSearchParams(params).toString();
      if (qs) fullUrl = `${url}?${qs}`;
    }
    let signPath = fullUrl;
    try { const u = new URL(fullUrl); signPath = u.pathname + u.search; } catch (_) {}

    const signHeaders = await this._sign(signPath);

    const res = await this.http.request({
      method: 'GET', url, params,
      headers: signHeaders,
    });

    if (res.status >= 400) {
      throw new Error(`[GET ${url}] HTTP ${res.status}: ${describeBody(res.data)}`);
    }
    const body = res.data;
    if (body && body.success === false) {
      throw new Error(`小红书 API 错误 [${body.code ?? ''}]: ${body.msg || body.message || 'unknown'}`);
    }
    return body;
  }

  // 导航到页面并提取 __INITIAL_STATE__
  async _navigateAndExtract(pageUrl) {
    await this._ensureBrowser();

    // domcontentloaded 更快；__INITIAL_STATE__ 是 SSR 注入的，无需等网络空闲
    await this._page.goto(pageUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    }).catch(() => {});

    // 等待 __INITIAL_STATE__ 就绪（最多 15 秒）
    for (let i = 0; i < 30; i++) {
      const ready = await this._page.evaluate(() => !!window.__INITIAL_STATE__).catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    const state = await this._page.evaluate(() => {
      if (window.__INITIAL_STATE__) {
        return JSON.parse(JSON.stringify(window.__INITIAL_STATE__));
      }
      return null;
    });
    return state;
  }

  // ── 业务 API ──

  async selfInfo() {
    const body = await this._signedGet(
      'https://edith.xiaohongshu.com/api/sns/web/v1/user/selfinfo',
    );
    const data = body?.data;
    if (!data || !data.basic_info) {
      throw new Error('获取用户信息失败：返回数据不含 basic_info');
    }
    const basic = data.basic_info;
    let userId = '';
    const jar = parseCookieKeys(this.cookie);
    for (const [k, v] of Object.entries(jar)) {
      if (k.includes('x-user-id')) { userId = v; break; }
    }
    if (!userId) userId = jar.customerClientId || '';
    if (!userId && this._page) {
      try {
        const cookies = await this._page.cookies();
        const uidCookie = cookies.find((c) => c.name.includes('x-user-id'));
        if (uidCookie) userId = uidCookie.value;
      } catch (_) {}
    }
    return {
      user_id: userId,
      nickname: basic.nickname || '',
      red_id: basic.red_id || '',
      desc: basic.desc || '',
      imageb: basic.imageb || '',
      gender: basic.gender,
      ip_location: basic.ip_location || '',
      interactions: data.interactions || [],
    };
  }

  async whoami() {
    const jar = parseCookieKeys(this.cookie);
    if (!jar.web_session && !jar.a1) {
      throw new Error('Cookie 中未找到 web_session 或 a1，请确认已登录小红书后再重试');
    }
    const info = await this.selfInfo();
    return {
      user_id: info.user_id,
      nickname: info.nickname,
      desc: info.desc,
      imageb: info.imageb,
      red_id: info.red_id,
    };
  }

  // 获取笔记详情 — 导航到笔记页，从 DOM 提取数据
  async noteDetail(noteId) {
    await this._ensureBrowser();
    await this._page.goto(`https://www.xiaohongshu.com/explore/${noteId}`, {
      waitUntil: 'domcontentloaded', timeout: 60000,
    }).catch(() => {});

    // 等待笔记内容加载
    await this._page.waitForSelector('#noteContainer, .note-container, .note-detail', { timeout: 15000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 2000));

    const noteData = await this._page.evaluate((nid) => {
      // 方法 1: 从 DOM 提取
      const title = document.querySelector('#detail-title, .title, [class*="title"]')?.textContent?.trim() || '';
      const descEl = document.querySelector('#detail-desc, .desc, [class*="desc"], .note-text');
      const desc = descEl?.textContent?.trim() || '';
      const authorEl = document.querySelector('.username, [class*="author"], .user-name a, [class*="nickname"]');
      const author = authorEl?.textContent?.trim() || '';
      const authorLink = authorEl?.closest('a')?.href || '';
      const authorId = authorLink.match(/profile\/([a-f0-9]+)/)?.[1] || '';

      // 互动数据
      const likeEl = document.querySelector('[class*="like"] .count, [class*="like-wrapper"] span');
      const collectEl = document.querySelector('[class*="collect"] .count, [class*="collect-wrapper"] span');
      const commentEl = document.querySelector('[class*="chat"] .count, [class*="comment"] .count');
      const shareEl = document.querySelector('[class*="share"] .count');

      // 图片列表
      const images = [];
      document.querySelectorAll('.slide-item img, .note-image img, [class*="carousel"] img').forEach((img) => {
        const src = img.src || img.dataset?.src || '';
        if (src && !src.includes('avatar')) images.push({ url: src });
      });

      // 标签
      const tags = [];
      document.querySelectorAll('#hash-tag a, [class*="tag"] a, a[href*="search_result"]').forEach((a) => {
        const t = a.textContent?.trim()?.replace(/^#/, '');
        if (t) tags.push({ name: t });
      });

      // 视频
      const videoEl = document.querySelector('video source, video');
      const videoUrl = videoEl?.src || '';

      // 时间
      const timeEl = document.querySelector('.date, [class*="date"], [class*="time"]');
      const timeText = timeEl?.textContent?.trim() || '';

      // 类型
      const isVideo = !!document.querySelector('video, [class*="video-player"]');

      // 方法 2: 从 __INITIAL_STATE__ 补充（尝试通过 for-in 遍历 Proxy）
      let stateNote = null;
      try {
        const s = window.__INITIAL_STATE__;
        if (s?.note?.noteDetailMap) {
          const map = s.note.noteDetailMap;
          for (const k in map) {
            const entry = map[k];
            if (entry?.note) {
              const n = entry.note;
              stateNote = {};
              for (const prop in n) {
                const v = n[prop];
                if (typeof v === 'string' || typeof v === 'number') stateNote[prop] = v;
              }
              // 嵌套对象用 for-in
              if (n.user) {
                stateNote._user = {};
                for (const p in n.user) {
                  if (typeof n.user[p] === 'string' || typeof n.user[p] === 'number') stateNote._user[p] = n.user[p];
                }
              }
              if (n.interactInfo) {
                stateNote._interact = {};
                for (const p in n.interactInfo) {
                  if (typeof n.interactInfo[p] === 'string' || typeof n.interactInfo[p] === 'number') stateNote._interact[p] = n.interactInfo[p];
                }
              }
              break;
            }
          }
        }
      } catch (_) {}

      return {
        noteId: nid,
        title: stateNote?.title || stateNote?.displayTitle || title,
        display_title: stateNote?.displayTitle || stateNote?.title || title,
        desc: stateNote?.desc || desc,
        type: stateNote?.type || (isVideo ? 'video' : 'normal'),
        user: {
          nickname: stateNote?._user?.nickname || stateNote?._user?.nickName || author,
          user_id: stateNote?._user?.userId || authorId,
        },
        interact_info: {
          liked_count: stateNote?._interact?.likedCount || likeEl?.textContent?.trim() || '-',
          collected_count: stateNote?._interact?.collectedCount || collectEl?.textContent?.trim() || '-',
          comment_count: stateNote?._interact?.commentCount || commentEl?.textContent?.trim() || '-',
          share_count: stateNote?._interact?.shareCount || shareEl?.textContent?.trim() || '-',
        },
        tag_list: tags,
        image_list: images,
        video: videoUrl ? { url: videoUrl } : null,
        time: stateNote?.time || 0,
        last_update_time: stateNote?.lastUpdateTime || 0,
        _timeText: timeText,
      };
    }, noteId);

    if (!noteData) throw new Error(`未找到笔记数据: ${noteId}`);
    return noteData;
  }

  // 获取用户信息 — 导航到用户主页提取
  async userInfo(userId) {
    await this._ensureBrowser();
    await this._page.goto(`https://www.xiaohongshu.com/user/profile/${userId}`, {
      waitUntil: 'domcontentloaded', timeout: 60000,
    }).catch(() => {});

    for (let i = 0; i < 30; i++) {
      const ok = await this._page.evaluate(() => {
        return !!window.__INITIAL_STATE__?.user?.userPageData?.basicInfo;
      }).catch(() => false);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    const info = await this._page.evaluate(() => {
      const s = window.__INITIAL_STATE__;
      if (!s?.user?.userPageData) return null;
      const d = s.user.userPageData;
      const b = d.basicInfo || {};
      const inters = [];
      if (d.interactions) {
        for (const i of d.interactions) inters.push({ type: i.type, name: i.name, count: i.count });
      }
      return {
        nickname: b.nickname || b.nickName || '',
        red_id: b.redId || b.red_id || '',
        desc: b.desc || '',
        gender: b.gender,
        ip_location: b.ipLocation || b.ip_location || '',
        imageb: b.imageb || b.images || '',
        interactions: inters,
        follows: inters.find((i) => i.type === 'follows')?.count || '-',
        fans: inters.find((i) => i.type === 'fans')?.count || '-',
        interaction: inters.find((i) => i.type === 'interaction')?.count || '-',
      };
    });

    if (!info) throw new Error(`无法加载用户数据: ${userId}`);
    return info;
  }

  // 获取用户笔记列表 — GET API
  async userNotes(userId, { cursor = '', num = 30 } = {}) {
    const body = await this._signedGet(
      'https://edith.xiaohongshu.com/api/sns/web/v1/user_posted',
      { user_id: userId, cursor, num, image_formats: 'jpg,webp,avif' },
    );
    return {
      notes: body?.data?.notes || [],
      cursor: body?.data?.cursor || '',
      has_more: body?.data?.has_more || false,
    };
  }

  // 搜索笔记 — 导航到搜索结果页提取
  async searchNotes(keyword, { page = 1, sort = 'general', noteType = 0 } = {}) {
    await this._ensureBrowser();
    const sortMap = { general: 'general', hot: 'popularity_descending', new: 'time_descending' };
    const sortParam = sortMap[sort] || sort;
    const searchUrl = `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(keyword)}&source=web_search_result_notes&type=${noteType}&sort=${sortParam}&page=${page}`;

    await this._page.goto(searchUrl, {
      waitUntil: 'domcontentloaded', timeout: 60000,
    }).catch(() => {});

    // 等待搜索结果加载
    for (let i = 0; i < 30; i++) {
      const ok = await this._page.evaluate(() => {
        const s = window.__INITIAL_STATE__;
        return !!(s?.search?.feeds?.length || s?.search?.notes?.length);
      }).catch(() => false);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    const items = await this._page.evaluate(() => {
      const s = window.__INITIAL_STATE__;
      if (!s?.search) return [];
      const feeds = s.search.feeds || s.search.notes || [];
      const list = Array.isArray(feeds) ? feeds : Object.values(feeds);
      return list.map((item) => {
        const nc = item.noteCard;
        if (!nc) return { id: item.id || '', note_card: {} };
        return {
          id: item.id || nc.noteId || '',
          note_card: {
            display_title: nc.displayTitle || '',
            type: nc.type || '',
            user: nc.user ? { nickname: nc.user.nickname || nc.user.nickName || '' } : null,
            interact_info: nc.interactInfo ? { liked_count: nc.interactInfo.likedCount || '' } : null,
          },
        };
      });
    });

    return { items, has_more: items.length >= 18 };
  }

  // 获取首页推荐流 — 从 explore 页的 __INITIAL_STATE__ 直接提取
  async homeFeed({ num = 20 } = {}) {
    await this._ensureBrowser();
    // 导航到 explore（如果当前页不是）
    const curUrl = this._page.url();
    if (!curUrl.includes('/explore')) {
      await this._page.goto('https://www.xiaohongshu.com/explore', {
        waitUntil: 'domcontentloaded', timeout: 60000,
      }).catch(() => {});
      for (let i = 0; i < 20; i++) {
        const ok = await this._page.evaluate(() => {
          const s = window.__INITIAL_STATE__;
          return !!(s?.feed?.feeds?.length);
        }).catch(() => false);
        if (ok) break;
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    const items = await this._page.evaluate((maxNum) => {
      const s = window.__INITIAL_STATE__;
      if (!s?.feed?.feeds) return [];
      const feeds = s.feed.feeds;
      const list = (Array.isArray(feeds) ? feeds : Object.values(feeds)).slice(0, maxNum);
      return list.map((item) => {
        const nc = item.noteCard;
        if (!nc) return { id: item.id || '', note_card: {} };
        return {
          id: item.id || '',
          note_card: {
            display_title: nc.displayTitle || '',
            type: nc.type || '',
            user: nc.user ? { nickname: nc.user.nickname || nc.user.nickName || '' } : null,
            interact_info: nc.interactInfo ? { liked_count: nc.interactInfo.likedCount || '' } : null,
          },
        };
      });
    }, num);

    return { items, cursor: '' };
  }

  // 获取笔记评论 — GET API
  async noteComments(noteId, { cursor = '', num = 20 } = {}) {
    const body = await this._signedGet(
      'https://edith.xiaohongshu.com/api/sns/web/v2/comment/page',
      { note_id: noteId, cursor, top_comment_id: '', num, image_formats: 'jpg,webp,avif' },
    );
    return {
      comments: body?.data?.comments || [],
      cursor: body?.data?.cursor || '',
      has_more: body?.data?.has_more || false,
    };
  }

  // ── 发布笔记 ──
  // 通过 Puppeteer 打开可见的 Chrome 浏览器，自动化创作者中心发布页面。
  // 使用非 headless 模式：
  //   - 创作者中心 SPA 在 headless 模式下渲染不稳定
  //   - 发布是敏感操作，用户可以直接看到浏览器中的表单，必要时手动干预
  //
  // opts:
  //   title       - 笔记标题（必填）
  //   desc        - 笔记正文（必填）
  //   images      - 图片绝对路径数组（至少 1 张）
  //   headless    - 是否无头模式（默认 true）
  //   onProgress  - 进度回调  (msg) => void
  async publishNote({ title, desc, images, headless = true, onProgress = () => {} } = {}) {
    if (!title) throw new Error('缺少笔记标题');
    if (!desc) throw new Error('缺少笔记正文');
    if (!images || !images.length) throw new Error('至少需要 1 张图片');

    for (const img of images) {
      if (!fs.existsSync(img)) throw new Error(`图片不存在: ${img}`);
    }

    // 发布专用：启动可见浏览器（非 headless），独立于 _ensureBrowser 的 headless 实例
    const puppeteer = loadPuppeteer();
    const chromePath = process.env.CHROME_PATH || findLocalChrome();
    if (!chromePath) throw new Error('未找到本地 Chrome');

    const publishProfileDir = path.join(PROFILE_DIR, '..', 'chrome-publish');
    fs.mkdirSync(publishProfileDir, { recursive: true, mode: 0o700 });

    onProgress(headless ? '启动浏览器（无头模式）...' : '启动浏览器（可见模式）...');
    const browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: headless ? 'new' : false,
      userDataDir: publishProfileDir,
      defaultViewport: headless ? { width: 1280, height: 900 } : null,
      args: [
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-blink-features=AutomationControlled',
        '--window-size=1280,900',
      ],
      ignoreDefaultArgs: ['--enable-automation'],
    });

    try {
      const page = (await browser.pages())[0] || await browser.newPage();

      // 注入 cookie
      const cookies = parseCookiesToPuppeteer(this.cookie);
      if (cookies.length) await page.setCookie(...cookies);

      // ── 导航到创作者发布页 ──
      onProgress('打开创作者发布页...');
      await page.goto('https://creator.xiaohongshu.com/publish/publish?source=web', {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      }).catch(() => {});

      // 等待 SPA 渲染
      onProgress('等待发布页渲染...');
      for (let i = 0; i < 30; i++) {
        const curUrl = page.url();
        if (curUrl.includes('/login') || curUrl.includes('/passport')) {
          throw new Error('创作者中心需要登录，Cookie 可能已过期。请重新执行 xhs login');
        }
        const hasTab = await page.evaluate(() => {
          return document.body?.innerText?.includes('上传图文') || document.body?.innerText?.includes('上传视频');
        }).catch(() => false);
        if (hasTab) break;
        await new Promise((r) => setTimeout(r, 1000));
      }

      // ── 0. 切换到「上传图文」tab ──
      // 发布页默认打开「上传视频」tab，需要先切到图文 tab
      onProgress('切换到「上传图文」tab...');
      const switched = await page.evaluate(() => {
        // 查找 tab 文字为 "上传图文" 的元素并点击
        const allEls = document.querySelectorAll('span, div, a, button, li');
        for (const el of allEls) {
          const text = el.textContent?.trim();
          if (text === '上传图文') {
            el.click();
            return true;
          }
        }
        return false;
      });
      if (!switched) {
        throw new Error('未找到「上传图文」tab，页面结构可能已更新');
      }
      // 等待 tab 切换完成、图文上传区域出现
      await new Promise((r) => setTimeout(r, 2000));

      // 等待图文模式的 file input 出现
      let fileInput = null;
      for (let i = 0; i < 15; i++) {
        try {
          fileInput = await page.$('input[type="file"]');
        } catch (_) {}
        if (fileInput) break;
        await new Promise((r) => setTimeout(r, 1000));
      }

      if (!fileInput) {
        throw new Error('切换到图文 tab 后未找到上传入口');
      }

      // ── 1. 上传图片 ──
      onProgress(`上传 ${images.length} 张图片...`);
      await fileInput.uploadFile(...images);

      // 等待图片上传完成：
      // 图文模式上传后会出现编辑表单（标题输入框、正文编辑器等）
      onProgress('等待图片上传完成...');
      for (let i = 0; i < 120; i++) {
        const done = await page.evaluate(() => {
          // 标志 1：出现标题输入框或正文编辑器 → 已进入编辑模式
          const hasEditor = !!(
            document.querySelector('[contenteditable="true"]') ||
            document.querySelector('input[placeholder*="标题"]') ||
            document.querySelector('[class*="ql-editor"]') ||
            document.querySelector('#post-textarea')
          );
          // 标志 2：出现图片缩略图
          const hasThumb = !!(
            document.querySelector('[class*="coverImg"]') ||
            document.querySelector('[class*="thumbnail"]') ||
            document.querySelector('[class*="upload-item"] img') ||
            document.querySelector('img[class*="cover"]')
          );
          return hasEditor || hasThumb;
        }).catch(() => false);
        if (done) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      onProgress('图片上传完成');

      // ── 2. 填写标题 ──
      onProgress('填写标题...');
      // 先尝试通过 page.evaluate 注入内容
      const titleDone = await page.evaluate((t) => {
        const selectors = [
          'input[placeholder*="标题"]',
          '#composerTitleInput',
          '[class*="title"] input',
          '[class*="title"] [contenteditable]',
          '[placeholder*="标题"]',
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (!el) continue;
          if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
            const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const nativeSet = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (nativeSet) nativeSet.call(el, t);
            else el.value = t;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          }
          if (el.isContentEditable) {
            el.focus();
            el.textContent = t;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return true;
          }
        }
        return false;
      }, title);
      // 兜底：用键盘输入
      if (!titleDone) {
        const el = await page.$('input[placeholder*="标题"], #composerTitleInput, [class*="title"] input');
        if (el) { await el.click({ clickCount: 3 }); await el.type(title, { delay: 30 }); }
      }

      // ── 3. 填写正文 ──
      onProgress('填写正文...');
      const descDone = await page.evaluate((d) => {
        const selectors = [
          '#post-textarea',
          '[class*="ql-editor"]',
          '[contenteditable="true"]',
          'textarea[placeholder*="正文"]',
          '[class*="editor"] [contenteditable]',
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (!el) continue;
          if (el.isContentEditable) {
            el.focus();
            el.innerHTML = '';
            for (const line of d.split('\n')) {
              const p = document.createElement('p');
              p.textContent = line || '\u200B';
              el.appendChild(p);
            }
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return true;
          }
          if (el.tagName === 'TEXTAREA') {
            const nativeSet = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            if (nativeSet) nativeSet.call(el, d);
            else el.value = d;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return true;
          }
        }
        return false;
      }, desc);
      if (!descDone) {
        const el = await page.$('#post-textarea, [class*="ql-editor"], [contenteditable="true"]');
        if (el) { await el.click(); await el.type(desc, { delay: 20 }); }
      }

      await new Promise((r) => setTimeout(r, 1000));

      // ── 4. 点击发布按钮 ──
      onProgress('点击发布...');
      // 等待一下让表单状态更新（按钮可能从 disabled 变为 enabled）
      await new Promise((r) => setTimeout(r, 2000));

      const clicked = await page.evaluate(() => {
        // 收集所有 button 和可点击元素
        const candidates = [
          ...document.querySelectorAll('button'),
          ...document.querySelectorAll('[role="button"]'),
          ...document.querySelectorAll('[class*="publish"] [class*="btn"]'),
          ...document.querySelectorAll('[class*="submit"]'),
        ];
        for (const el of candidates) {
          const text = (el.textContent || '').replace(/\s+/g, '').trim();
          if (text.includes('发布') && !text.includes('定时') && !el.disabled) {
            el.click();
            return text;
          }
        }
        // 记录所有按钮文本供调试
        const allBtns = Array.from(document.querySelectorAll('button'))
          .map(b => (b.textContent || '').replace(/\s+/g, '').trim())
          .filter(Boolean);
        return { notFound: true, buttons: allBtns };
      });

      if (clicked && clicked.notFound) {
        const btnList = clicked.buttons.join(', ') || '(无按钮)';
        throw new Error(`未找到发布按钮。页面上的按钮: [${btnList}]`);
      }

      // ── 5. 等待发布结果 ──
      onProgress('等待发布完成（最多 60 秒）...');
      let result = null;
      for (let i = 0; i < 30; i++) {
        if (!browser.isConnected()) break;
        result = await page.evaluate(() => {
          const url = window.location.href;
          if (url.includes('/publish/success') || url.includes('/explore/')) {
            return { success: true, noteId: url.match(/(?:explore|note)\/([a-f0-9]{24})/)?.[1] || '', url };
          }
          const text = document.body?.innerText || '';
          if (text.includes('发布成功') || text.includes('已发布')) {
            return { success: true, noteId: '', url };
          }
          // 检查错误 toast
          for (const el of document.querySelectorAll('[class*="toast"], [class*="error"], [class*="message"]')) {
            const t = el.textContent?.trim();
            if (t && t.length > 2 && t.length < 100 && !t.includes('发布') && !t.includes('上传')) {
              return { success: false, error: t };
            }
          }
          return null;
        }).catch(() => null);
        if (result) break;
        await new Promise((r) => setTimeout(r, 2000));
      }

      if (!result) {
        const finalUrl = page.url();
        if (finalUrl.includes('/publish/publish')) {
          return { success: false, error: '发布超时：页面仍停留在编辑页，请在浏览器中手动确认', url: finalUrl };
        }
        return { success: true, noteId: '', url: finalUrl, _warning: '未检测到明确的成功/失败信号，请手动确认' };
      }
      if (!result.success) throw new Error(`发布失败: ${result.error}`);
      return result;
    } finally {
      try { await browser.close(); } catch (_) {}
    }
  }

  async close() {
    if (this._browser) {
      try { await this._browser.close(); } catch (_) {}
      this._browser = null;
      this._page = null;
      this._ready = false;
    }
  }
}

// ── helpers ──

function parseCookiesToPuppeteer(cookieStr) {
  const cookies = [];
  for (const part of String(cookieStr || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) cookies.push({ name, value, domain: '.xiaohongshu.com', path: '/' });
  }
  return cookies;
}

function parseCookieKeys(cookie) {
  const out = {};
  for (const part of String(cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function describeBody(data) {
  try {
    if (typeof data === 'string') return data.slice(0, 200);
    return JSON.stringify(data).slice(0, 400);
  } catch (_) { return '<unparseable>'; }
}

module.exports = { XiaohongshuClient, USER_AGENT };
