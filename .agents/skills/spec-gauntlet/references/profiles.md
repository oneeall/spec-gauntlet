# Multi-Agent Execution Profiles & Escalation Guide

Global defaults live in `profiles/executor_config.json` and can be overridden per project in `.agents/spec-gauntlet.json` (`activeProfile`) or per run (`--profile <name>`).

## Built-In Profiles

| Profile | Target Environment | Tier 1: Orchestrator (Stages 1 & 5) | Tier 3: Workers (Stages 2–4) | Tier 2: Escalation Reviewer |
| :--- | :--- | :--- | :--- | :--- |
| **`google_ai_pro`** *(default)* | Antigravity + Google AI Pro | `Gemini 4 Neon (Medium)` | `Gemini 4 Hydrogen` (`flash`, parallel) | `Gemini 4 Neon (High)` (**user-confirmed**) |
| **`deepseek_dsh`** | DeepSeek DSH | `DeepSeek Reasoner` | `DeepSeek Chat / Coder` | `DeepSeek Reasoner` (**user-confirmed**) |
| **`local_ollama`** | Offline / Zero Cloud Quota | `Gemini 4 Neon (Medium)` | `ollama:gemma3:12b` (via MCP bridge) | `Gemini 4 Neon (High)` (**user-confirmed**) |

## Quota & Escalation Rules
1. **Zero-token machine gates first:** Always let `spec-gauntlet run` catch compile, format, lint, CRAP, and test failures before spending reasoning tokens.
2. **Mechanical auto-fix before AI:** At Stage 3, run `dart fix --apply && dart format` (Flutter) or `ruff check --fix && ruff format` (FastAPI) before asking a worker to patch formatting.
3. **User-confirmed escalation:** If a Tier 3 worker fails the same gate `>= 2` times, stop retrying and present the exact CLI diagnostics so the **user** chooses whether to escalate to Tier 2 (`Gemini 4 Neon High` / `DeepSeek Reasoner`) or intervene directly.
