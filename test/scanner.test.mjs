import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { scanProject } from '../src/core/scanner.mjs';

describe('scanner auto-detection', () => {
  it('detects Flutter projects, packages, and mutation_test recommendation', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-scan-flutter-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'pubspec.yaml'),
        `name: client_app
dependencies:
  flutter:
    sdk: flutter
  flutter_riverpod: ^2.5.0
  go_router: ^14.0.0
dev_dependencies:
  flutter_lints: ^6.0.0
`,
      );
      const scan = await scanProject(tmp);
      assert.equal(scan.stack, 'flutter');
      assert.ok(scan.detectedPackages.includes('flutter_riverpod'));
      assert.ok(scan.detectedPackages.includes('go_router'));
      assert.equal(scan.mutationRecommendation.recommendedPackage, 'mutation_test');
      assert.equal(scan.mutationRecommendation.installed, false);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('detects FastAPI projects and mutmut recommendation', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-scan-fastapi-'));
    try {
      await fs.mkdir(path.join(tmp, 'app'), { recursive: true });
      await fs.writeFile(
        path.join(tmp, 'pyproject.toml'),
        `[project]
name = "billing-api"
dependencies = ["fastapi>=0.115", "pydantic>=2.9", "sqlalchemy>=2.0"]
`,
      );
      const scan = await scanProject(tmp);
      assert.equal(scan.stack, 'fastapi');
      assert.equal(scan.language, 'Python / FastAPI');
      assert.deepEqual(scan.sourceRoots, ['app/']);
      assert.ok(scan.detectedPackages.includes('fastapi'));
      assert.equal(scan.mutationRecommendation.recommendedPackage, 'mutmut');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('detects TypeScript projects and Stryker recommendation', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-scan-ts-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'package.json'),
        JSON.stringify({
          name: 'web-api',
          devDependencies: { typescript: '^5.7.0', vitest: '^3.0.0' },
        }),
      );
      const scan = await scanProject(tmp);
      assert.equal(scan.stack, 'typescript');
      assert.ok(scan.detectedPackages.includes('typescript'));
      assert.equal(scan.mutationRecommendation.recommendedPackage, '@stryker-mutator/core');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
