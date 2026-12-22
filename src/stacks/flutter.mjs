import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseLcovFile } from '../core/crap-analyzer.mjs';

function run(cmd, args, cwd) {
  return spawnSync(cmd, args, { cwd, encoding: 'utf8' });
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function hasMutationTestDep(projectRoot) {
  try {
    const pubspec = await fs.readFile(path.join(projectRoot, 'pubspec.yaml'), 'utf8');
    return /^\s*mutation_test\s*:/m.test(pubspec);
  } catch {
    return false;
  }
}

export const flutterAdapter = {
  name: 'flutter',
  sourceRoots: ['lib/'],
  sourceExtensions: ['.dart'],

  filterLogicFiles(files) {
    return files.filter((f) => f !== 'lib/main.dart' && !f.includes('/views/'));
  },

  async loadCoverageMap(ctx) {
    return parseLcovFile(path.join(ctx.projectRoot, 'coverage', 'lcov.info'));
  },

  async runCoderGate(ctx) {
    const errors = [];
    const { projectRoot, scopedSourceFiles } = ctx;

    // 1. Compile/typecheck scoped Dart files (allow info/warning for Stage 3)
    const analyze = run('dart', ['analyze', '--no-fatal-warnings', ...scopedSourceFiles], projectRoot);
    if (analyze.status !== 0) {
      errors.push('`dart analyze` reported compile/type errors:');
      errors.push(
        ...`${analyze.stdout}\n${analyze.stderr}`
          .trim()
          .split('\n')
          .filter(Boolean)
          .slice(0, 12),
      );
    }

    // 2. Run unit tests (prefer test/unit if present, otherwise test/)
    const unitDir = (await exists(path.join(projectRoot, 'test', 'unit'))) ? 'test/unit' : 'test';
    const testRun = run('flutter', ['test', '--coverage', '--reporter', 'compact', unitDir], projectRoot);
    if (testRun.status !== 0) {
      errors.push(`\`flutter test --coverage ${unitDir}\` failed (exit=${testRun.status}).`);
      errors.push(
        ...`${testRun.stdout}\n${testRun.stderr}`
          .trim()
          .split('\n')
          .filter((l) => /\[E\]|Expected:|Actual:|Failed/i.test(l))
          .slice(0, 10),
      );
    }

    const coverageMap = await parseLcovFile(path.join(projectRoot, 'coverage', 'lcov.info'));
    return {
      summary: `${scopedSourceFiles.length} Dart file(s) compiled; unit tests green (${unitDir})`,
      errors,
      coverageMap,
    };
  },

  async runCleanerGate(ctx) {
    const errors = [];
    const { projectRoot, scopedSourceFiles } = ctx;

    const testDir = (await exists(path.join(projectRoot, 'test'))) ? ['test'] : [];
    const targets = [...scopedSourceFiles, ...testDir];

    // 1. Official Dart formatter check
    const fmt = run('dart', ['format', '--output=none', '--set-exit-if-changed', ...targets], projectRoot);
    if (fmt.status !== 0) {
      errors.push(
        `Dart formatting failed (run \`dart format ${targets.join(' ')}\`): ${`${fmt.stdout}\n${fmt.stderr}`.trim()}`,
      );
    }

    // 2. Strict Dart analyzer (fatal infos & warnings — catches unused imports & lint rules)
    const analyze = run('dart', ['analyze', '--fatal-infos', '--fatal-warnings', ...targets], projectRoot);
    if (analyze.status !== 0) {
      const diagLines = `${analyze.stdout}\n${analyze.stderr}`
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => /^(error|warning|info)\b/i.test(l));
      if (diagLines.length > 0) {
        errors.push(...diagLines.slice(0, 15));
      } else {
        errors.push(`\`dart analyze --fatal-infos\` failed (exit=${analyze.status}).`);
      }
    }

    // 3. Block debugPrint / TODO / FIXME in lib/
    for (const rel of scopedSourceFiles) {
      const content = await fs.readFile(path.join(projectRoot, rel), 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/\bdebugPrint\s*\(/.test(line)) {
          errors.push(`${rel}:${idx + 1} Leftover debugPrint() call is forbidden.`);
        }
        if (/\b(TODO|FIXME)\b/.test(line)) {
          errors.push(`${rel}:${idx + 1} Unresolved TODO/FIXME marker found.`);
        }
      });
    }

    return {
      summary: `dart format + dart analyze --fatal-infos clean`,
      errors,
    };
  },

  async runHardenerGate(ctx) {
    const errors = [];
    const { projectRoot, hardeningMode, thresholds } = ctx;
    const hasMut = await hasMutationTestDep(projectRoot);

    let coverageMap = ctx.coverageMap;
    if (coverageMap.size === 0) {
      const unitDir = (await exists(path.join(projectRoot, 'test', 'unit'))) ? 'test/unit' : 'test';
      const testRun = run('flutter', ['test', '--coverage', '--reporter', 'compact', unitDir], projectRoot);
      if (testRun.status !== 0) {
        errors.push(`\`flutter test --coverage ${unitDir}\` failed in Hardener Gate.`);
      }
      coverageMap = await parseLcovFile(path.join(projectRoot, 'coverage', 'lcov.info'));
    }

    if (hardeningMode === 'mutation' && !hasMut) {
      errors.push(
        'hardeningMode is "mutation" but `mutation_test` is not in pubspec.yaml. Run `flutter pub add --dev mutation_test` or switch to `coverage_plus_audit`.',
      );
      return { summary: 'Mutation tool missing', errors, coverageMap };
    }

    if (hasMut && hardeningMode !== 'coverage_plus_audit') {
      const mutRun = run('dart', ['run', 'mutation_test'], projectRoot);
      if (mutRun.status !== 0) {
        errors.push(`\`dart run mutation_test\` failed (exit=${mutRun.status}).`);
        errors.push(...`${mutRun.stdout}\n${mutRun.stderr}`.trim().split('\n').slice(-10));
      }
      return {
        summary: `mutation_test executed (target >=${thresholds.minMutationScorePct}%)`,
        errors,
        coverageMap,
        mutationResult: { mode: 'mutation_test', status: errors.length === 0 ? 'passed' : 'failed' },
      };
    }

    return {
      summary: `coverage >=${thresholds.minCoveragePct}% verified (client-safe fallback: mutation_test not installed)`,
      errors,
      coverageMap,
      mutationResult: {
        mode: 'coverage_plus_audit',
        recommendedTool: 'mutation_test',
        installCommand: 'flutter pub add --dev mutation_test',
      },
    };
  },

  async runQaGate(ctx) {
    const errors = [];
    const { projectRoot } = ctx;

    // 1. Widget / UI E2E tests
    if (await exists(path.join(projectRoot, 'test', 'widget'))) {
      const wRun = run('flutter', ['test', '--reporter', 'compact', 'test/widget'], projectRoot);
      if (wRun.status !== 0) {
        errors.push(`Widget E2E suite failed (exit=${wRun.status}).`);
        errors.push(...`${wRun.stdout}\n${wRun.stderr}`.trim().split('\n').slice(-10));
      }
    }

    // 2. Real Flutter bundle build
    const bRun = run('flutter', ['build', 'bundle'], projectRoot);
    if (bRun.status !== 0) {
      errors.push(`\`flutter build bundle\` failed (exit=${bRun.status}).`);
      errors.push(...`${bRun.stdout}\n${bRun.stderr}`.trim().split('\n').slice(-8));
    }

    return {
      summary: 'Widget E2E + `flutter build bundle` passed',
      errors,
    };
  },
};
