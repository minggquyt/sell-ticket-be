const createPayOS = () => {
  const { PAYOS_CLIENT_ID: clientId, PAYOS_API_KEY: apiKey, PAYOS_CHECKSUM_KEY: checksumKey } = process.env;
  if (![clientId, apiKey, checksumKey].every((key) => key?.trim())) return null;
  const { PayOS } = require('@payos/node');
  return new PayOS({ clientId, apiKey, checksumKey, timeout: 6000, maxRetries: 0, logLevel: 'off' });
};

const frontendOrigin = () => {
  const production = process.env.NODE_ENV === 'production';
  const value = process.env.FRONTEND_ORIGIN || (production ? '' : 'http://localhost:5173');
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
    || (url.protocol !== 'https:' && (production || url.protocol !== 'http:'))) return null;
  return url.origin;
};

module.exports = { createPayOS, frontendOrigin };
