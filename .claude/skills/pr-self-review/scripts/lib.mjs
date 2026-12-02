// Shared helpers for the pr-self-review scripts. Node >= 22, no dependencies.
// READ-ONLY with respect to the code: the only writes go to .devdigest/self-review/.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Run a command without a shell (paths contain spaces). Returns stdout as a string. */
export function sh(cmd, args, { cwd, allowFail = false, input } = {}) {
  try {
    return execFileSync(cmd, args, {
      cwd,
      input,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (err) {
    if (allowFail) return null;
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    throw new Error(`${cmd} ${args.join(' ')} failed: ${stderr || err.message}`);
  }
}

export const repoRoot = () => sh('git', ['rev-parse', '--show-toplevel']).trim();

export const sha256 = (...parts) => {
  const h = createHash('sha256');
  for (const p of parts) h.update(typeof p === 'string' ? p : JSON.stringify(p)).update('\0');
  return h.digest('hex');
};

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[key] = next; i++; } else out[key] = true;
  }
  return out;
}

export function currentBranch(root) {
  const b = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }).trim();
  return b === 'HEAD' ? `detached-${sh('git', ['rev-parse', '--short', 'HEAD'], { cwd: root }).trim()}` : b;
}

/** Per-branch state directory (gitignored). */
export function stateDir(root, branch = currentBranch(root)) {
  const slug = branch.replace(/[^A-Za-z0-9._-]+/g, '_');
  const dir = path.join(root, '.devdigest', 'self-review', slug);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function resolveBase(root, baseArg) {
  const candidates = baseArg ? [baseArg] : ['origin/main', 'main'];
  for (const ref of candidates) {
    const ok = sh('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: root, allowFail: true });
    if (!ok) continue;
    const mb = sh('git', ['merge-base', 'HEAD', ref], { cwd: root, allowFail: true });
    if (mb) return { ref, sha: mb.trim() };
  }
  throw new Error(`Cannot resolve a base ref (tried ${candidates.join(', ')}). Pass --base <ref>.`);
}

// Files that never get reviewed (generated / vendored output / our own state).
const IGNORED = [
  /(^|\/)node_modules(\/|$)/,
  /(^|\/)(dist|build|out|coverage|\.next)\//,
  /\.tsbuildinfo$/,
  /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/,
  /^\.devdigest\//,
  /^server\/src\/db\/migrations\/meta\/\d+_snapshot\.json$/,
];
export const isIgnored = (p) => IGNORED.some((re) => re.test(p));

const PACKAGES = ['client', 'server', 'reviewer-core', 'e2e'];
export const packageOf = (p) => PACKAGES.find((pkg) => p === pkg || p.startsWith(`${pkg}/`)) ?? 'root';

/**
 * All local changes vs base: committed on the branch + staged + unstaged + untracked.
 * `git diff <base>` compares the base commit with the WORKING TREE, so it covers the first three.
 */
export function listChanges(root, baseSha) {
  const files = [];
  const raw = sh('git', ['diff', '--name-status', '-M', '-z', baseSha], { cwd: root });
  const parts = raw.split('\0').filter(Boolean);
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++];
    if (status.startsWith('R') || status.startsWith('C')) {
      const oldPath = parts[i++];
      const p = parts[i++];
      files.push({ path: p, oldPath, status: 'R' });
    } else {
      files.push({ path: parts[i++], status: status[0] });
    }
  }
  const untracked = sh('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: root })
    .split('\0')
    .filter(Boolean);
  for (const p of untracked) files.push({ path: p, status: 'A', untracked: true });

  const numstat = new Map();
  for (const line of sh('git', ['diff', '--numstat', '-M', baseSha], { cwd: root }).split('\n')) {
    const m = line.match(/^(\S+)\t(\S+)\t(.+)$/);
    if (!m) continue;
    // rename form: "old => new" or "dir/{old => new}/file"
    let p = m[3];
    const brace = p.match(/^(.*)\{(.*) => (.*)\}(.*)$/);
    if (brace) p = `${brace[1]}${brace[3]}${brace[4]}`.replace(/\/\//g, '/');
    else if (p.includes(' => ')) p = p.split(' => ')[1];
    numstat.set(p, { added: m[1] === '-' ? 0 : Number(m[1]), deleted: m[2] === '-' ? 0 : Number(m[2]), binary: m[1] === '-' });
  }

  return files
    .filter((f) => !isIgnored(f.path))
    .map((f) => {
      const abs = path.join(root, f.path);
      let stats = numstat.get(f.path);
      if (!stats && f.untracked) {
        // symlinks and non-regular files are treated as binary (never read, never reviewed)
        const regular = existsSync(abs) && lstatSync(abs).isFile();
        if (!regular) return { ...f, package: packageOf(f.path), added: 0, deleted: 0, binary: true };
        const buf = readFileSync(abs);
        const binary = buf.includes(0);
        stats = { added: binary ? 0 : buf.toString('utf8').split('\n').length, deleted: 0, binary };
      }
      return { ...f, package: packageOf(f.path), ...(stats ?? { added: 0, deleted: 0, binary: false }) };
    });
}

/** blob hash of the working-tree file (or 'DELETED'). */
export function workBlobs(root, paths) {
  const present = paths.filter((p) => existsSync(path.join(root, p)) && statSync(path.join(root, p)).isFile());
  const out = new Map(paths.map((p) => [p, 'DELETED']));
  if (present.length) {
    const hashes = sh('git', ['hash-object', '--stdin-paths'], { cwd: root, input: present.join('\n') + '\n' })
      .trim()
      .split('\n');
    present.forEach((p, i) => out.set(p, hashes[i]));
  }
  return out;
}

export function baseBlob(root, baseSha, p) {
  const r = sh('git', ['rev-parse', '--verify', '--quiet', `${baseSha}:${p}`], { cwd: root, allowFail: true });
  return r ? r.trim() : 'ABSENT';
}

/**
 * Canonical hash of "what would go into the PR": base commit + working-tree content of every
 * changed path. Independent of whether a change is committed, staged or untracked, so a review
 * done before `git commit` stays valid after it.
 */
export function computeDiffHash(root, baseSha, files) {
  const paths = [...new Set(files.flatMap((f) => (f.oldPath ? [f.path, f.oldPath] : [f.path])))].sort();
  const blobs = workBlobs(root, paths);
  return sha256(baseSha, paths.map((p) => `${p}:${blobs.get(p)}`).join('\n'));
}

/** Unified diff for one file (synthesised for untracked files). */
export function fileDiff(root, baseSha, f) {
  if (f.binary) return '';
  if (f.untracked) {
    const abs = path.join(root, f.path);
    const text = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
    const lines = text.split('\n');
    return `--- /dev/null\n+++ b/${f.path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`;
  }
  const args = ['diff', '-U5', '-M', baseSha, '--'];
  if (f.oldPath) args.push(f.oldPath);
  args.push(f.path);
  return sh('git', args, { cwd: root, allowFail: true }) ?? '';
}

/** New-side line ranges touched by a diff + the added lines themselves. */
export function parseHunks(diffText) {
  const touched = [];
  const added = [];
  let newLine = 0;
  for (const line of diffText.split('\n')) {
    const h = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (h) { newLine = Number(h[1]); continue; }
    if (!newLine) continue;
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) {
      added.push({ line: newLine, text: line.slice(1) });
      const last = touched[touched.length - 1];
      if (last && last[1] >= newLine - 1) last[1] = newLine; else touched.push([newLine, newLine]);
      newLine++;
    } else if (line.startsWith('-')) {
      // deletion: mark the line it was removed before as touched
      const last = touched[touched.length - 1];
      if (!(last && last[1] >= newLine - 1)) touched.push([Math.max(1, newLine), Math.max(1, newLine)]);
    } else if (line.startsWith(' ')) newLine++;
  }
  return { touched, added };
}

/** Minimal glob → RegExp: **, *, ?, {a,b}. Paths are repo-relative with '/'. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = glob.indexOf('}', i);
      re += `(?:${glob.slice(i + 1, end).split(',').map((s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('|')})`;
      i = end;
    } else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export const matchesAny = (p, globs = []) => globs.some((g) => globToRegExp(g).test(p));

/** Hash of every file in a directory tree (skill content → cache invalidation). */
export function dirHash(dir) {
  if (!existsSync(dir)) return 'MISSING';
  const entries = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const abs = path.join(d, name);
      if (statSync(abs).isDirectory()) walk(abs);
      else entries.push(`${path.relative(dir, abs)}:${sha256(readFileSync(abs))}`);
    }
  };
  walk(dir);
  return sha256(entries.join('\n'));
}

export const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
export const writeJson = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

/** Stable finding id: survives line shifts because it hashes the quoted code, not the line number. */
export function findingId(f) {
  const evidence = String(f.evidence ?? f.title ?? '').replace(/\s+/g, ' ').trim();
  return sha256(f.rule ?? '', f.file ?? '', evidence).slice(0, 10);
}

export const SEVERITIES = ['critical', 'major', 'minor', 'nit'];
export const severityRank = (s) => {
  const i = SEVERITIES.indexOf(s);
  return i === -1 ? SEVERITIES.length : i;
};
