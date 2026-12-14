// Connects maintenance and test scripts to a scratch database (doon_test or doon_replay_*) on the approved local
// validation server only. The production project and any non-local host are refused.
//   DOON_TEST_DB_APPROVAL_FILE  the owner-approved local server file (host must be localhost)
//   DOON_LOCAL_DB_USER          local administrator login (default postgres)
//   DOON_LOCAL_DB_PASSWORD      its password
const fs = require('node:fs');
const tls = require('node:tls');
const { LOCAL_HOST, ValidationError, assertLocalServer, validateDatabase } = require('./validation-db');

async function localScratchClient(Client, database, { env = process.env, readFile = fs.readFileSync, lookup, ...options } = {}) {
  validateDatabase(database);
  if (!env.DOON_TEST_DB_APPROVAL_FILE || !env.DOON_LOCAL_DB_PASSWORD) {
    throw new ValidationError('DOON_TEST_DB_APPROVAL_FILE and DOON_LOCAL_DB_PASSWORD are required');
  }
  let approval;
  try {
    approval = JSON.parse(readFile(env.DOON_TEST_DB_APPROVAL_FILE, 'utf8'));
  } catch {
    throw new ValidationError('Cannot read the owner-approved validation configuration');
  }
  const { host, port, fingerprint256, caFile } = approval ?? {};
  if (host !== LOCAL_HOST || !Number.isInteger(port)) {
    throw new ValidationError('Scratch databases run only on the local server; non-local hosts are refused');
  }
  await assertLocalServer(host, lookup);
  return new Client({
    ...options, host, port, database,
    user: env.DOON_LOCAL_DB_USER || 'postgres',
    password: env.DOON_LOCAL_DB_PASSWORD,
    ssl: {
      rejectUnauthorized: true,
      servername: host,
      ca: caFile ? readFile(caFile, 'utf8') : undefined,
      checkServerIdentity: (_name, cert) => tls.checkServerIdentity(host, cert)
        ?? (cert.fingerprint256 === fingerprint256 ? undefined : new Error('Unapproved validation certificate')),
    },
  });
}

module.exports = { localScratchClient };
