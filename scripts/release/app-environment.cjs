const { Buffer } = require('node:buffer');
function appEnvironment(config, env) {
  const selected = env.DOON_APP_ENV || 'development';
  if (!['development', 'staging', 'production'].includes(selected)) throw new Error('Invalid application environment');
  if (selected === 'development') return config;
  const staging = env.DOON_STAGING_PROJECT_REF, production = env.DOON_PRODUCTION_PROJECT_REF;
  if (!/^[a-z]{20}$/.test(staging || '') || !/^[a-z]{20}$/.test(production || '') || staging === production
    || staging === 'etiqisoxcvfiokptdfyd') throw new Error('Distinct backend identities required');
  const expected = selected === 'staging' ? staging : production;
  if (env.EXPO_PUBLIC_SUPABASE_URL !== 'https://' + expected + '.supabase.co') throw new Error('Application backend mismatch');
  const key = env.EXPO_PUBLIC_SUPABASE_KEY || '';
  let publicKey = key.startsWith('sb_publishable_');
  try { publicKey ||= JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon'; } catch { /* Invalid public key. */ }
  if (!publicKey || Object.keys(env).some(k => /^EXPO_PUBLIC_.*(?:SECRET|PASSWORD|SERVICE_ROLE|PRIVATE_KEY)/.test(k))) throw new Error('Client configuration must contain public credentials only');
  if (selected === 'production') return config;
  return { ...config, name: config.name + ' Staging', scheme: 'doon-staging',
    android: { ...config.android, package: 'com.preshious11.doon.staging' },
    ios: { ...config.ios, ...(config.ios?.bundleIdentifier ? { bundleIdentifier: config.ios.bundleIdentifier + '.staging' } : {}) } };
}
module.exports = { appEnvironment };
