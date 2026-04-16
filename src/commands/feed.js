'use strict';

const chalk = require('chalk');
const Table = require('cli-table3');
const { createClient } = require('../client');

async function run(opts) {
  const client = createClient({ profile: opts.profile });
  try {
    const num = opts.num ? Number(opts.num) : 20;
    const category = opts.category || 'homefeed_recommend';

    console.log(chalk.gray(`加载推荐流（${num} 条）...\n`));

    const result = await client.homeFeed({ num, category });
    const items = result.items;

    if (!items.length) {
      console.log(chalk.yellow('暂无推荐内容。'));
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
      table.push([i + 1, title, author, likes, type, id]);
    });

    console.log(table.toString());
    console.log(chalk.gray(`\n使用 xhs note <note_id> 查看笔记详情`));
  } finally {
    await client.close();
  }
}

module.exports = { run };
