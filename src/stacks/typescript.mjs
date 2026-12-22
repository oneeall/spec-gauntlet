import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

function run(cmd, args, cwd) {
  return spawnSync(cmd, args, { cwd, encoding: 'utf8' });
}

async function readPkg(projectRoot) {
  try {
    return JSON.parse(await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8'));
  } catch {
    return {};
  }
}

export const typescriptAdapter = {
  name: 'typescript',
  sourceRoots: ['src/'],
  sourceExtensions: ['.ts', '.tsx', '.js', '.mjs'],

  async runCoderGate(ctx) {
    const errors = [];
    const { projectRoot } = ctx;
    const pkg = await readPkg(projectRoot);
    const res = pkg.scripts?.test
      ? run('npm', ['test'], projectRoot)
      : run(process.execPath, ['--disable-warning=ExperimentalWarning', '--test'], projectRoot);
    if (res.status !== 0) {
      errors.push(`Unit test suite failed (exit=${res.status}).`);
      errors.push(...`${res.stdout}\n${res.stderr}`.trim().split('\n').slice(-10));
    }
    return { summary: 'TS/JS unit tests green', errors };
  },

  async runCleanerGate(ctx) {
    const errors = [];
    const { projectRoot, scopedSourceFiles } = ctx;
    for (const rel of scopedSourceFiles) {
      const content = await fs.readFile(path.join(projectRoot, rel), 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/\bconsole\.log\s*\(|\bdebugger\b/.test(line)) {
          errors.push(`${rel}:${idx + 1} Debug statement is forbidden.`);
        }
        if (/\b(TODO|FIXME)\b/.test(line)) {
          errors.push(`${rel}:${idx + 1} Unresolved TODO/FIXME marker found.`);
        }
      });
    }
    return { summary: 'Static cleanliness checks passed', errors };
  },

  async runHardenerGate(ctx) {
    const errors = [];
    const { projectRoot, hardeningMode } = ctx;
    const pkg = await readPkg(projectRoot);
    const hasStryker = Boolean(pkg.devDependencies?.['@stryker-mutator/core']);

    if (hasStryker && hardeningMode !== 'coverage_plus_audit') {
      const stryker = run('npx', ['stryker', 'run'], projectRoot);
      if (stryker.status !== 0) {
        errors.push(`Stryker mutation test failed (exit=${stryker.status}).`);
      }
      return {
        summary: 'Stryker mutation suite passed',
        errors,
        enforceCoverage: false,
        mutationResult: { mode: 'stryker', status: errors.length === 0 ? 'passed' : 'failed' },
      };
    }

    const cov = run(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', '--test', '--experimental-test-coverage'],
      projectRoot,
    );
    if (cov.status !== 0) {
      errors.push(`Coverage test run failed (exit=${cov.status}).`);
    }
    return {
      summary: 'Coverage test suite passed (client-safe fallback: Stryker not installed)',
      errors,
      enforceCoverage: false,
      mutationResult: {
        mode: 'coverage_plus_audit',
        recommendedTool: '@stryker-mutator/core',
        installCommand: 'npm i -D @stryker-mutator/core',
      },
    };
  },

  async runQaGate(ctx) {
    const errors = [];
    const { projectRoot } = ctx;
    const pkg = await readPkg(projectRoot);
    if (pkg.scripts?.['test:e2e']) {
      const e2e = run('npm', ['run', 'test:e2e'], projectRoot);
      if (e2e.status !== 0) {
        errors.push(`npm run test:e2e failed (exit=${e2e.status}).`);
      }
    }
    if (pkg.scripts?.build) {
      const b = run('npm', ['run', 'build'], projectRoot);
      if (b.status !== 0) {
        errors.push(`npm run build failed (exit=${b.status}).`);
      }
    }
    return { summary: 'E2E + build verification passed', errors };
  },
};
