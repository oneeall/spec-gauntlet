import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseFeatureSpec, validateFeatureSpec } from '../src/core/gherkin-parser.mjs';

describe('gherkin-parser', () => {
  it('parses # @scope: directives, scenarios, and companion .qa.md cleanly', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-gherkin-'));
    try {
      await fs.mkdir(path.join(tmp, 'specs'), { recursive: true });
      await fs.writeFile(
        path.join(tmp, 'specs', 'login.feature'),
        `# @scope: lib/features/auth/**
# @scope: test/unit/auth_test.dart
Feature: User Login
  Rule: Empty passwords are rejected

  Scenario: Valid credentials sign in
    Given an active account "alice@example.com"
    When the user submits password "correct-horse"
    Then the response status is 200

  Scenario: Blank password is rejected
    Given the login form is open
    When the user submits password ""
    Then they see error "Password is required"
`,
      );
      await fs.writeFile(
        path.join(tmp, 'specs', 'login.qa.md'),
        `# QA — Login
1. Step: Submit valid email and password
   Expect: User lands on Home screen
2. Step: Submit blank password
   Expect: Error "Password is required" is shown
`,
      );

      const parsed = await parseFeatureSpec('specs/login.feature', tmp);
      assert.equal(parsed.featureName, 'User Login');
      assert.deepEqual(parsed.scopes, ['lib/features/auth/**', 'test/unit/auth_test.dart']);
      assert.equal(parsed.scenarios.length, 2);
      assert.equal(parsed.qaSteps.length, 2);
      assert.deepEqual(validateFeatureSpec(parsed), []);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('rejects vague wording, missing .qa.md, and path traversal in # @scope', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-gherkin-bad-'));
    try {
      await fs.mkdir(path.join(tmp, 'specs'), { recursive: true });
      await fs.writeFile(
        path.join(tmp, 'specs', 'bad.feature'),
        `# @scope: ../outside.dart
Feature: Broken Spec
  Scenario: Only one scenario
    Given something
    When user clicks
    Then it works correctly
`,
      );
      const parsed = await parseFeatureSpec('specs/bad.feature', tmp);
      const errors = validateFeatureSpec(parsed);
      assert.ok(errors.some((e) => /at least 2/.test(e)));
      assert.ok(errors.some((e) => /Vague wording/.test(e)));
      assert.ok(errors.some((e) => /path traversal/.test(e)));
      assert.ok(errors.some((e) => /Missing companion QA script/.test(e)));
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
