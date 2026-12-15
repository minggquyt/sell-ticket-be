const { randomBytes, scrypt } = require('node:crypto');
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

module.exports = { hashPassword };
