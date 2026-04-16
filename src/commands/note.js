'use strict';

const chalk = require('chalk');
const Table = require('cli-table3');
const { createClient } = require('../client');

// 从小红书网页 URL 中提取 noteId
function extractNoteId(input) {
  if (!input) return null;
  const urlMatch = input.match(/(?:explore|discovery\/item|note)\/([a-f0-9]{24})/i);
  if (urlMatch) return urlMatch[1];
  if (/^[a-f0-9]{24}$/i.test(input)) return input;
  return input;
}

async function run(noteIdOrUrl, opts) {
  if (!noteIdOrUrl) throw new Error('请提供笔记 ID 或 URL');

  const noteId = extractNoteId(noteIdOrUrl);
  const client = createClient({ profile: opts.profile });

  try {
    console.log(chalk.gray(`获取笔记 ${noteId} ...\n`));

    const note = await client.noteDetail(noteId);

    if (opts.json) {
      console.log(JSON.stringify(note, null, 2));
      return;
    }

    const title = note.display_title || note.title || '(无标题)';
    const author = note.user?.nickname || note.user?.nick_name || '未知';
    const authorId = note.user?.user_id || '';
    const type = note.type === 'video' ? '视频' : '图文';
    const desc = note.desc || note.note_desc || '';
    const createTime = note.time ? new Date(note.time).toLocaleString() : '';
    const lastUpdate = note.last_update_time ? new Date(note.last_update_time).toLocaleString() : '';
    const likes = note.interact_info?.liked_count || '-';
    const collects = note.interact_info?.collected_count || '-';
    const comments = note.interact_info?.comment_count || '-';
    const shares = note.interact_info?.share_count || '-';

    console.log(chalk.bold(title));
    console.log(chalk.gray('─'.repeat(50)));
    console.log(`作者: ${chalk.cyan(author)} (${authorId})`);
    console.log(`类型: ${type}`);
    if (createTime) console.log(`发布时间: ${createTime}`);
    if (lastUpdate) console.log(`更新时间: ${lastUpdate}`);
    console.log('');

    const interactTable = new Table({
      head: [chalk.gray('点赞'), chalk.gray('收藏'), chalk.gray('评论'), chalk.gray('分享')],
    });
    interactTable.push([likes, collects, comments, shares]);
    console.log(interactTable.toString());

    if (desc) {
      console.log('');
      console.log(chalk.gray('── 正文 ──'));
      console.log(desc);
    }

    const tags = note.tag_list || [];
    if (tags.length) {
      console.log('');
      console.log(chalk.gray('标签: ') + tags.map((t) => chalk.blue(`#${t.name}`)).join(' '));
    }

    const images = note.image_list || [];
    if (images.length) {
      console.log('');
      console.log(chalk.gray(`图片 (${images.length} 张):`));
      images.forEach((img, i) => {
        const url = img.url_default || img.url || img.info_list?.[0]?.url || '';
        if (url) console.log(chalk.gray(`  [${i + 1}] ${url}`));
      });
    }

    if (note.type === 'video' && note.video) {
      const videoUrl = note.video.media?.stream?.h264?.[0]?.master_url
        || note.video.url
        || '';
      if (videoUrl) {
        console.log('');
        console.log(chalk.gray('视频: ') + videoUrl);
      }
    }

    if (opts.comments) {
      console.log('');
      console.log(chalk.gray('── 热门评论 ──'));
      try {
        const commentResult = await client.noteComments(noteId, { num: 10 });
        if (commentResult.comments.length === 0) {
          console.log(chalk.gray('暂无评论'));
        } else {
          for (const c of commentResult.comments) {
            const cAuthor = c.user_info?.nickname || '匿名';
            const cContent = c.content || '';
            const cLikes = c.like_count || 0;
            console.log(`  ${chalk.cyan(cAuthor)}: ${cContent} ${chalk.gray(`(${cLikes} 赞)`)}`);
          }
        }
      } catch (err) {
        console.log(chalk.gray('评论加载失败: ' + err.message));
      }
    }

    console.log('');
    console.log(chalk.gray(`链接: https://www.xiaohongshu.com/explore/${noteId}`));
  } finally {
    await client.close();
  }
}

module.exports = { run };
