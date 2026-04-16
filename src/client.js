'use strict';

const config = require('./config');
const { XiaohongshuClient } = require('./api');

function createClient({ profile } = {}) {
  const p = config.getProfile(profile);
  if (!p || !p.cookie) {
    const name = profile || config.getCurrentProfileName();
    throw new Error(
      `当前 profile "${name}" 未登录。请先执行: xhs login`,
    );
  }
  return new XiaohongshuClient({ cookie: p.cookie });
}

module.exports = { createClient };
