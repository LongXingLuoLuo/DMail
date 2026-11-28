import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

try {
  const options = {};
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--check-versions') options.checkVersions = true;
    else if (['--version', '--tag', '--out'].includes(arg)) {
      if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) throw new Error(`Missing value for ${arg}`);
      options[arg.slice(2)] = process.argv[++i];
    } else throw new Error(`Unknown option: ${arg}`);
  }

  const packageVersion = JSON.parse(readFileSync('package.json', 'utf8')).version;
  const version = options.version ?? packageVersion;
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Invalid version: ${version}`);
  if (options.tag && !/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(options.tag)) throw new Error(`Invalid tag: ${options.tag}`);

  if (options.checkVersions) {
    const tauriVersion = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version;
    const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8');
    const packageSection = cargo.match(/^\[package\]\s*(?:\r?\n|$)([\s\S]*?)(?=^\s*\[|$(?![\s\S]))/m)?.[1];
    const cargoVersion = packageSection?.match(/^\s*version\s*=\s*["']([^"']+)["']/m)?.[1];
    const versions = { 'package.json': packageVersion, 'tauri.conf.json': tauriVersion, 'Cargo.toml [package]': cargoVersion };
    if (options.version) versions['--version'] = options.version;
    if (options.tag) versions['--tag'] = options.tag.slice(1);
    if (Object.values(versions).some((value) => !value || value !== packageVersion)) {
      throw new Error(`Version mismatch: ${Object.entries(versions).map(([name, value]) => `${name}=${value ?? '(missing)'}`).join(', ')}`);
    }
  }

  let notes = '';
  if (existsSync('CHANGELOG.md')) {
    const changelog = readFileSync('CHANGELOG.md', 'utf8');
    const escaped = version.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
    const heading = new RegExp(`^##[ \\t]+(?:\\[v?${escaped}\\]|v?${escaped})(?=[ \\t]|$)[^\\r\\n]*(?:\\r?\\n|$)`, 'm');
    const match = heading.exec(changelog);
    if (match) notes = changelog.slice(match.index + match[0].length).split(/^##[ \t]+/m, 1)[0].trim();
  }

  if (!notes) {
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    let head;
    try {
      head = git('rev-parse', '--verify', 'HEAD');
    } catch {
      // An initialized repository may not contain any commits yet.
      git('rev-parse', '--git-dir');
    }
    const tags = head ? git('tag', '--merged', 'HEAD', '--sort=-v:refname', '--list', 'v*').split('\n').filter(Boolean) : [];
    const previous = tags.find((tag) => tag !== (options.tag ?? `v${version}`) && git('rev-list', '-n', '1', tag) !== head);
    const log = head ? git('log', ...(previous ? [`${previous}..HEAD`] : ['HEAD']), '--format=%h%x09%s') : '';
    const groups = [
      ['### ✨ 新功能', []],
      ['### 🐛 问题修复', []],
      ['### ♻️ 优化与重构', []],
      ['### 📝 文档与杂项', []],
    ];
    for (const line of log.split('\n').filter(Boolean)) {
      const tab = line.indexOf('\t');
      const hash = line.slice(0, tab);
      const subject = line.slice(tab + 1);
      const type = subject.match(/^([a-z]+)(?:\([^)]*\))?!?:/i)?.[1].toLowerCase();
      const index = type === 'feat' ? 0 : type === 'fix' ? 1 : ['refactor', 'perf', 'style'].includes(type) ? 2 : 3;
      groups[index][1].push(`- ${subject} (${hash})`);
    }
    notes = groups.filter(([, bullets]) => bullets.length).map(([title, bullets]) => `${title}\n\n${bullets.join('\n')}`).join('\n\n') || `- 版本 v${version} 发布`;
  }
  if (options.out) writeFileSync(options.out, `${notes}\n`, 'utf8');
  else console.log(notes);
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
