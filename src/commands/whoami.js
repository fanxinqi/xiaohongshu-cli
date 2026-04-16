'use strict';

const chalk = require('chalk');
const Table = require('cli-table3');
const config = require('../config');
const { createClient } = require('../client');

async function run(opts) {
  if (opts.list) {
    const rows = config.listProfiles();
    if (!rows.length) {
      console.log(chalk.yellow('尚未登录任何 profile。请执行: xhs login'));
      return;
    }
    const table = new Table({
      head: [chalk.gray('current'), 'profile', 'user_id', 'nickname', 'updated_at'],
    });
    for (const r of rows) {
      table.push([r.current ? chalk.green('*') : '', r.name, r.user_id ?? '', r.nickname ?? '', r.updated_at ?? '']);
    }
    console.log(table.toString());
    return;
  }

  const client = createClient({ profile: opts.profile });
  try {
    const me = await client.whoami();
    const info = {
      profile: opts.profile || config.getCurrentProfileName(),
      user_id: me.user_id,
      nickname: me.nickname,
      red_id: me.red_id,
      desc: me.desc,
    };
    if (opts.json) {
      console.log(JSON.stringify(info, null, 2));
      return;
    }
    console.log(chalk.green(`✔ ${info.nickname} (id=${info.user_id})`));
    console.log(chalk.gray(`profile: ${info.profile}`));
    if (info.red_id) console.log(chalk.gray(`小红书号: ${info.red_id}`));
    if (info.desc) console.log(chalk.gray(`简介: ${info.desc}`));
  } finally {
    await client.close();
  }
}

module.exports = { run };
