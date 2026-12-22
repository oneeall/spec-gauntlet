import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Convert a POSIX path glob (supporting `*`, `**`, `?`) into a RegExp.
 */
export function globToRegExp(glob) {
  const normalized = path.posix.normalize(glob.replaceAll('\\', '/')).replace(/^\.\//, '');
  let regexStr = '^';
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          regexStr += '(?:.*/)?';
          i += 2;
        } else {
          regexStr += '.*';
          i += 1;
        }
      } else {
        regexStr += '[^/]*';
      }
    } else if (ch === '?') {
      regexStr += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
  }
  regexStr += '$';
  return new RegExp(regexStr);
}

export function matchesScope(relativeFile, scopePatterns) {
  if (!scopePatterns || scopePatterns.length === 0) return true;
  const normalized = path.posix.normalize(relativeFile.replaceAll('\\', '/')).replace(/^\.\//, '');
  if (normalized.startsWith('..') || path.isAbsolute(relativeFile)) return false;
  return scopePatterns.some((pattern) => globToRegExp(pattern).test(normalized));
}

/**
 * Inspect git working-tree changes inside the stack's source roots and verify
 * every modified/untracked file matches `# @scope:` (when scope patterns exist).
 */
export function checkGitScopeLock({ projectRoot, scopePatterns, sourceRoots = ['lib/', 'src/', 'app/'] }) {
  if (!scopePatterns || scopePatterns.length === 0) {
    return { enforced: false, mode: 'open (greenfield)', violations: [], checkedFiles: [] };
  }

  const git = spawnSync(
    'git',
    ['status', '--porcelain', '--untracked-files=all', '--', ...sourceRoots],
    { cwd: projectRoot, encoding: 'utf8' },
  );

  if (git.status !== 0) {
    return {
      enforced: false,
      mode: 'skipped (not a git repo)',
      violations: [],
      checkedFiles: [],
    };
  }

  const lines = (git.stdout || '').trim().split('\n').filter(Boolean);
  const checkedFiles = [];
  const violations = [];

  for (const rawLine of lines) {
    if (rawLine.length < 4) continue;
    // Handle renames: `R  old -> new`
    let rel = rawLine.slice(3).trim();
    if (rel.includes(' -> ')) {
      rel = rel.split(' -> ').pop().trim();
    }
    rel = rel.replace(/^"|"$/g, '').replaceAll('\\', '/');

    // Normalize relative to projectRoot when git repo root is a parent folder
    for (const root of sourceRoots) {
      const idx = rel.indexOf(root);
      if (idx > 0) {
        rel = rel.slice(idx);
        break;
      }
    }

    checkedFiles.push(rel);
    if (!matchesScope(rel, scopePatterns)) {
      violations.push(rel);
    }
  }

  return {
    enforced: true,
    mode: 'locked',
    checkedFiles,
    violations,
  };
}
