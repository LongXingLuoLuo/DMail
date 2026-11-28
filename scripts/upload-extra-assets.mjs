import { readFile, stat } from 'node:fs/promises';

try {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, RELEASE_ID: releaseId } = process.env;
  if (!token || !repo || !releaseId) throw new Error('GITHUB_TOKEN, GITHUB_REPOSITORY and RELEASE_ID are required');
  if (!/^[^/]+\/[^/]+$/.test(repo) || !/^\d+$/.test(releaseId)) throw new Error('Invalid GITHUB_REPOSITORY or RELEASE_ID');
  const args = process.argv.slice(2);
  const publish = args.includes('--publish');
  const files = args.filter((arg) => arg !== '--publish').map((arg) => {
    const separator = arg.lastIndexOf(':');
    if (separator <= 0 || separator === arg.length - 1) throw new Error(`Invalid file argument: ${arg}`);
    return { path: arg.slice(0, separator), name: arg.slice(separator + 1) };
  });
  if (!files.length) throw new Error('At least one <localPath>:<assetName> argument is required');
  for (const file of files) {
    if (!(await stat(file.path)).isFile()) throw new Error(`Not a file: ${file.path}`);
  }
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'DMail-release',
  };
  async function request(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers } });
    if (!response.ok) throw new Error(`${options.method ?? 'GET'} ${url}: ${response.status} ${response.statusText}: ${await response.text()}`);
    return response;
  }
  const base = `https://api.github.com/repos/${repo}`;
  const release = await (await request(`${base}/releases/${releaseId}`)).json();
  if (release.draft !== true) throw new Error('Release is not a draft; refusing to overwrite or delete assets on a published release');
  const assets = [];
  for (let page = 1; ; page++) {
    const response = await request(`${base}/releases/${releaseId}/assets?per_page=100&page=${page}`);
    const batch = await response.json();
    assets.push(...batch);
    if (batch.length < 100) break;
  }
  for (const file of files) {
    for (const asset of assets.filter((item) => item.name === file.name)) {
      await request(`${base}/releases/assets/${asset.id}`, { method: 'DELETE' });
      assets.splice(assets.indexOf(asset), 1);
    }
    const response = await request(`https://uploads.github.com/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: await readFile(file.path),
    });
    assets.push(await response.json());
    console.log(`Uploaded ${file.name}`);
  }
  if (publish) {
    await request(`${base}/releases/${releaseId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draft: false }),
    });
    console.log(`Published release ${releaseId}`);
  }
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
