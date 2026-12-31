import { createHash, createHmac } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function normalizePrefix(prefix = 'dmail') {
  return prefix.split('/').filter(Boolean).join('/');
}

export function buildObjectKey(prefix, ...parts) {
  return [normalizePrefix(prefix), ...parts].filter(Boolean).join('/');
}

function encodePath(path) {
  return path.split('/').map(segment => {
    if (segment === '.' || segment === '..') throw new Error('Invalid path segment');
    return encodeURIComponent(segment).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  }).join('/');
}

export function rewriteUpdaterManifest(input, assets, tag, base, prefix) {
  const manifest = structuredClone(input);
  const files = new Map();
  if (!Object.keys(manifest.platforms ?? {}).length) throw new Error('Missing updater platforms');
  for (const entry of Object.values(manifest.platforms)) {
    const name = decodeURIComponent(new URL(entry.url).pathname.split('/').pop());
    const url = new URL(entry.url);
    const byId = url.hostname === 'api.github.com' && url.pathname.includes('/releases/assets/');
    const asset = assets.find(item => byId ? String(item.id) === name : item.name === name);
    if (!asset || name === 'latest.json') throw new Error('Missing installer asset: ' + name);
    const key = buildObjectKey(prefix, 'releases', tag, asset.name);
    files.set(asset.name, { asset, key });
    entry.url = base.replace(/\/+$/, '') + '/' + encodePath(key);
  }
  return { manifest, files: [...files.values()] };
}

const hash = data => createHash('sha256').update(data instanceof ArrayBuffer ? new Uint8Array(data) : data).digest('hex');
const mac = (key, data) => createHmac('sha256', key).update(data).digest();

export function createAwsV4Headers({ host, bucket, key, body, access, secret, now = new Date() }) {
  const path = '/' + encodePath(bucket + '/' + key);
  const date = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = date.slice(0, 8);
  const scope = day + '/auto/s3/aws4_request';
  const digest = hash(body);
  const headers = { host, 'x-amz-content-sha256': digest, 'x-amz-date': date };
  const signed = Object.keys(headers).join(';');
  const canonical = Object.entries(headers).map(([k,v]) => k + ':' + v + '\n').join('');
  const request = ['PUT', path, '', canonical, signed, digest].join('\n');
  const algorithm = 'AWS4-HMAC-SHA256';
  const message = [algorithm, date, scope, hash(request)].join('\n');
  const signingKey = [day, 'auto', 's3', 'aws4_request'].reduce(mac, 'AWS4' + secret);
  const signature = mac(signingKey, message).toString('hex');
  headers.Authorization = algorithm + ' Credential=' + access + '/' + scope + ', SignedHeaders=' + signed + ', Signature=' + signature;
  return { path, headers };
}

async function checked(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(url + ' HTTP ' + response.status + ': ' + await response.text());
  return response;
}

async function main() {
  const env = process.env;
  const args = process.argv.slice(2);
  const dry = args.includes('--dry-run');
  const selectors = args.filter(arg => !['--dry-run', '--skip-if-unconfigured'].includes(arg));
  const [mode, value] = selectors;
  let route;
  if (mode === '--latest' && selectors.length === 1) route = 'latest';
  if (selectors.length === 2 && mode === '--release-id' && /^\d+$/.test(value)) route = value;
  if (selectors.length === 2 && mode === '--tag' && value && !value.startsWith('--')) route = 'tags/' + encodeURIComponent(value);
  if (!route) throw new Error('Choose one of --latest, --tag <tag>, --release-id <id>');
  const missing = ['R2_ACCOUNT_ID','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','R2_BUCKET'].filter(k => !env[k]?.trim());
  if (missing.length && (!dry || args.includes('--skip-if-unconfigured'))) {
    const message = 'Missing R2 configuration: ' + missing.join(', ');
    if (!args.includes('--skip-if-unconfigured')) throw new Error(message);
    return console.log('Skipping sync. ' + message);
  }
  const repo = env.GITHUB_REPOSITORY || 'LongXingLuoLuo/DMail';
  const api = 'https://api.github.com/repos/' + repo + '/releases/';
  const get = (route, Accept) => checked(api + route, {
    headers: { Accept, ...(env.GITHUB_TOKEN && { Authorization: 'Bearer ' + env.GITHUB_TOKEN }) }
  });
  const release = await (await get(route, 'application/vnd.github+json')).json();
  if (release.draft || release.prerelease) return console.log('Skipping draft or prerelease', release.tag_name);
  const latest = release.assets.find(a => a.name === 'latest.json');
  if (!latest) throw new Error('Missing latest.json in ' + release.tag_name);
  const download = asset => get('assets/' + asset.id, 'application/octet-stream');
  const prefix = normalizePrefix(env.R2_PREFIX);
  const { manifest, files } = rewriteUpdaterManifest(await (await download(latest)).json(),
    release.assets, release.tag_name, env.R2_PUBLIC_BASE_URL || 'https://dl.longxingluoluo.com', prefix);
  const json = JSON.stringify(manifest, null, 2);
  const latestKey = buildObjectKey(prefix, 'latest.json');
  if (dry) {
    for (const file of files) console.log(file.key);
    return console.log(latestKey, json);
  }
  async function put(key, body, type, cache) {
    const host = env.R2_ACCOUNT_ID.trim() + '.r2.cloudflarestorage.com';
    const { path, headers } = createAwsV4Headers({ host, bucket: env.R2_BUCKET.trim(), key, body,
      access: env.R2_ACCESS_KEY_ID.trim(), secret: env.R2_SECRET_ACCESS_KEY.trim() });
    await checked('https://' + host + path, { method: 'PUT', redirect: 'error', body,
      headers: { ...headers, 'Content-Type': type, 'Cache-Control': cache } });
    console.log('Uploaded', key);
  }
  for (const { asset, key } of files) {
    await put(key, new Uint8Array(await (await download(asset)).arrayBuffer()), 'application/octet-stream', 'public, max-age=31536000, immutable');
  }
  await put(latestKey, json, 'application/json; charset=utf-8', 'public, max-age=60');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.message, error.cause?.message ?? '');
    process.exitCode = 1;
  });
}
