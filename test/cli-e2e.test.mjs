import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'bin', 'spec-gauntlet.mjs');
const INSTALL_SH = path.join(REPO_ROOT, 'install.sh');

describe('CLI E2E & Installer', () => {
  it('runs scan -> init -> 5-stage gauntlet on a real FastAPI/Python fixture', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-fastapi-e2e-'));
    try {
      await fs.mkdir(path.join(tmp, 'app', 'services'), { recursive: true });
      await fs.mkdir(path.join(tmp, 'tests', 'e2e'), { recursive: true });
      await fs.mkdir(path.join(tmp, 'specs'), { recursive: true });

      await fs.writeFile(path.join(tmp, 'requirements.txt'), 'fastapi>=0.115.0\npydantic>=2.9.0\n');
      await fs.writeFile(
        path.join(tmp, 'app', 'services', 'discount.py'),
        `def apply_discount(amount_cents: int, percent: int) -> int:
    if amount_cents < 0:
        raise ValueError("amount_cents must be non-negative")
    if percent < 0 or percent > 100:
        raise ValueError("percent must be between 0 and 100")
    return amount_cents - (amount_cents * percent) // 100
`,
      );
      await fs.writeFile(
        path.join(tmp, 'tests', 'test_discount.py'),
        `import unittest
from app.services.discount import apply_discount


class TestDiscount(unittest.TestCase):
    def test_valid_discount(self):
        self.assertEqual(apply_discount(1000, 15), 850)

    def test_zero_and_full_discount(self):
        self.assertEqual(apply_discount(1000, 0), 1000)
        self.assertEqual(apply_discount(1000, 100), 0)

    def test_invalid_inputs_raise(self):
        with self.assertRaises(ValueError):
            apply_discount(-1, 10)
        with self.assertRaises(ValueError):
            apply_discount(1000, 101)
`,
      );
      await fs.writeFile(
        path.join(tmp, 'tests', 'e2e', 'test_discount_e2e.py'),
        `import unittest
from app.services.discount import apply_discount


class TestDiscountE2E(unittest.TestCase):
    def test_checkout_discount_flow(self):
        self.assertEqual(apply_discount(5000, 20), 4000)
`,
      );
      await fs.writeFile(
        path.join(tmp, 'specs', 'discount.feature'),
        `# @scope: app/services/discount.py
# @scope: tests/**
Feature: Order Discount Calculation
  Rule: Discounts must stay within 0..100 percent

  Scenario: Apply 15 percent discount
    Given an order subtotal of 1000 cents
    When a 15 percent discount is applied
    Then the final total is 850 cents

  Scenario: Reject percent over 100
    Given an order subtotal of 1000 cents
    When a 101 percent discount is applied
    Then ValueError "percent must be between 0 and 100" is raised
`,
      );
      await fs.writeFile(
        path.join(tmp, 'specs', 'discount.qa.md'),
        `# QA Procedure — Discount
1. Step: Apply 20% discount to 5000 cents checkout
   Expect: Total equals 4000 cents
`,
      );

      // 1. Init repo
      const initRun = spawnSync(
        process.execPath,
        [CLI_PATH, 'init', tmp, '--mode', 'coverage_plus_audit', '--profile', 'deepseek_dsh', '--ci'],
        { encoding: 'utf8' },
      );
      assert.equal(initRun.status, 0, initRun.stderr);
      const cfg = JSON.parse(await fs.readFile(path.join(tmp, '.agents', 'spec-gauntlet.json'), 'utf8'));
      assert.equal(cfg.stack, 'fastapi');
      assert.equal(cfg.activeProfile, 'deepseek_dsh');

      // 2. Run all 5 stages
      const runRes = spawnSync(
        process.execPath,
        [CLI_PATH, 'run', '--cwd', tmp, '--spec', 'specs/discount.feature'],
        { encoding: 'utf8' },
      );
      assert.equal(runRes.status, 0, `${runRes.stdout}\n${runRes.stderr}`);
      assert.match(runRes.stdout, /5\/5 STAGES PASSED/);

      const report = JSON.parse(
        await fs.readFile(path.join(tmp, '.agents', 'reports', 'discount.gauntlet-report.json'), 'utf8'),
      );
      assert.equal(report.status, 'PASSED');
      assert.equal(report.stack, 'fastapi');
      assert.equal(report.executorProfile.name, 'deepseek_dsh');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('installs global CLI + Antigravity + DeepSeek DSH skills cleanly into an isolated HOME', async () => {
    const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-home-'));
    try {
      const res = spawnSync('bash', [INSTALL_SH], {
        env: { ...process.env, HOME: fakeHome },
        encoding: 'utf8',
      });
      assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);

      const cliLink = await fs.lstat(path.join(fakeHome, '.local', 'bin', 'spec-gauntlet'));
      const agyLink = await fs.lstat(path.join(fakeHome, '.gemini', 'config', 'skills', 'spec-gauntlet'));
      const dshLink = await fs.lstat(path.join(fakeHome, '.dsh', 'skills', 'spec-gauntlet'));
      assert.ok(cliLink.isSymbolicLink());
      assert.ok(agyLink.isSymbolicLink());
      assert.ok(dshLink.isSymbolicLink());
    } finally {
      await fs.rm(fakeHome, { recursive: true, force: true });
    }
  });
});
