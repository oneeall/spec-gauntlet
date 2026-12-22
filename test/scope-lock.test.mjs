import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertScopedWrite } from '../src/bridge/ollama-mcp-bridge.mjs';
import { matchesScope } from '../src/core/scope-lock.mjs';

describe('scope-lock & MCP bridge guardrails', () => {
  it('matches exact files, single-level *, and recursive ** globs', () => {
    const scopes = [
      'lib/domain/models/*.dart',
      'lib/ui/features/expenses/**',
      'lib/main.dart',
    ];

    assert.equal(matchesScope('lib/domain/models/expense.dart', scopes), true);
    assert.equal(matchesScope('lib/domain/models/sub/a.dart', scopes), false);
    assert.equal(matchesScope('lib/ui/features/expenses/views/screen.dart', scopes), true);
    assert.equal(matchesScope('lib/ui/features/expenses/view_models/vm.dart', scopes), true);
    assert.equal(matchesScope('lib/main.dart', scopes), true);
    assert.equal(matchesScope('lib/ui/features/auth/login.dart', scopes), false);
  });

  it('allows everything when scope list is empty (greenfield mode)', () => {
    assert.equal(matchesScope('lib/anything/new.dart', []), true);
  });

  it('blocks path traversal and out-of-scope writes in Ollama MCP bridge', () => {
    const root = '/tmp/fake-flutter-app';
    const scopes = ['lib/ui/features/expenses/**'];

    const ok = assertScopedWrite(root, 'lib/ui/features/expenses/views/screen.dart', scopes);
    assert.equal(ok.normalizedRel, 'lib/ui/features/expenses/views/screen.dart');

    assert.throws(
      () => assertScopedWrite(root, 'pubspec.yaml', scopes),
      /Scope Lock violation/,
    );
    assert.throws(
      () => assertScopedWrite(root, '../secrets.env', scopes),
      /path traversal/,
    );
  });
});
