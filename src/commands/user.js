'use strict';

const chalk = require('chalk');
const Table = require('cli-table3');
const { createClient } = require('../client');

function extractUserId(input) {
  if (!input) return null;
  const urlMatch = input.match(/user\/profile\/([a-f0-9]{24})/i);
  if (urlMatch) return urlMatch[1];
  if (/^[a-f0-9]{24}$/i.test(input)) return input;
  return input;
}

async function run(userIdOrUrl, opts) {
  if (!userIdOrUrl) throw new Error('请提供用户 ID 或主页 URL');

  const userId = extractUserId(userIdOrUrl);
  const client = createClient({ profile: opts.profile });

  try {
    console.log(chalk.gray(`获取用户 ${userId} 的信息...\n`));

    const info = await client.userInfo(userId);
    if (!info) throw new Error(`未找到用户: ${userId}`);

    if (opts.json) {
      console.log(JSON.stringify(info, null, 2));
      return;
    }

    const nickname = info.nickname || '未知';
    const redId = info.red_id || '';
    const desc = info.desc || '';
    const gender = info.gender === 1 ? '男' : info.gender === 2 ? '女' : '-';
    const ipLocation = info.ip_location || '';
    const follows = info.follows || '-';
    const fans = info.fans || '-';
    const interaction = info.interaction || '-';

    console.log(chalk.bold(nickname));
    console.log(chalk.gray('─'.repeat(50)));
    if (redId) console.log(`小红书号: ${redId}`);
    console.log(`性别: ${gender}`);
    if (ipLocation) console.log(`IP 属地: ${ipLocation}`);
    if (desc) console.log(`简介: ${desc}`);
    console.log('');

    const statsTable = new Table({
      head: [chalk.gray('关注'), chalk.gray('粉丝'), chalk.gray('获赞与收藏')],
    });
    statsTable.push([follows, fans, interaction]);
    console.log(statsTable.toString());

    if (opts.notes) {
      console.log('');
      console.log(chalk.gray('── 笔记列表 ──'));
      try {
        const num = opts.num ? Number(opts.num) : 10;
        const result = await client.userNotes(userId, { num });
        if (!result.notes.length) {
          console.log(chalk.gray('暂无笔记'));
        } else {
          const table = new Table({
            head: [chalk.gray('#'), '标题', '点赞', '类型', 'note_id'],
            colWidths: [4, 32, 8, 6, 26],
            wordWrap: true,
          });
          result.notes.forEach((note, i) => {
            const display = note.display_title || note.title || '(无标题)';
            const likes = note.interact_info?.liked_count || note.liked_count || '-';
            const type = note.type === 'video' ? '视频' : '图文';
            const id = note.note_id || '';
            table.push([i + 1, display.slice(0, 30), likes, type, id]);
          });
          console.log(table.toString());
          if (result.has_more) {
            console.log(chalk.gray('（仅显示部分，还有更多笔记）'));
          }
        }
      } catch (err) {
        console.log(chalk.gray('笔记列表加载失败: ' + err.message));
      }
    }

    console.log('');
    console.log(chalk.gray(`主页: https://www.xiaohongshu.com/user/profile/${userId}`));
  } finally {
    await client.close();
  }
}

module.exports = { run };
