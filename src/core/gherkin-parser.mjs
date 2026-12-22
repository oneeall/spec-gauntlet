import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const VAGUE_PATTERNS = [
  /\bworks?\s+(correctly|properly|as\s+expected)\b/i,
  /\bis\s+(handled|valid)\s+properly\b/i,
  /\bshould\s+work\b/i,
];

/**
 * Parse a Gherkin `.feature` file with optional `# @scope:` and `# @qa:` comments.
 * Standard Gherkin tools ignore `#` comments, keeping the file 100% Gherkin-valid.
 */
export async function parseFeatureSpec(specPath, projectRoot = process.cwd()) {
  const absPath = path.resolve(projectRoot, specPath);
  const raw = await fs.readFile(absPath, 'utf8');
  const sha256 = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');

  const lines = raw.split(/\r?\n/);
  const scopes = [];
  let featureName = '';
  let qaOverride = null;
  const rules = [];
  const scenarios = [];
  let currentScenario = null;

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    // Optional scope directive: `# @scope: lib/features/expenses/**`
    const scopeMatch = trimmed.match(/^#\s*@scope\s*:\s*(.+)$/i);
    if (scopeMatch) {
      for (const token of scopeMatch[1].split(',')) {
        const cleaned = token.trim().replace(/^`|`$/g, '');
        if (cleaned) scopes.push(cleaned);
      }
      continue;
    }

    // Optional QA file directive: `# @qa: specs/custom.qa.md`
    const qaMatch = trimmed.match(/^#\s*@qa\s*:\s*(.+)$/i);
    if (qaMatch) {
      qaOverride = qaMatch[1].trim().replace(/^`|`$/g, '');
      continue;
    }

    if (trimmed.startsWith('#')) continue;

    const featureMatch = trimmed.match(/^Feature\s*:\s*(.+)$/i);
    if (featureMatch) {
      featureName = featureMatch[1].trim();
      continue;
    }

    const ruleMatch = trimmed.match(/^Rule\s*:\s*(.+)$/i);
    if (ruleMatch) {
      rules.push(ruleMatch[1].trim());
      continue;
    }

    const scenarioMatch = trimmed.match(/^Scenario(?:\s+Outline)?\s*:\s*(.+)$/i);
    if (scenarioMatch) {
      currentScenario = {
        name: scenarioMatch[1].trim(),
        line: lineNo,
        given: [],
        when: [],
        then: [],
        steps: [],
      };
      scenarios.push(currentScenario);
      continue;
    }

    if (currentScenario) {
      const stepMatch = trimmed.match(/^(Given|When|Then|And|But)\s+(.+)$/i);
      if (stepMatch) {
        const kw = stepMatch[1].toLowerCase();
        const text = stepMatch[2].trim();
        currentScenario.steps.push({ keyword: kw, text, line: lineNo });
        if (kw === 'given') currentScenario.given.push(text);
        else if (kw === 'when') currentScenario.when.push(text);
        else if (kw === 'then') currentScenario.then.push(text);
      }
    }
  }

  const defaultQaRel = specPath.replace(/\.feature$/i, '.qa.md');
  const qaPath = qaOverride || defaultQaRel;
  let qaSteps = [];
  let qaExists = false;

  try {
    const qaRaw = await fs.readFile(path.resolve(projectRoot, qaPath), 'utf8');
    qaExists = true;
    const stepMatches = [...qaRaw.matchAll(/^\s*\d+\.\s*Step\s*:\s*(.+)$/gim)];
    const expectMatches = [...qaRaw.matchAll(/^\s*Expect\s*:\s*(.+)$/gim)];
    qaSteps = stepMatches.map((m, idx) => ({
      step: m[1].trim(),
      expect: expectMatches[idx]?.[1]?.trim() || '',
    }));
  } catch {
    qaExists = false;
  }

  return {
    specPath,
    absPath,
    sha256,
    featureName,
    rules,
    scenarios,
    scopes,
    qaPath,
    qaExists,
    qaSteps,
  };
}

export function validateFeatureSpec(parsed) {
  const errors = [];

  if (!parsed.featureName) {
    errors.push('Missing `Feature: <name>` header in .feature file.');
  }

  if (parsed.scenarios.length < 2) {
    errors.push(
      `Spec must contain at least 2 concrete Scenarios (happy path + edge/failure case); found ${parsed.scenarios.length}.`,
    );
  }

  for (const sc of parsed.scenarios) {
    if (sc.given.length === 0 || sc.when.length === 0 || sc.then.length === 0) {
      errors.push(
        `Scenario "${sc.name}" (line ${sc.line}) must include at least one Given, When, and Then step.`,
      );
    }
    for (const step of sc.steps) {
      for (const pattern of VAGUE_PATTERNS) {
        if (pattern.test(step.text)) {
          errors.push(
            `Vague wording at line ${step.line} ("${step.text}") — use concrete observable values instead.`,
          );
        }
      }
    }
  }

  for (const s of parsed.scopes) {
    if (s.includes('..') || path.isAbsolute(s)) {
      errors.push(`Invalid # @scope pattern (path traversal or absolute path forbidden): "${s}".`);
    }
  }

  if (!parsed.qaExists) {
    errors.push(`Missing companion QA script: ${parsed.qaPath}`);
  } else if (parsed.qaSteps.length === 0) {
    errors.push(
      `QA script ${parsed.qaPath} must list at least one numbered "1. Step: ..." and "Expect: ..." pair.`,
    );
  } else {
    for (let i = 0; i < parsed.qaSteps.length; i += 1) {
      if (!parsed.qaSteps[i].expect) {
        errors.push(`QA script ${parsed.qaPath} step ${i + 1} is missing an "Expect:" line.`);
      }
    }
  }

  return errors;
}
