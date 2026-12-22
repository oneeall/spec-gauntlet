# `spec-gauntlet`

A production-ready, multi-stack **5-stage AI coding verification pipeline** inspired by Robert C. Martin (Uncle Bob)'s *Agent Gauntlet*.

`spec-gauntlet` pairs a reusable **AI agent skill** (for **Antigravity** and **DeepSeek DSH**) with a **zero-dependency Node.js CLI** that enforces deterministic, machine-verified stage gates across **Flutter/Dart**, **FastAPI/Python**, and **TypeScript/JS** repositories.

> **Core philosophy:** AI agents type fast and judge poorly. Humans own specifications and architecture; ephemeral subagents write code inside locked boundaries; automated tools enforce quality.

---

## Table of Contents

- [Why `spec-gauntlet`?](#why-spec-gauntlet)
- [Architecture Overview](#architecture-overview)
- [The 5 Automated Stage Gates](#the-5-automated-stage-gates)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [How To Use `spec-gauntlet`](#how-to-use-spec-gauntlet)
  - [1. First-Time Project Scan & Onboarding](#1-first-time-project-scan--onboarding)
  - [2. Author a Feature Spec (Stage 1)](#2-author-a-feature-spec-stage-1)
  - [3. Run the 5-Stage Pipeline (Stages 2–5)](#3-run-the-5-stage-pipeline-stages-25)
  - [4. Stack-Specific Examples (Flutter, FastAPI, TypeScript)](#4-stack-specific-examples-flutter-fastapi-typescript)
  - [5. Owned Main Repo vs. Freelance Client Repo Mode](#5-owned-main-repo-vs-freelance-client-repo-mode)
- [Multi-Agent Profiles & User-Controlled Escalation](#multi-agent-profiles--user-controlled-escalation)
- [CLI Command Reference](#cli-command-reference)
- [CI / GitHub Actions Integration](#ci--github-actions-integration)
- [Repository Layout](#repository-layout)
- [Troubleshooting](#troubleshooting)
- [Development & Testing](#development--testing)
- [Credits](#credits)

---

## Why `spec-gauntlet`?

Two well-known failure modes break AI-assisted software engineering:

1. **Long steering prompts fail silently ("lost in the middle").** Burying coding rules, architecture boundaries, and testing expectations inside a huge prompt leads models to quietly ignore constraints right when they matter.
2. **Long agent sessions accumulate drift.** Running one conversation across planning, coding, linting, debugging, and QA degrades output quality and burns heavy-model quota.

`spec-gauntlet` solves both with:
- **Global CLI + Skill once, zero bloat in client repos:** Install `spec-gauntlet` once globally; each target project only needs a tiny `.agents/spec-gauntlet.json` and its `specs/` folder.
- **Smart project onboarding (`spec-gauntlet scan`):** Automatically detects language, framework, architecture packages, and installed lint/mutation tools before recommending the best setup.
- **Hybrid Gherkin + optional `# @scope:` guardrails:** Keeps specs readable by clients and product owners while blocking fast/local subagents from modifying unrelated files in existing codebases.
- **Built-in zero-dependency CRAP & complexity analyzer:** Computes cyclomatic complexity (`<= 10`) and CRAP score (`< 30`) natively for Dart, Python, and TypeScript/JS—even when you cannot add third-party packages to a client repo.
- **Quota-smart multi-agent profiles:** Uses heavy reasoning models only where judgment matters (Stage 1 Spec, Stage 5 sign-off, and user-confirmed escalations) while delegating bulk execution to fast cloud workers or local Ollama models.

---

## Architecture Overview

```mermaid
flowchart TB
    Human["Developer / Product Owner<br/>Owns Requirements & Architecture"] --> S1["Stage 1: Spec Writer<br/>specs/<feature>.feature + .qa.md<br/>(Optional # @scope: guardrails)"]
    S1 -->|"Human Approves Spec"| S2["Stage 2: Coder (Fresh Subagent)<br/>Scoped Implementation + Unit Tests"]
    S2 --> Gate["spec-gauntlet CLI (0 AI Tokens)<br/>Compile • Scope Lock • Lint • CRAP • Coverage/Mutation • Build"]
    Gate -->|"Stage 2 Green"| S3["Stage 3: Cleaner<br/>Format • Strict Lint • Complexity <= 10 • CRAP < 30"]
    S3 -->|"Stage 3 Green"| S4["Stage 4: Hardener<br/>Mutation Testing (>=80%) or >=90% Coverage + Branch Audit"]
    S4 -->|"Stage 4 Green"| S5["Stage 5: QA<br/>E2E / Widget Tests + Production Build + Audit Report"]
    Gate -.->|"Fail (Retry 1-2)"| S2
    Gate -.->|"Repeated Fail (>=2): Ask User"| Esc["User-Confirmed Escalation<br/>Tier 2 Reasoning Reviewer"]
    Esc -.->|"Root-Cause Fix Plan"| S2
    S5 -->|"5/5 STAGES PASSED"| PR["Verified Pull Request<br/>.agents/reports/<feature>.gauntlet-report.json"]
```

---

## The 5 Automated Stage Gates

Every feature or bug fix moves strictly in order. If a gate fails, execution halts immediately with structured diagnostics.

| Stage | Goal | Automated Machine Verification | Exit Criteria |
| :--- | :--- | :--- | :--- |
| **1. Spec Gate** (`--gate 1`) | Freeze intent before coding starts | Parses `specs/<feature>.feature` & `specs/<feature>.qa.md`, rejects vague phrasing (`"works correctly"`), validates `# @scope:` syntax. | Valid concrete Gherkin + QA steps + **human confirmation**. |
| **2. Coder Gate** (`--gate 2`) | Implement slice-by-slice with unit tests | Enforces `# @scope:` via `git status`, runs stack compile/typecheck, runs unit tests. | Zero out-of-scope edits, compiles cleanly, unit tests green. |
| **3. Cleaner Gate** (`--gate 3`) | Eliminate technical debt & lint issues | Runs native formatter & strict linter (`dart format`/`dart analyze --fatal-infos`; `ruff`), blocks leftover debug prints/`TODO`, computes cyclomatic complexity & CRAP score. | Clean format/lint, every function complexity `<= 10`, CRAP `< 30`. |
| **4. Hardener Gate** (`--gate 4`) | Prove tests actually catch bugs | Runs mutation tool (`mutation_test`, `mutmut`, `stryker`) if installed; otherwise enforces `>= 90%` line coverage + branch-inversion hardening audit. | Mutation score `>= 80%` OR `>= 90%` coverage + verified boundary sweep. |
| **5. QA Gate** (`--gate 5`) | Verify assembled app end-to-end | Executes Widget/E2E tests matching `.qa.md`, runs production build (`flutter build bundle`, `compileall`, `npm run build`), writes signed report. | E2E + production build pass; `5/5 STAGES PASSED`. |

### CRAP Score Formula

```text
CRAP(function) = cyclomatic_complexity^2 * (1 - coverage)^3 + cyclomatic_complexity
```

Functions with high complexity and low test coverage score worst and are automatically flagged for refactoring before Stage 4.

---

## Prerequisites

- **Node.js `>= 20`** (powers the zero-dependency `spec-gauntlet` CLI; no `npm install` required)
- **Git** (used for `# @scope:` working-tree verification)
- **Your project's native SDK:**
  - **Flutter / Dart:** `flutter` and `dart` on `PATH`
  - **FastAPI / Python:** `python3` (plus `pytest`, `ruff`, `pytest-cov`, and optionally `mutmut`)
  - **TypeScript / JS:** `node` / `npm` (plus optional `eslint`, `vitest`, `@stryker-mutator/core`)
- **Optional (Offline Local Executor):** [Ollama](https://ollama.com) with a local Gemma model (e.g. `ollama pull gemma3:12b`) if using the `local_ollama` profile.

---

## Installation

### Global Install (Recommended — Run Once)

Clone the repository anywhere on your machine and run `./install.sh`:

```bash
git clone https://github.com/oneeall/spec-gauntlet.git
cd spec-gauntlet
./install.sh
```

By default, `./install.sh` symlinks:
- **Global CLI:** `~/.local/bin/spec-gauntlet`
- **Antigravity Skill:** `~/.gemini/config/skills/spec-gauntlet`
- **DeepSeek DSH Skill:** `$DSH_SKILLS_DIR/spec-gauntlet` (defaults to `~/.dsh/skills/spec-gauntlet`)

Ensure `~/.local/bin` is on your `PATH` (add `export PATH="$HOME/.local/bin:$PATH"` to `~/.zshrc` or `~/.bashrc`), then verify:

```bash
spec-gauntlet --help
```

### Installer Flags

```bash
./install.sh --dry-run                       # Preview install paths without modifying files
./install.sh --target antigravity            # Install CLI + Antigravity skill only
./install.sh --target dsh --dsh-dir <path>   # Install CLI + DeepSeek DSH skill to a custom directory
./install.sh --cli-only                      # Install only the CLI binary (ideal for CI runners)
./install.sh --project /path/to/app --ci     # Also initialize a project and export a GitHub Actions workflow
```

---

## How To Use `spec-gauntlet`

### 1. First-Time Project Scan & Onboarding

Open any existing or new project (your own app or a freelance client repo) and run:

```bash
cd /path/to/your-project
spec-gauntlet scan
```

`spec-gauntlet scan` inspects the repository and reports:
- Detected stack (`flutter`, `fastapi`, `typescript`, etc.) and architecture packages (`riverpod`, `flutter_bloc`, `fastapi`, `pydantic`, `vitest`, etc.)
- Available vs. missing CLI tools (`flutter`, `dart`, `pytest`, `ruff`, `mutmut`, `mutation_test`, `stryker`)
- Tailored Stage 3 (CRAP) & Stage 4 (Mutation) recommendations for **owned repos** vs. **freelance client repos**

Then initialize the project with one command:

```bash
spec-gauntlet init
```

This creates only two lightweight items inside your repo:
- `.agents/spec-gauntlet.json` — stack, execution profile, hardening mode, and thresholds
- `specs/` — starter `example.feature` and `example.qa.md` (created only if `specs/` is empty)

*(When using an AI agent with the installed `spec-gauntlet` skill, simply ask for a feature in a fresh repo—Stage 0 automatically runs `spec-gauntlet scan`, asks you about client dependency policy & architecture conventions, and initializes `.agents/spec-gauntlet.json` for you.)*

---

### 2. Author a Feature Spec (Stage 1)

Before writing production code, freeze the feature contract in two files:

1. **`specs/<feature>.feature`** — Gherkin scenarios with concrete values and optional `# @scope:` comments:
   ```gherkin
   # Optional blast-radius guardrails (omit on greenfield projects)
   # @scope: lib/domain/models/expense.dart
   # @scope: lib/ui/features/expenses/**
   # @scope: test/**
   Feature: Expense Tracker
     Users track daily expenses with exact integer-cent totals and category filtering.

     Rule: Amounts are validated strictly and stored in integer cents

     Scenario: Add a valid expense and compute live total
       Given the Expense Tracker starts with 0 expenses and total "$0.00"
       When the user adds "Coffee" for "4.50" under category "Food"
       Then "Coffee" appears in the list and the live total updates to "$4.50"

     Scenario: Reject empty expense title
       Given the Expense Tracker screen is open
       When the user submits title "" with amount "10.00"
       Then the error banner displays "Title cannot be empty." and no item is added
   ```

2. **`specs/<feature>.qa.md`** — Ordered end-to-end verification script:
   ```markdown
   # QA Procedure — Expense Tracker

   Environment: Flutter WidgetTester (`test/widget/`) + `flutter build bundle`

   1. Step: Launch the Expense Tracker with an empty store
      Expect: "No expenses yet." and "$0.00" are displayed
   2. Step: Submit an empty title with amount "10.00"
      Expect: Inline error "Title cannot be empty." appears
   3. Step: Add "Coffee" for "4.50" (Food)
      Expect: "Coffee" renders in the list and total updates to "$4.50"
   ```

Verify Stage 1 before coding starts:

```bash
spec-gauntlet run --spec specs/expense_tracker.feature --gate 1
```

---

### 3. Run the 5-Stage Pipeline (Stages 2–5)

Once Stage 1 is approved by you, work through Stages 2–5 (or dispatch fresh subagents per stage using the `spec-gauntlet` skill):

```bash
# Run a single stage while iterating
spec-gauntlet run --spec specs/expense_tracker.feature --gate 2
spec-gauntlet run --spec specs/expense_tracker.feature --gate 3
spec-gauntlet run --spec specs/expense_tracker.feature --gate 4
spec-gauntlet run --spec specs/expense_tracker.feature --gate 5

# Run the complete 5-stage pipeline end-to-end
spec-gauntlet run --spec specs/expense_tracker.feature
```

On success, `spec-gauntlet` prints **`5/5 STAGES PASSED — READY FOR PR / PRODUCTION`** and writes a signed JSON audit report to:
`.agents/reports/<feature>.gauntlet-report.json`.

---

### 4. Stack-Specific Examples (Flutter, FastAPI, TypeScript)

#### Flutter / Dart Project
```bash
cd /path/to/flutter-app
spec-gauntlet scan
spec-gauntlet init --stack flutter --profile google_ai_pro --mode coverage_plus_audit
spec-gauntlet run --spec specs/checkout.feature
```
- **Stage 2:** `dart analyze --no-fatal-warnings` + `flutter test --coverage` + `# @scope:` git check
- **Stage 3:** `dart format --output=none --set-exit-if-changed` + `dart analyze --fatal-infos` + built-in Dart CRAP/complexity analyzer
- **Stage 4:** `dart run mutation_test` (if installed) OR `>= 90%` LCOV coverage + branch-inversion audit
- **Stage 5:** `flutter test test/widget` + `flutter build bundle`

#### FastAPI / Python Project
```bash
cd /path/to/fastapi-service
spec-gauntlet scan
spec-gauntlet init --stack fastapi --profile deepseek_dsh --mode mutation
spec-gauntlet run --spec specs/billing.feature
```
- **Stage 2:** `py_compile` + `pytest` (falls back to `unittest`) + `# @scope:` git check
- **Stage 3:** `ruff check` + `ruff format --check` (when installed) + built-in Python CRAP/complexity analyzer
- **Stage 4:** `mutmut run` (if installed) OR `pytest --cov` (`>= 90%`) + branch-inversion audit
- **Stage 5:** `pytest tests/e2e` + `python3 -m compileall`

#### TypeScript / Node.js Project
```bash
cd /path/to/ts-service
spec-gauntlet scan
spec-gauntlet init --stack typescript --profile google_ai_pro
spec-gauntlet run --spec specs/webhooks.feature
```
- **Stage 2:** `npm test` (or `node --test`) + `# @scope:` git check
- **Stage 3:** Static lint & debug-statement checks + built-in TS/JS CRAP/complexity analyzer
- **Stage 4:** `npx stryker run` (if installed) OR coverage test suite + branch-inversion audit
- **Stage 5:** `npm run test:e2e` + `npm run build`

---

### 5. Owned Main Repo vs. Freelance Client Repo Mode

| Scenario | Recommended `init` Command | Behavior |
| :--- | :--- | :--- |
| **Your Own / Main Project** | `spec-gauntlet init --mode mutation` | Encourages installing full mutation tooling (`flutter pub add --dev mutation_test`, `pip install mutmut`, `npm i -D @stryker-mutator/core`) for automated `>= 80%` mutant kill gates. |
| **Freelance / Client Repo** | `spec-gauntlet init --mode coverage_plus_audit` | Adds **zero** runtime or dev dependencies to the client's `pubspec.yaml`, `pyproject.toml`, or `package.json`. Uses the built-in CRAP analyzer, strict `# @scope:` lock, `>= 90%` coverage, and logged branch-inversion sweeps. |

---

## Multi-Agent Profiles & User-Controlled Escalation

Global profiles live in `profiles/executor_config.json` and can be overridden per project in `.agents/spec-gauntlet.json` (`activeProfile`) or per run via `--profile <name>`:

| Profile | Orchestrator (Stages 1 & 5) | Workers (Stages 2–4) | Escalation Reviewer |
| :--- | :--- | :--- | :--- |
| **`google_ai_pro`** *(default)* | `Gemini 4 Neon (Medium)` | `Gemini 4 Hydrogen` (parallel) | `Gemini 4 Neon (High)` *(user-confirmed)* |
| **`deepseek_dsh`** | `DeepSeek Reasoner` | `DeepSeek Chat / Coder` | `DeepSeek Reasoner` *(user-confirmed)* |
| **`local_ollama`** | `Gemini 4 Neon (Medium)` | `ollama:gemma3:12b` (MCP bridge) | `Gemini 4 Neon (High)` *(user-confirmed)* |

### Escalation Policy
- Mechanical cleanups run **locally first** (`dart fix --apply && dart format`, `ruff check --fix && ruff format`) before spending model tokens.
- If a worker fails the same stage **`>= 2` times**, progression stops and the exact CLI diagnostic is shown so **you** decide whether to escalate to the Tier 2 Reasoning Reviewer or intervene directly.

---

## CLI Command Reference

```bash
# Detect stack, packages, tools, and mutation recommendations
spec-gauntlet scan [dir] [--json]

# Initialize .agents/spec-gauntlet.json + starter specs/
spec-gauntlet init [dir] \
  [--stack flutter|fastapi|ts] \
  [--mode auto|mutation|coverage_plus_audit] \
  [--profile google_ai_pro|deepseek_dsh|local_ollama] \
  [--copy-skill] \
  [--ci]

# Run all 5 stages (or a single stage 1..5)
spec-gauntlet run --spec <specs/feature.feature> \
  [--gate 1..5] \
  [--stack flutter|fastapi|ts] \
  [--profile google_ai_pro|deepseek_dsh|local_ollama] \
  [--cwd <dir>]

# Verify Node, active stack binaries, profile, and optional Ollama health
spec-gauntlet doctor [dir] [--profile <name>]
```

---

## CI / GitHub Actions Integration

Export a ready-to-use Pull Request workflow into any repository with:

```bash
spec-gauntlet init --ci
```

This writes `.github/workflows/spec-gauntlet.yml`, which installs the zero-dep CLI (`./install.sh --cli-only`) and runs `spec-gauntlet run --spec "$spec"` across every `.feature` file in `specs/`.

---

## Repository Layout

```text
spec-gauntlet/
├── bin/
│   └── spec-gauntlet.mjs                 # Global CLI entrypoint (scan | init | run | doctor)
├── src/
│   ├── core/                             # Gherkin parser, Scope Lock, CRAP engine, scanner, profiles, runner
│   ├── stacks/                           # Pluggable adapters: flutter.mjs, fastapi.mjs, typescript.mjs
│   └── bridge/                           # Optional JSON-RPC 2.0 Ollama MCP bridge with Scope Lock
├── profiles/
│   └── executor_config.json              # google_ai_pro, deepseek_dsh, local_ollama profiles
├── .agents/
│   └── skills/spec-gauntlet/             # Reusable skill (SKILL.md + platform/template/profile references)
├── docs/
│   ├── gauntlet-workflow.md              # Study notes on Uncle Bob's Agent Gauntlet
│   └── templates/                        # Starter .feature and .qa.md templates
├── test/                                 # Automated unit, E2E (FastAPI), and installer test suites
├── install.sh                            # Global CLI + Antigravity/DSH skill + per-project installer
└── package.json                          # Zero runtime dependencies
```

---

## Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `spec-gauntlet: command not found` | `~/.local/bin` is not in `PATH` | Add `export PATH="$HOME/.local/bin:$PATH"` to `~/.zshrc` or `~/.bashrc` and restart your shell. |
| Stage 2 fails with `Scope Lock violation` | Modified/untracked file outside `# @scope:` | Either revert the accidental edit or intentionally add the file/folder glob to `# @scope:` in `specs/<feature>.feature`. |
| Stage 3 fails on CRAP or complexity | A function has cyclomatic complexity `> 10` or CRAP `>= 30` | Extract smaller pure helper functions and increase unit test coverage on uncovered branches. |
| Stage 4 says mutation tool missing | `hardeningMode` is `"mutation"` without tool installed | Install the stack's mutation tool (`mutation_test`, `mutmut`, `stryker`) or set `"hardeningMode": "coverage_plus_audit"` in `.agents/spec-gauntlet.json`. |
| `local_ollama` fails health check | Ollama daemon not running or model not pulled | Run `ollama serve` and `ollama pull gemma3:12b`, then verify with `spec-gauntlet doctor --profile local_ollama`. |

---

## Development & Testing

Run the full automated test suite (parsers, Scope Lock, CRAP engine, stack scanner, FastAPI E2E, and isolated-HOME installer tests):

```bash
npm test
```

---

## Credits

Adapted from [LIVE: Uncle Bob on Software Fundamentals in the Age of AI](https://youtube.com/watch?v=zcLPGC-tvgk) (Robert C. Martin & Matt Pocock).
