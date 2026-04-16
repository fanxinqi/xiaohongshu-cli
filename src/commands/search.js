'use strict';

const chalk = require('chalk');
const Table = require('cli-table3');
const { createClient } = require('../client');

async function run(keyword, opts) {
  if (!keyword) throw new Error('请提供搜索关键词');

  const client = createClient({ profile: opts.profile });
  try {
    const page = opts.page ? Number(opts.page) : 1;
    const pageSize = opts.pageSize ? Number(opts.pageSize) : 20;

    const sortMap = { general: 'general', hot: 'popularity_descending', new: 'time_descending' };
    const sort = sortMap[opts.sort] || opts.sort || 'general';
    const noteType = opts.type ? Number(opts.type) : 0;

    console.log(chalk.gray(`搜索 "${keyword}"（第 ${page} 页，排序: ${opts.sort || 'general'}）...\n`));

    const result = await client.searchNotes(keyword, { page, pageSize, sort, noteType });
    const items = result.items;

    if (!items.length) {
      console.log(chalk.yellow('未找到相关笔记。'));
      return;
    }

    if (opts.json) {
      console.log(JSON.stringify(items, null, 2));
      return;
    }

    const table = new Table({
      head: [chalk.gray('#'), '标题', '作者', '点赞', '类型', 'note_id'],
      colWidths: [4, 30, 14, 8, 6, 26],
      wordWrap: true,
    });

    items.forEach((item, i) => {
      const note = item.note_card || item;
      const id = item.id || note.note_id || '';
      const title = (note.display_title || note.title || '').slice(0, 28);
      const author = (note.user?.nickname || note.user?.nick_name || '').slice(0, 12);
      const likes = note.interact_info?.liked_count || note.liked_count || '-';
      const type = note.type === 'video' ? '视频' : '图文';
      table.push([(page - 1) * pageSize + i + 1, title, author, likes, type, id]);
    });

    console.log(table.toString());
    if (result.has_more) {
      console.log(chalk.gray(`\n还有更多结果，使用 --page ${page + 1} 查看下一页`));
    }
  } finally {
    await client.close();
  }
}

module.exports = { run };
