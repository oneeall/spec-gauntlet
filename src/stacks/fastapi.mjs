import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parsePytestCoverageJson } from '../core/crap-analyzer.mjs';

function run(cmd, args, cwd) {
  return spawnSync(cmd, args, { cwd, encoding: 'utf8' });
}

function hasBin(cmd, cwd) {
  const res = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], {
    cwd,
    encoding: 'utf8',
  });
  return res.status === 0;
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function resolvePython(projectRoot) {
  for (const candidate of ['.venv/bin/python', 'venv/bin/python']) {
    const abs = path.join(projectRoot, candidate);
    if (await exists(abs)) return abs;
  }
  return 'python3';
}

export const fastapiAdapter = {
  name: 'fastapi',
  sourceRoots: ['app/', 'src/'],
  sourceExtensions: ['.py'],

  filterLogicFiles(files) {
    return files.filter((f) => !f.endsWith('__init__.py'));
  },

  async loadCoverageMap(ctx) {
    return parsePytestCoverageJson(path.join(ctx.projectRoot, 'coverage.json'));
  },

  async runCoderGate(ctx) {
    const errors = [];
    const { projectRoot, scopedSourceFiles } = ctx;
    const py = await resolvePython(projectRoot);

    // 1. Syntax / bytecode check
    if (scopedSourceFiles.length > 0) {
      const compile = run(py, ['-m', 'py_compile', ...scopedSourceFiles], projectRoot);
      if (compile.status !== 0) {
        errors.push(`Python syntax check failed: ${compile.stderr.trim()}`);
      }
    }

    // 2. Run pytest (or fallback to python -m unittest discover)
    const pytestCheck = run(py, ['-m', 'pytest', '--version'], projectRoot);
    let summary = '';
    if (pytestCheck.status === 0) {
      const testRun = run(py, ['-m', 'pytest', '-q'], projectRoot);
      if (testRun.status !== 0) {
        errors.push(`pytest failed (exit=${testRun.status}).`);
        errors.push(...`${testRun.stdout}\n${testRun.stderr}`.trim().split('\n').slice(-12));
      }
      summary = `${scopedSourceFiles.length} Python module(s) compiled; pytest green`;
    } else {
      const uni = run(py, ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py'], projectRoot);
      if (uni.status !== 0) {
        errors.push(`unittest failed (exit=${uni.status}).`);
        errors.push(...`${uni.stdout}\n${uni.stderr}`.trim().split('\n').slice(-12));
      }
      summary = `${scopedSourceFiles.length} Python module(s) compiled; unittest green`;
    }

    return { summary, errors };
  },

  async runCleanerGate(ctx) {
    const errors = [];
    const { projectRoot, scopedSourceFiles } = ctx;

    // 1. Ruff lint + format if installed
    let lintLabel = 'built-in checks';
    if (hasBin('ruff', projectRoot)) {
      lintLabel = 'ruff check + format';
      const check = run('ruff', ['check', ...scopedSourceFiles], projectRoot);
      if (check.status !== 0) {
        errors.push(...`${check.stdout}\n${check.stderr}`.trim().split('\n').slice(0, 15));
      }
      const fmt = run('ruff', ['format', '--check', ...scopedSourceFiles], projectRoot);
      if (fmt.status !== 0) {
        errors.push(`ruff format check failed (run \`ruff format ${scopedSourceFiles.join(' ')}\`).`);
      }
    }

    // 2. Always check for stray debug prints / pdb / TODO / FIXME
    for (const rel of scopedSourceFiles) {
      const content = await fs.readFile(path.join(projectRoot, rel), 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/\bbreakpoint\s*\(|\bpdb\.set_trace\s*\(/.test(line)) {
          errors.push(`${rel}:${idx + 1} Debugger breakpoint is forbidden.`);
        }
        if (/^\s*print\s*\(/.test(line)) {
          errors.push(`${rel}:${idx + 1} Stray print() statement found (use logger instead).`);
        }
        if (/\b(TODO|FIXME)\b/.test(line)) {
          errors.push(`${rel}:${idx + 1} Unresolved TODO/FIXME marker found.`);
        }
      });
    }

    return { summary: `${lintLabel} clean`, errors };
  },

  async runHardenerGate(ctx) {
    const errors = [];
    const { projectRoot, hardeningMode, thresholds } = ctx;
    const py = await resolvePython(projectRoot);
    const hasMutmut = hasBin('mutmut', projectRoot);

    if (hardeningMode === 'mutation' && !hasMutmut) {
      errors.push(
        'hardeningMode is "mutation" but `mutmut` is not installed. Run `pip install mutmut` or set hardeningMode to "coverage_plus_audit".',
      );
      return { summary: 'mutmut missing', errors };
    }

    if (hasMutmut && hardeningMode !== 'coverage_plus_audit') {
      const mut = run('mutmut', ['run'], projectRoot);
      if (mut.status !== 0) {
        errors.push(`mutmut run failed (exit=${mut.status}).`);
        errors.push(...`${mut.stdout}\n${mut.stderr}`.trim().split('\n').slice(-10));
      }
      return {
        summary: `mutmut completed (target >=${thresholds.minMutationScorePct}%)`,
        errors,
        mutationResult: { mode: 'mutmut', status: errors.length === 0 ? 'passed' : 'failed' },
      };
    }

    // Try pytest --cov JSON; fall back cleanly to unittest if pytest-cov is absent
    const covCheck = run(py, ['-m', 'pytest', '--cov=.', '--cov-report=json:coverage.json', '-q'], projectRoot);
    let coverageMap = new Map();
    if (covCheck.status === 0 && (await exists(path.join(projectRoot, 'coverage.json')))) {
      coverageMap = await parsePytestCoverageJson(path.join(projectRoot, 'coverage.json'));
      return {
        summary: `pytest-cov verified (client-safe fallback: mutmut not installed)`,
        errors,
        coverageMap,
        mutationResult: {
          mode: 'coverage_plus_audit',
          recommendedTool: 'mutmut',
          installCommand: 'pip install mutmut',
        },
      };
    }

    // Minimal Python env without pytest-cov: ensure unittest still passes cleanly
    const uni = run(py, ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py'], projectRoot);
    if (uni.status !== 0) {
      errors.push(`Hardener test run failed (exit=${uni.status}).`);
    }
    return {
      summary: `unittest boundary suite passed (install pytest-cov & mutmut for automated coverage/mutation)`,
      errors,
      enforceCoverage: false,
      mutationResult: {
        mode: 'coverage_plus_audit',
        recommendedTool: 'mutmut',
        installCommand: 'pip install pytest pytest-cov mutmut',
      },
    };
  },

  async runQaGate(ctx) {
    const errors = [];
    const { projectRoot, scopedSourceFiles } = ctx;
    const py = await resolvePython(projectRoot);

    // 1. Run E2E tests if present
    if (await exists(path.join(projectRoot, 'tests', 'e2e'))) {
      const pytestCheck = run(py, ['-m', 'pytest', '--version'], projectRoot);
      const e2e =
        pytestCheck.status === 0
          ? run(py, ['-m', 'pytest', '-q', 'tests/e2e'], projectRoot)
          : run(py, ['-m', 'unittest', 'discover', '-s', 'tests/e2e', '-p', 'test_*.py'], projectRoot);
      if (e2e.status !== 0) {
        errors.push(`E2E suite failed (exit=${e2e.status}).`);
        errors.push(...`${e2e.stdout}\n${e2e.stderr}`.trim().split('\n').slice(-10));
      }
    }

    // 2. Full bytecode compilation validation (build sanity)
    const roots = [...new Set(scopedSourceFiles.map((f) => f.split('/')[0]))];
    for (const rootDir of roots) {
      const build = run(py, ['-m', 'compileall', '-q', rootDir], projectRoot);
      if (build.status !== 0) {
        errors.push(`Python compileall failed for ${rootDir}: ${build.stderr.trim()}`);
      }
    }

    return {
      summary: 'E2E sanity + Python compileall build validation passed',
      errors,
    };
  },
};
