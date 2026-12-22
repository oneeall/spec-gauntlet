---
name: spec-gauntlet
description: Run the five-stage "agent gauntlet" development pipeline (Spec Writer, Coder, Cleaner, Hardener, QA) with deterministic machine-checkable gates via the `spec-gauntlet` CLI across Flutter/Dart, FastAPI/Python, TypeScript/JS, Android/JVM, Go, and Rust. Includes first-time project scanning & onboarding, Hybrid Gherkin + optional `# @scope:` contracts, built-in CRAP complexity, mutation testing, and multi-agent profile routing (Google AI Pro, DeepSeek DSH, Local Ollama).
license: Adapted from "LIVE: Uncle Bob on Software Fundamentals in the Age of AI" (Matt Pocock, 2026)
---

# `spec-gauntlet` v2 — Multi-Stack Agent Gauntlet

Turn requirements into production-verified code through five single-purpose stages. Every stage ends in a **deterministic machine gate** enforced by the `spec-gauntlet` CLI. If a gate fails, fix the work in that stage—never carry a failure forward and never compensate with longer prompts.

**Division of labor:** the human owns specs and architecture; ephemeral agents write code; machine gates enforce quality.

---

## Stage 0 — First-Time Project Scan & Onboarding (Run Once per Repo)

If `.agents/spec-gauntlet.json` does **not** exist in the project yet:
1. Run `spec-gauntlet scan` to inspect the repository automatically (framework, language, state-management/ORM packages, and installed lint/complexity/mutation tools).
2. Present the scan findings concisely to the user and ask 3 quick onboarding questions:
   - **Project type:** Is this an owned/main repo (okay to add dev dependencies like `mutation_test` / `mutmut` / `stryker`), or a freelance/client repo where `pubspec.yaml`/`pyproject.toml`/`package.json` should stay untouched?
   - **Architecture conventions:** Confirm layer boundaries (e.g., Flutter MVVM `lib/domain/`, `lib/data/`, `lib/ui/features/`; FastAPI `app/routers/`, `app/services/`, `app/models/`).
   - **Recommended Hardening Mode:** Recommend the best Stage 4 option based on the scan (`mutation` with the detected stack's library vs. client-safe `coverage_plus_audit` using built-in CRAP + >=90% coverage + logged branch-inversion audit).
3. Once confirmed, run:
   ```bash
   spec-gauntlet init --stack <detected> --mode <mutation|coverage_plus_audit> --profile <google_ai_pro|deepseek_dsh|local_ollama>
   ```

---

## The Two Rules That Make It Work

1. **The spec is the contract, not the prompt.** Intent is frozen into Gherkin (`specs/<feature>.feature`) + a QA script (`specs/<feature>.qa.md`) before production code exists. On existing or freelance repos, add `# @scope: <glob-or-file>` comment headers at the top of `.feature` to lock allowed file edits; omit `# @scope:` on greenfield apps.
2. **Keep every stage's context minimal.** Dispatch Stages 2–4 to fresh, narrow subagents carrying only the spec + scoped files—never the whole conversation transcript. See `references/profiles.md` for `google_ai_pro` (`Gemini 4 Neon Medium` / `Hydrogen` / user-confirmed escalation to `Neon High`), `deepseek_dsh`, and `local_ollama`.

---

## Pipeline Overview

| Stage | Role | Machine Gate (`spec-gauntlet run --spec <file>`) |
| :--- | :--- | :--- |
| **1. Spec Writer** | Requirements -> Gherkin `.feature` (with optional `# @scope:`) + `.qa.md` | `--gate 1`: valid Gherkin, concrete values, `.qa.md` steps present, **human confirms intent** |
| **2. Coder** | Implementation + unit tests, function by function inside `# @scope:` | `--gate 2`: `# @scope:` git lock clean, compiles/analyzes, unit tests green |
| **3. Cleaner** | Format, strict lint, cyclomatic complexity <= 10 & CRAP < 30 | `--gate 3`: formatter + strict linter clean + built-in/native CRAP check passes |
| **4. Hardener** | Mutation testing (>=80% kill) or >=90% coverage + branch-inversion audit | `--gate 4`: mutation suite green OR coverage >=90% + logged mutant sweep |
| **5. QA** | Execute `.qa.md` E2E/Widget tests + real build validation | `--gate 5`: E2E/widget suite passes + production build succeeds + signed report |

---

## Stage Instructions

### Stage 1 — Spec Writer (Human-Closed Gate)
1. Draft `specs/<feature>.feature` (Gherkin `Given/When/Then` using concrete values—never "works correctly") and optional `# @scope:` headers to lock blast radius on existing/freelance repos.
2. Draft `specs/<feature>.qa.md` with numbered `Step:` / `Expect:` observations.
3. Run `spec-gauntlet run --spec specs/<feature>.feature --gate 1`, then explicitly ask the human to confirm the scenarios match intent.

### Stage 2 — Coder (Fresh Worker Subagent)
1. Dispatch a fresh worker (`Gemini 4 Hydrogen` in `google_ai_pro`, `DeepSeek Coder` in `deepseek_dsh`, or local `Gemma` in `local_ollama`) with ONLY `specs/<feature>.feature` and files in `# @scope:`.
2. Implement slice by slice with unit tests alongside each slice.
3. Gate: `spec-gauntlet run --spec specs/<feature>.feature --gate 2`.

### Stage 3 — Cleaner
1. Run mechanical auto-fixes first (`dart fix --apply && dart format lib test`, `ruff check --fix && ruff format`) before spending AI tokens.
2. Run `spec-gauntlet run --spec specs/<feature>.feature --gate 3` to verify formatting, strict lint, cyclomatic complexity <= 10, and CRAP < 30 (`CRAP = complexity^2 * (1 - coverage)^3 + complexity`).
3. Refactor any flagged function while keeping unit tests green.

### Stage 4 — Hardener
1. Run `spec-gauntlet run --spec specs/<feature>.feature --gate 4`.
2. If mutation tooling is installed (`mutation_test`, `mutmut`, `stryker`), kill surviving mutants until score >= 80%.
3. If running in client-safe `coverage_plus_audit` mode, ensure >= 90% coverage AND perform a quick manual hardening sweep on the riskiest branches/boundaries (verify a test fails when each condition is inverted) and note results in your report.

### Stage 5 — QA
1. Execute `specs/<feature>.qa.md` via Widget/E2E tests (or manual steps if UI automation is unavailable).
2. Run full verification: `spec-gauntlet run --spec specs/<feature>.feature`.
3. Any QA failure goes back to Stage 2 **with a failing scenario added to `specs/<feature>.feature` first**.

### User-Controlled Escalation Rule
If a worker fails the same gate `>= 2` times on the same error, **stop retrying**, show the exact CLI diagnostics to the user, and ask whether to escalate to the Tier 2 Reviewer (`Gemini 4 Neon High` / `DeepSeek Reasoner`) or accept manual guidance.

---

## References
- `references/gates.md` — Platform gate matrix (Flutter/Dart, FastAPI/Python, JS/TS, JVM/Android, Go, Rust) and CRAP formula.
- `references/templates.md` — Hybrid `.feature` (with `# @scope:`), `.qa.md`, onboarding prompt, and ephemeral stage dispatch prompts.
- `references/profiles.md` — Multi-agent model routing (`google_ai_pro`, `deepseek_dsh`, `local_ollama`) and escalation policy.
