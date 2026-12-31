import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalizePrefix, buildObjectKey, rewriteUpdaterManifest, createAwsV4Headers } from './sync-release-to-r2.mjs';

test('prefix and keys', () => {
  assert.equal(normalizePrefix('/a//b/'), 'a/b');
  assert.equal(buildObjectKey('', 'latest.json'), 'latest.json');
  assert.equal(buildObjectKey(undefined, 'latest.json'), 'dmail/latest.json');
});

const input = { notes: 'notes', platforms: {
  a: { signature: 'sig', url: 'https://example.org/a%20b.exe' },
  b: { url: 'https://api.github.com/repos/a/b/releases/assets/42' }
}};
test('rewrite and deduplicate', () => {
  const { manifest, files } = rewriteUpdaterManifest(input, [{ name: 'a b.exe', id: 42 }], 'v1+', 'https://dl/', '');
  assert.equal(files.length, 1);
  assert.equal(manifest.notes, input.notes);
  assert.equal(manifest.platforms.a.signature, 'sig');
  for (const entry of Object.values(manifest.platforms)) assert.equal(entry.url, 'https://dl/releases/v1%2B/a%20b.exe');
});
test('missing installer', () => {
  assert.throws(() => rewriteUpdaterManifest(input, [], 'v1', 'https://dl'), /Missing installer/);
});
test('SigV4', () => {
  const { path, headers } = createAwsV4Headers({ host: 'example.org', bucket: 'bucket', key: "a/b !'()*+", body: '',
    access: 'id', secret: 'secret', now: new Date('2026-01-01T00:00:00Z') });
  assert.equal(path, '/bucket/a/b%20%21%27%28%29%2A%2B');
  assert.equal(headers.host, 'example.org');
  assert.equal(headers['x-amz-date'], '20260101T000000Z');
  assert.equal(headers['x-amz-content-sha256'], 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.match(headers.Authorization, /^AWS4-HMAC-SHA256 Credential=id\/20260101\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/);
  const binary = createAwsV4Headers({ host: 'example.org', bucket: 'bucket', key: 'installer.exe', body: new Uint8Array([1, 2, 3]).buffer,
    access: 'id', secret: 'secret', now: new Date('2026-01-01T00:00:00Z') });
  assert.equal(binary.headers['x-amz-content-sha256'], '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81');
});
test('skip without credentials', () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./sync-release-to-r2.mjs', import.meta.url)), '--latest', '--skip-if-unconfigured'], { env: {}, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Skipping sync/);
});
