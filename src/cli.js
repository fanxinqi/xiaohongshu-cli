'use strict';

const { Command } = require('commander');
const chalk = require('chalk');
const pkg = require('../package.json');

function withErrorHandler(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (err) {
      console.error(chalk.red(`✖ ${err.message || err}`));
      if (process.env.XHS_DEBUG) console.error(err.stack);
      process.exit(1);
    }
  };
}

function build() {
  const program = new Command();
  program
    .name('xhs')
    .description('小红书 CLI：复用浏览器 Cookie 自动登录，浏览笔记、搜索、查看用户')
    .version(pkg.version)
    .option('-p, --profile <name>', '使用指定 profile（默认 current）');

  // login / logout / whoami
  program
    .command('login')
    .description('自动登录：默认从本地 Chrome 读取 Cookie（macOS），失败则回退到手动粘贴')
    .option('--cookie <cookie>', '直接传入 Cookie 字符串（跳过自动读取和交互粘贴）')
    .option('--from-chrome', '只从 Chrome 读取，不回退手动粘贴')
    .option('--manual', '直接进入手动粘贴模式，不尝试 Chrome 自动读取')
    .option('--browser', '启动 Puppeteer 浏览器；默认复用本地 Chrome 登录态（无需扫码）')
    .option('--browser-scan', '--browser 模式下强制走扫码/验证码登录，不复用 Chrome cookie')
    .option('--chrome-path <path>', '自定义 Chrome 可执行文件路径（--browser 模式）')
    .option('--browser-timeout <seconds>', '--browser 模式下等待登录的超时秒数（默认 300）')
    .option('--fresh-profile', '--browser 模式下丢弃已保存的浏览器 profile，强制全新登录')
    .option('--chrome-profile <name>', 'Chrome profile 目录名（Default / "Profile 1" / ...）')
    .option('--profile <name>', '保存到哪个 xhs profile', 'default')
    .action(withErrorHandler((opts) => require('./commands/login').run(opts)));

  program
    .command('logout')
    .description('清除当前（或指定）profile 的 Cookie')
    .option('--profile <name>', '指定 profile 名')
    .action(withErrorHandler((opts) => require('./commands/logout').run(opts)));

  program
    .command('whoami')
    .description('显示当前登录用户信息')
    .option('--list', '列出所有已登录的 profile')
    .option('--json', 'JSON 输出')
    .action(withErrorHandler((opts) => {
      const parent = program.opts();
      return require('./commands/whoami').run({ ...opts, profile: parent.profile });
    }));

  // search
  program
    .command('search <keyword>')
    .description('搜索笔记')
    .option('--page <n>', '页码（默认 1）')
    .option('--page-size <n>', '每页数量（默认 20）')
    .option('--sort <type>', '排序: general（综合）/ hot（热门）/ new（最新）', 'general')
    .option('--type <n>', '笔记类型: 0=全部, 1=视频, 2=图文', '0')
    .option('--json', 'JSON 输出')
    .action(withErrorHandler((keyword, opts) => {
      const parent = program.opts();
      return require('./commands/search').run(keyword, { ...opts, profile: parent.profile });
    }));

  // note
  program
    .command('note <id>')
    .description('查看笔记详情（支持笔记 ID 或 URL）')
    .option('--comments', '同时加载评论')
    .option('--json', 'JSON 输出')
    .action(withErrorHandler((id, opts) => {
      const parent = program.opts();
      return require('./commands/note').run(id, { ...opts, profile: parent.profile });
    }));

  // user
  program
    .command('user <id>')
    .description('查看用户主页（支持用户 ID 或主页 URL）')
    .option('--notes', '同时加载用户笔记列表')
    .option('--num <n>', '笔记数量（默认 10）')
    .option('--json', 'JSON 输出')
    .action(withErrorHandler((id, opts) => {
      const parent = program.opts();
      return require('./commands/user').run(id, { ...opts, profile: parent.profile });
    }));

  // feed
  program
    .command('feed')
    .description('浏览首页推荐流')
    .option('--num <n>', '加载条数（默认 20）')
    .option('--category <cat>', '分类（默认 homefeed_recommend）')
    .option('--json', 'JSON 输出')
    .action(withErrorHandler((opts) => {
      const parent = program.opts();
      return require('./commands/feed').run({ ...opts, profile: parent.profile });
    }));

  // publish
  program
    .command('publish <images...>')
    .description('发布图文笔记（图片路径，支持多张或目录）')
    .option('-t, --title <text>', '笔记标题（必填）')
    .option('-d, --desc <text>', '笔记正文（必填）')
    .option('--description <text>', '同 --desc')
    .option('-y, --yes', '跳过确认')
    .option('-n, --dry-run', '仅预览，不实际发布')
    .option('--visible', '显示浏览器窗口（默认无头模式）')
    .action(withErrorHandler((images, opts) => {
      const parent = program.opts();
      return require('./commands/publish').run(images, { ...opts, profile: parent.profile });
    }));

  // config 子命令
  const cfgCmd = program.command('config').description('查看/修改本地配置');
  cfgCmd
    .command('show')
    .description('显示当前配置（Cookie 已脱敏）')
    .action(withErrorHandler(() => require('./commands/configCmd').show()));
  cfgCmd
    .command('use <profile>')
    .description('切换当前 profile')
    .action(withErrorHandler((name) => require('./commands/configCmd').useProfile(name)));

  program.showHelpAfterError();
  return program;
}

function run(argv) {
  const program = build();
  program.parseAsync(argv).catch((err) => {
    console.error(chalk.red(err.message || err));
    process.exit(1);
  });
}

module.exports = { run, build };
