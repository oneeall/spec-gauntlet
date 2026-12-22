import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readIfExists(p) {
  try {
    return await fs.readFile(p, 'utf8');
  } catch {
    return '';
  }
}

function hasBinary(cmd) {
  const res = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], {
    encoding: 'utf8',
  });
  return res.status === 0;
}

/**
 * Scan any repository to auto-detect language, framework, architecture packages,
 * installed quality tools, and recommended mutation/complexity strategy.
 */
export async function scanProject(projectRoot = process.cwd()) {
  const root = path.resolve(projectRoot);

  const hasPubspec = await fileExists(path.join(root, 'pubspec.yaml'));
  const hasPyproject = await fileExists(path.join(root, 'pyproject.toml'));
  const hasRequirements = await fileExists(path.join(root, 'requirements.txt'));
  const hasPackageJson = await fileExists(path.join(root, 'package.json'));
  const hasGoMod = await fileExists(path.join(root, 'go.mod'));
  const hasCargo = await fileExists(path.join(root, 'Cargo.toml'));
  const hasGradle =
    (await fileExists(path.join(root, 'build.gradle.kts'))) ||
    (await fileExists(path.join(root, 'build.gradle')));

  let stack = 'unknown';
  let language = 'unknown';
  const detectedPackages = [];
  const tools = {};
  let mutationRecommendation = null;
  let complexityRecommendation = null;
  let sourceRoots = ['src/'];

  if (hasPubspec) {
    stack = 'flutter';
    language = 'Dart / Flutter';
    sourceRoots = ['lib/'];
    const pubspec = await readIfExists(path.join(root, 'pubspec.yaml'));
    for (const pkg of [
      'flutter_riverpod',
      'riverpod',
      'flutter_bloc',
      'bloc',
      'provider',
      'get_it',
      'go_router',
      'freezed',
      'flutter_lints',
      'very_good_analysis',
      'mutation_test',
      'mocktail',
      'mockito',
    ]) {
      if (new RegExp(`^\\s*${pkg}\\s*:`, 'm').test(pubspec)) {
        detectedPackages.push(pkg);
      }
    }

    const hasMutationPkg = detectedPackages.includes('mutation_test');
    tools.flutter = hasBinary('flutter');
    tools.dart = hasBinary('dart');
    tools.dcm = hasBinary('dcm');
    tools.mutation_test = hasMutationPkg;

    complexityRecommendation = tools.dcm
      ? 'DCM detected — use `dcm` + built-in LCOV CRAP analyzer.'
      : 'Use built-in zero-dep Dart CRAP/complexity analyzer (`spec-gauntlet`) + `dart analyze --fatal-infos` + `flutter test --coverage` (zero extra pubspec deps).';

    mutationRecommendation = {
      installed: hasMutationPkg,
      recommendedPackage: 'mutation_test',
      installCommand: 'flutter pub add --dev mutation_test',
      ownedRepoOption: 'Install `mutation_test` as dev_dependency for automated Dart mutation testing (>=80% kill score).',
      freelanceClientOption:
        'Keep client `pubspec.yaml` untouched: use `hardeningMode: "coverage_plus_audit"` (>=90% LCOV coverage + logged branch-inversion sweep).',
    };
  } else if (hasPyproject || hasRequirements) {
    const pyText =
      (await readIfExists(path.join(root, 'pyproject.toml'))) +
      '\n' +
      (await readIfExists(path.join(root, 'requirements.txt')));
    const isFastApi = /\bfastapi\b/i.test(pyText);
    stack = 'fastapi';
    language = isFastApi ? 'Python / FastAPI' : 'Python';
    sourceRoots = (await fileExists(path.join(root, 'app'))) ? ['app/'] : ['src/'];

    for (const pkg of [
      'fastapi',
      'pydantic',
      'sqlalchemy',
      'alembic',
      'httpx',
      'pytest',
      'pytest-cov',
      'ruff',
      'mypy',
      'pyright',
      'radon',
      'mutmut',
    ]) {
      if (new RegExp(`\\b${pkg}\\b`, 'i').test(pyText)) {
        detectedPackages.push(pkg);
      }
    }

    tools.python3 = hasBinary('python3');
    tools.pytest = hasBinary('pytest');
    tools.ruff = hasBinary('ruff');
    tools.mypy = hasBinary('mypy');
    tools.radon = hasBinary('radon');
    tools.mutmut = hasBinary('mutmut');

    complexityRecommendation = tools.radon
      ? '`radon` detected — use `radon cc` + built-in CRAP analyzer.'
      : 'Use built-in zero-dep Python CRAP/complexity analyzer + `ruff check` (or install `radon` in dev venv).';

    mutationRecommendation = {
      installed: Boolean(tools.mutmut),
      recommendedPackage: 'mutmut',
      installCommand: 'pip install mutmut',
      ownedRepoOption: 'Install `mutmut` (and `ruff`, `pytest-cov`) for automated Python mutation testing (>=80% kill score).',
      freelanceClientOption:
        'Use `hardeningMode: "coverage_plus_audit"` (>=90% pytest coverage + logged branch-inversion sweep) to avoid touching client requirements.',
    };
  } else if (hasPackageJson) {
    stack = 'typescript';
    language = 'TypeScript / JavaScript';
    sourceRoots = ['src/'];
    const pkgRaw = await readIfExists(path.join(root, 'package.json'));
    let pkg = {};
    try {
      pkg = JSON.parse(pkgRaw);
    } catch {
      pkg = {};
    }
    const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    for (const dep of [
      'typescript',
      'next',
      'react',
      'express',
      'fastify',
      'vitest',
      'jest',
      'eslint',
      'prettier',
      '@stryker-mutator/core',
      'playwright',
    ]) {
      if (allDeps[dep]) detectedPackages.push(dep);
    }

    const hasStryker = Boolean(allDeps['@stryker-mutator/core']);
    tools.node = hasBinary('node');
    tools.npm = hasBinary('npm');
    tools.stryker = hasStryker;

    complexityRecommendation =
      'Use built-in zero-dep TS/JS CRAP/complexity analyzer + ESLint/Prettier (if configured).';

    mutationRecommendation = {
      installed: hasStryker,
      recommendedPackage: '@stryker-mutator/core',
      installCommand: 'npm i -D @stryker-mutator/core',
      ownedRepoOption: 'Install Stryker (`@stryker-mutator/core`) for automated mutation testing (>=80% kill score).',
      freelanceClientOption:
        'Keep client `package.json` untouched: use `hardeningMode: "coverage_plus_audit"` (>=90% coverage + logged branch-inversion sweep).',
    };
  } else if (hasGoMod) {
    stack = 'go';
    language = 'Go';
    sourceRoots = ['cmd/', 'internal/', 'pkg/'];
    tools.go = hasBinary('go');
  } else if (hasCargo) {
    stack = 'rust';
    language = 'Rust';
    sourceRoots = ['src/'];
    tools.cargo = hasBinary('cargo');
  } else if (hasGradle) {
    stack = 'android';
    language = 'Kotlin / JVM';
    sourceRoots = ['app/src/'];
  }

  const hasGauntletConfig = await fileExists(path.join(root, '.agents', 'spec-gauntlet.json'));
  const isGitRepo = await fileExists(path.join(root, '.git'));

  return {
    projectRoot: root,
    stack,
    language,
    isGitRepo,
    hasGauntletConfig,
    sourceRoots,
    detectedPackages,
    tools,
    complexityRecommendation,
    mutationRecommendation,
  };
}
