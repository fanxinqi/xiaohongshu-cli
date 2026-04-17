'use strict';

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const prompts = require('prompts');
const { createClient } = require('../client');

// 支持的图片格式
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']);

function resolveImages(inputs) {
  const images = [];
  for (const input of inputs) {
    const abs = path.resolve(input);
    if (!fs.existsSync(abs)) throw new Error(`文件不存在: ${abs}`);

    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      // 目录：扫描所有图片文件
      const files = fs.readdirSync(abs)
        .filter((f) => IMAGE_EXTS.has(path.extname(f).toLowerCase()))
        .sort()
        .map((f) => path.join(abs, f));
      if (!files.length) throw new Error(`目录中没有图片文件: ${abs}`);
      images.push(...files);
    } else {
      const ext = path.extname(abs).toLowerCase();
      if (!IMAGE_EXTS.has(ext)) {
        throw new Error(`不支持的图片格式 "${ext}": ${abs}（支持: ${[...IMAGE_EXTS].join(', ')}）`);
      }
      images.push(abs);
    }
  }
  return images;
}

async function run(imageArgs, opts) {
  // ── 收集参数 ──
  const title = opts.title;
  const desc = opts.desc || opts.description || '';

  if (!title) throw new Error('缺少标题，请使用 --title "你的标题"');
  if (title.length > 20) throw new Error(`标题过长（${title.length} 字），小红书限制最多 20 字`);
  if (!desc) throw new Error('缺少正文，请使用 --desc "你的正文内容"');

  // imageArgs 可能是单个路径或数组
  const rawImages = Array.isArray(imageArgs) ? imageArgs : [imageArgs];
  const images = resolveImages(rawImages);

  if (images.length > 18) {
    throw new Error(`图片数量 ${images.length} 超过上限（最多 18 张）`);
  }

  // ── 预览 ──
  console.log(chalk.bold('笔记预览'));
  console.log(chalk.gray('─'.repeat(50)));
  console.log(`标题: ${chalk.cyan(title)}`);
  console.log(`正文: ${desc.length > 80 ? desc.slice(0, 80) + '...' : desc}`);
  console.log(`图片: ${images.length} 张`);
  for (const img of images) {
    const size = (fs.statSync(img).size / 1024).toFixed(0);
    console.log(chalk.gray(`  - ${path.basename(img)} (${size} KB)`));
  }
  console.log('');

  if (opts.dryRun) {
    console.log(chalk.gray('--dry-run 模式，未实际发布。'));
    return;
  }

  // ── 确认 ──
  if (!opts.yes) {
    const { confirm } = await prompts({
      type: 'confirm',
      name: 'confirm',
      message: '确认发布？',
      initial: false,
    });
    if (!confirm) {
      console.log(chalk.gray('已取消。'));
      return;
    }
  }

  // ── 发布 ──
  const client = createClient({ profile: opts.profile });
  try {
    const result = await client.publishNote({
      title,
      desc,
      images,
      headless: !opts.visible,
      onProgress: (msg) => console.log(chalk.gray('  ' + msg)),
    });

    console.log('');
    if (result.success) {
      console.log(chalk.green('✔ 发布成功！'));
      if (result.noteId) {
        console.log(chalk.gray(`笔记 ID: ${result.noteId}`));
        console.log(chalk.gray(`链接: https://www.xiaohongshu.com/explore/${result.noteId}`));
      }
      if (result.url) {
        console.log(chalk.gray(`页面: ${result.url}`));
      }
      if (result._warning) {
        console.log(chalk.yellow(`⚠ ${result._warning}`));
      }
    } else {
      console.error(chalk.red(`✖ ${result.error || '发布未成功，请在浏览器中检查'}`));
      if (result.url) console.log(chalk.gray(`页面: ${result.url}`));
      process.exit(1);
    }
  } finally {
    await client.close();
  }
}

module.exports = { run };
