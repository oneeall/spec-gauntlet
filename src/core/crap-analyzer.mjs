import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Compute Uncle Bob's CRAP (Change Risk Anti-Patterns) score:
 *   CRAP = complexity^2 * (1 - coverage)^3 + complexity
 * where coverage is a ratio in [0, 1].
 */
export function computeCrap(complexity, coverageRatio) {
  const c = Math.max(1, complexity);
  const cov = Math.min(1, Math.max(0, coverageRatio));
  const raw = c * c * Math.pow(1 - cov, 3) + c;
  return Math.round(raw * 100) / 100;
}

/**
 * Parse LCOV file into Map<normalizedRelPath, Map<lineNo, hits>>.
 */
export async function parseLcovFile(lcovPath) {
  const map = new Map();
  let raw;
  try {
    raw = await fs.readFile(lcovPath, 'utf8');
  } catch {
    return map;
  }

  let currentFile = null;
  let lineHits = null;

  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('SF:')) {
      let rel = line.slice(3).trim().replaceAll('\\', '/');
      for (const marker of ['lib/', 'src/', 'app/']) {
        const idx = rel.indexOf(marker);
        if (idx >= 0) {
          rel = rel.slice(idx);
          break;
        }
      }
      currentFile = rel;
      lineHits = new Map();
    } else if (line.startsWith('DA:') && lineHits) {
      const [ln, hits] = line.slice(3).split(',');
      const lineNo = Number.parseInt(ln, 10);
      const count = Number.parseInt(hits, 10);
      if (Number.isFinite(lineNo) && Number.isFinite(count)) {
        lineHits.set(lineNo, count);
      }
    } else if (line === 'end_of_record' && currentFile && lineHits) {
      map.set(currentFile, lineHits);
      currentFile = null;
      lineHits = null;
    }
  }
  return map;
}

/**
 * Parse pytest-cov JSON (`coverage.json`) into Map<normalizedRelPath, Map<lineNo, hits>>.
 */
export async function parsePytestCoverageJson(jsonPath) {
  const map = new Map();
  let data;
  try {
    data = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
  } catch {
    return map;
  }

  const files = data?.files || {};
  for (const [filePath, info] of Object.entries(files)) {
    const rel = filePath.replaceAll('\\', '/').replace(/^\.\//, '');
    const lineHits = new Map();
    for (const ln of info.executed_lines || []) lineHits.set(ln, 1);
    for (const ln of info.missing_lines || []) lineHits.set(ln, 0);
    map.set(rel, lineHits);
  }
  return map;
}

function stripLineComments(code, lang) {
  if (lang === 'python') {
    return code.replace(/#.*$/gm, '');
  }
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/.*$/gm, '');
}

function countBraceLanguageBranches(body) {
  let branches = 0;
  const keywords = /\b(if|for|while|catch|case)\b/g;
  const logical = /&&|\|\||\?\?/g;
  const ternary = /\?[^?.:\n]+:/g;
  branches += (body.match(keywords) || []).length;
  branches += (body.match(logical) || []).length;
  branches += (body.match(ternary) || []).length;
  return 1 + branches;
}

function countPythonBranches(body) {
  let branches = 0;
  const keywords = /\b(if|elif|for|while|except|and|or)\b/g;
  branches += (body.match(keywords) || []).length;
  return 1 + branches;
}

function extractBraceFunctions(source) {
  const clean = stripLineComments(source, 'brace');
  const lines = clean.split('\n');
  const functions = [];

  // Match Dart/TS/JS function or method headers ending with `{`
  const fnRegex =
    /^\s*(?:(?:export|default|async|static|override|public|private|protected)\s+)*(?:(?:function)\s+([A-Za-z_$][A-Za-z0-9_$]*)|(?:[A-Za-z_<>?[\],\s]+?)\s+([A-Za-z_$][A-Za-z0-9_$]*))\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^{=]+)?(?:\s*async\*?)?\s*\{/;
  const skipKeywords = new Set(['if', 'for', 'while', 'switch', 'catch', 'else', 'try', 'class', 'enum', 'return']);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = line.match(fnRegex);
    if (!match) continue;
    const name = (match[1] || match[2] || '').trim();
    if (!name || skipKeywords.has(name)) continue;

    // Walk balanced braces to find function end
    let depth = 0;
    let started = false;
    let endIdx = i;
    const bodyLines = [];
    for (let j = i; j < lines.length; j += 1) {
      const current = lines[j];
      bodyLines.push(current);
      for (const ch of current) {
        if (ch === '{') {
          depth += 1;
          started = true;
        } else if (ch === '}') {
          depth -= 1;
        }
      }
      if (started && depth <= 0) {
        endIdx = j;
        break;
      }
    }

    functions.push({
      name,
      startLine: i + 1,
      endLine: endIdx + 1,
      complexity: countBraceLanguageBranches(bodyLines.join('\n')),
    });
  }

  return functions;
}

function extractPythonFunctions(source) {
  const clean = stripLineComments(source, 'python');
  const lines = clean.split('\n');
  const functions = [];

  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (!match) continue;
    const baseIndent = match[1].length;
    const name = match[2];

    let endIdx = i;
    const bodyLines = [lines[i]];
    for (let j = i + 1; j < lines.length; j += 1) {
      const ln = lines[j];
      if (!ln.trim()) {
        bodyLines.push(ln);
        continue;
      }
      const indent = ln.match(/^(\s*)/)[1].length;
      if (indent <= baseIndent) break;
      bodyLines.push(ln);
      endIdx = j;
    }

    functions.push({
      name,
      startLine: i + 1,
      endLine: endIdx + 1,
      complexity: countPythonBranches(bodyLines.join('\n')),
    });
  }

  return functions;
}

function computeLineCoverageRatio(lineHits, startLine, endLine) {
  if (!lineHits || lineHits.size === 0) return null;
  let total = 0;
  let hit = 0;
  for (const [ln, count] of lineHits.entries()) {
    if (ln >= startLine && ln <= endLine) {
      total += 1;
      if (count > 0) hit += 1;
    }
  }
  if (total === 0) return null;
  return hit / total;
}

/**
 * Analyze cyclomatic complexity + CRAP scores for a list of source files.
 */
export async function analyzeFilesCrap({
  projectRoot,
  files,
  coverageMap = new Map(),
  maxComplexity = 10,
  maxCrap = 30,
}) {
  const reports = [];
  const violations = [];

  for (const rel of files) {
    const ext = path.extname(rel).toLowerCase();
    if (!['.dart', '.py', '.ts', '.tsx', '.js', '.mjs'].includes(ext)) continue;

    let source;
    try {
      source = await fs.readFile(path.resolve(projectRoot, rel), 'utf8');
    } catch {
      continue;
    }

    const fns = ext === '.py' ? extractPythonFunctions(source) : extractBraceFunctions(source);
    const normalizedRel = rel.replaceAll('\\', '/').replace(/^\.\//, '');
    const lineHits = coverageMap.get(normalizedRel) || null;

    for (const fn of fns) {
      const covRatio = computeLineCoverageRatio(lineHits, fn.startLine, fn.endLine);
      // If coverage isn't available yet (e.g. Gate 3 run standalone), evaluate pure complexity
      // and treat coverage as 1.0 for CRAP unless coverageMap had data for this file.
      const effectiveCov = covRatio === null ? (lineHits ? 1.0 : 1.0) : covRatio;
      const crap = computeCrap(fn.complexity, effectiveCov);

      const entry = {
        file: normalizedRel,
        name: fn.name,
        line: fn.startLine,
        complexity: fn.complexity,
        coveragePct: covRatio === null ? null : Math.round(covRatio * 1000) / 10,
        crap,
      };
      reports.push(entry);

      if (fn.complexity > maxComplexity) {
        violations.push(
          `${normalizedRel}:${fn.startLine} "${fn.name}" cyclomatic complexity is ${fn.complexity} (max allowed: ${maxComplexity}).`,
        );
      }
      if (covRatio !== null && crap >= maxCrap) {
        violations.push(
          `${normalizedRel}:${fn.startLine} "${fn.name}" CRAP score is ${crap} (complexity=${fn.complexity}, coverage=${entry.coveragePct}%, threshold: < ${maxCrap}).`,
        );
      }
    }
  }

  return { reports, violations };
}

export function summarizeFileCoverage(coverageMap, targetFiles) {
  const summary = {};
  for (const rel of targetFiles) {
    const normalizedRel = rel.replaceAll('\\', '/').replace(/^\.\//, '');
    const lineHits = coverageMap.get(normalizedRel);
    if (!lineHits || lineHits.size === 0) continue;
    let total = 0;
    let hit = 0;
    for (const count of lineHits.values()) {
      total += 1;
      if (count > 0) hit += 1;
    }
    summary[normalizedRel] = total === 0 ? 100 : Math.round((hit / total) * 1000) / 10;
  }
  return summary;
}
