'use strict';

const crypto = require('crypto');

function logError(context, err, meta = {}) {
  const errorId = crypto.randomBytes(4).toString('hex');
  const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
  console.error(`[ERR-${errorId}] [${context}]${metaStr}`, err?.stack || err?.message || err);
  return errorId;
}

module.exports = { logError };
