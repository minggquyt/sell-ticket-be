const jwt = require('jsonwebtoken');
const { createHttpError } = require('./http-error.util');

const getTokenConfig = () => {
  const secret = process.env.JWT_SECRET;
  const rawExpiry = process.env.JWT_EXPIRES_IN || '7d';
  const expiry = /^([1-9]\d*)([smhd])?$/.exec(rawExpiry);
  const factors = { s: 1, m: 60, h: 3600, d: 86400 };
  const expiresIn = expiry ? Number(expiry[1]) * factors[expiry[2] || 's'] : NaN;
  if (typeof secret !== 'string' || !secret.trim() || Buffer.byteLength(secret) < 32
    || (process.env.NODE_ENV === 'production' && secret.startsWith('sell-ticket-local-'))
    || !Number.isSafeInteger(expiresIn) || expiresIn < 1) {
    throw createHttpError(500, 'JWT_CONFIG_ERROR', 'JWT configuration is invalid.');
  }

  return { secret, expiresIn };
};

const signAccessToken = (user) => {
  const { secret, expiresIn } = getTokenConfig();
  return jwt.sign({ role: user.role }, secret, {
    algorithm: 'HS256',
    subject: user.id,
    expiresIn,
  });
};

module.exports = { signAccessToken, getTokenConfig };
