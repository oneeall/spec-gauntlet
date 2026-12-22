# Templates & Ephemeral Stage Prompts

## 1. Hybrid Gherkin Spec — `specs/<feature>.feature`

`# @scope:` lines are standard Gherkin comments: they lock which files/folders the AI may touch on existing or freelance repos (omit them on greenfield projects).

```gherkin
# @scope: lib/domain/models/expense.dart
# @scope: lib/ui/features/expenses/**
# @scope: test/unit/expense_repository_test.dart
# @scope: test/widget/expense_screen_test.dart
Feature: <short capability name>
  <One concise paragraph: who needs this and what observable value it delivers.>

  Rule: <core business rule or invariant>

  Scenario: <concrete happy path>
    Given <exact starting state with concrete values>
    When <one user or system action>
    Then <concrete observable outcome>

  Scenario: <boundary or failure mode>
    Given <input stressing a boundary or invalid state>
    When <action>
    Then <exact error code, message, or state>
```

Quality bar: every `Given`/`Then` uses concrete values (`"Title cannot be empty."`, `401`, `"$12.50"`), never `"works correctly"` or `"is handled properly"`.

---

## 2. QA Script — `specs/<feature>.qa.md`

```markdown
# QA Procedure — <feature>

Environment: <Flutter device/WidgetTester, FastAPI TestClient, browser, seed data>

1. Step: <exact user or API action>
   Expect: <exact UI text, status code, or response body>
2. Step: <error or edge-case action>
   Expect: <exact error feedback>

Result: Recorded automatically at Stage 5 (`spec-gauntlet run --spec specs/<feature>.feature`).
```

---

## 3. First-Time Project Onboarding Prompt (Stage 0)

Use when `.agents/spec-gauntlet.json` does not exist yet:
> "Run `spec-gauntlet scan` on this repository. Report the detected framework, packages, and available tools. Ask me whether this is an owned repo (okay to install mutation tooling) or a freelance client repo (keep dependencies clean), confirm architecture boundaries, and run `spec-gauntlet init` with the recommended settings."

---

## 4. Ephemeral Per-Stage Dispatch Prompts

Always dispatch Stages 2–4 to a fresh subagent with ONLY the required artifacts:

- **Stage 2 (Coder):** `"Implement specs/<feature>.feature strictly within its # @scope: paths. Work function by function with unit tests alongside each slice, then verify with \`spec-gauntlet run --spec specs/<feature>.feature --gate 2\`. Propose any architectural change instead of silently expanding scope."`
- **Stage 3 (Cleaner):** `"Run mechanical formatting/lint autofix first, then run \`spec-gauntlet run --spec specs/<feature>.feature --gate 3\`. Refactor any function over complexity 10 or CRAP >= 30 while keeping unit tests green."`
- **Stage 4 (Hardener):** `"Run \`spec-gauntlet run --spec specs/<feature>.feature --gate 4\`. Kill any surviving mutants (or if in coverage_plus_audit mode, verify >=90% coverage and confirm every key branch/boundary fails a named test when inverted)."`
- **Stage 5 (QA):** `"Ensure specs/<feature>.qa.md is verified via E2E/Widget tests and run the full pipeline \`spec-gauntlet run --spec specs/<feature>.feature\` until 5/5 STAGES PASSED."`
