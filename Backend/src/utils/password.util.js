const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);

// OWASP scrypt profile: 16 MiB per operation, with a CPU cost of p=5.
const hashPassword = async (password) => {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 5,
    maxmem: 32 * 1024 * 1024,
  });

  return `scrypt$16384$8$5$${salt.toString('hex')}$${key.toString('hex')}`;
};

const verifyPassword = async (password, encodedHash) => {
  // Only accept the bounded profile emitted by hashPassword. An absent or malformed
  // hash still incurs the same derivation cost, including unknown-email logins.
  const match = typeof encodedHash === 'string'
    ? /^scrypt\$16384\$8\$5\$([a-f0-9]{32})\$([a-f0-9]{128})$/i.exec(encodedHash)
    : null;
  const salt = match ? Buffer.from(match[1], 'hex') : Buffer.alloc(16);
  const expected = match ? Buffer.from(match[2], 'hex') : Buffer.alloc(64);
  const actual = await deriveKey(password, salt, 64, {
    N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024,
  });
  const matches = timingSafeEqual(actual, expected);
  return Boolean(match) && matches;
};

module.exports = { hashPassword, verifyPassword };
