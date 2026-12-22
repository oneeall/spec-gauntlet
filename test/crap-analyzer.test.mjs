import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { analyzeFilesCrap, computeCrap, parseLcovFile } from '../src/core/crap-analyzer.mjs';

describe('crap-analyzer', () => {
  it('computes Uncle Bob CRAP formula accurately', () => {
    // 100% coverage -> CRAP == complexity
    assert.equal(computeCrap(5, 1.0), 5);
    // 0% coverage -> complexity^2 + complexity
    assert.equal(computeCrap(5, 0.0), 30);
    // 50% coverage -> 100 * 0.125 + 10 = 22.5
    assert.equal(computeCrap(10, 0.5), 22.5);
  });

  it('flags Dart & Python functions exceeding cyclomatic complexity 10 or CRAP >= 30', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-crap-'));
    try {
      await fs.mkdir(path.join(tmp, 'lib'), { recursive: true });
      await fs.mkdir(path.join(tmp, 'app'), { recursive: true });

      // Clean simple Dart function
      await fs.writeFile(
        path.join(tmp, 'lib', 'simple.dart'),
        `int addPositive(int a, int b) {
  if (a < 0 || b < 0) {
    return 0;
  }
  return a + b;
}
`,
      );

      // Over-complex Python function (complexity > 10)
      await fs.writeFile(
        path.join(tmp, 'app', 'complex.py'),
        `def overly_complex(x):
    if x == 1:
        return 1
    elif x == 2:
        return 2
    elif x == 3:
        return 3
    elif x == 4:
        return 4
    elif x == 5:
        return 5
    elif x == 6:
        return 6
    elif x == 7:
        return 7
    elif x == 8:
        return 8
    elif x == 9:
        return 9
    elif x == 10:
        return 10
    return 0
`,
      );

      // Simulate LCOV with 100% coverage on lib/simple.dart
      const lcovPath = path.join(tmp, 'lcov.info');
      await fs.writeFile(
        lcovPath,
        `SF:lib/simple.dart
DA:1,1
DA:2,1
DA:3,1
DA:5,1
end_of_record
`,
      );
      const covMap = await parseLcovFile(lcovPath);

      const res = await analyzeFilesCrap({
        projectRoot: tmp,
        files: ['lib/simple.dart', 'app/complex.py'],
        coverageMap: covMap,
        maxComplexity: 10,
        maxCrap: 30,
      });

      const dartFn = res.reports.find((r) => r.name === 'addPositive');
      assert.ok(dartFn);
      assert.equal(dartFn.complexity, 3);
      assert.equal(dartFn.coveragePct, 100);
      assert.equal(dartFn.crap, 3);

      const pyFn = res.reports.find((r) => r.name === 'overly_complex');
      assert.ok(pyFn);
      assert.ok(pyFn.complexity > 10);
      assert.ok(res.violations.some((v) => v.includes('overly_complex') && v.includes('complexity')));
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
