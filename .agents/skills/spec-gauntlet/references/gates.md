# Gate Tooling per Platform

The `spec-gauntlet` CLI automatically runs the right adapter for **Flutter/Dart**, **FastAPI/Python**, and **JS/TS**, and computes **cyclomatic complexity + CRAP** natively with zero extra dependencies in client repos.

## CRAP Score Formula

```text
CRAP(function) = cyclomatic_complexity^2 * (1 - coverage)^3 + cyclomatic_complexity
```

- **Targets:** cyclomatic complexity `<= 10`, CRAP `< 30` on all changed/scoped code.
- High complexity with low coverage scores worst and flags immediate refactor targets.

## Stage Gates by Platform

| Gate | Flutter / Dart | FastAPI / Python | JS / TS | JVM / Android | Go | Rust |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Stage 2: Coder (Compile + Unit Tests)** | `dart analyze --no-fatal-warnings` + `flutter test --coverage` | `py_compile` + `pytest` (or `unittest`) | `tsc --noEmit` + `npm test` / `vitest` / `node --test` | `./gradlew test` | `go test ./...` | `cargo test` |
| **Stage 3: Cleaner (Format, Lint & CRAP)** | `dart format --set-exit-if-changed`, `dart analyze --fatal-infos`, built-in CRAP (or `dcm`) | `ruff check`, `ruff format --check`, built-in CRAP (or `radon cc`) | `eslint`, `prettier --check`, built-in CRAP | `detekt`, `ktlint`, JaCoCo | `gofmt`, `golangci-lint` (`gocyclo`) | `cargo fmt --check`, Clippy |
| **Stage 4: Hardener (Mutation / Audit)** | `dart run mutation_test` *(owned)* OR `>=90%` LCOV + branch-inversion audit *(freelance)* | `mutmut run` *(owned)* OR `>=90%` `pytest-cov` + branch-inversion audit *(freelance)* | `npx stryker run` *(owned)* OR `>=90%` coverage + audit *(freelance)* | PIT (`pitest`) on pure-JVM modules | `gremlins` / `go-mutesting` | `cargo-mutants` |
| **Stage 5: QA (E2E + Build)** | `flutter test test/widget` / `integration_test` + `flutter build bundle` | `pytest tests/e2e` (FastAPI `TestClient`/ASGI) + `python3 -m compileall` | Playwright / E2E + `npm run build` | `connectedAndroidTest` / Compose UI Test | API E2E + `go build` | Integration tests + `cargo build` |

## Flutter Notes
- Keep business logic inside `lib/domain/`, `lib/data/`, and `lib/ui/features/<feature>/view_models/` so Stage 2–4 run headlessly in seconds with high LCOV coverage.
- Use `WidgetTester` (`test/widget/`) to map every step in `specs/<feature>.qa.md` to deterministic UI assertions at Stage 5.
- On freelance client repos where adding `mutation_test` to `pubspec.yaml` is undesirable, configure `"hardeningMode": "coverage_plus_audit"` in `.agents/spec-gauntlet.json`.

## FastAPI Notes
- Prefer `ruff` + `pytest` + `pytest-cov` + `mutmut` on owned repos (`pip install ruff pytest pytest-cov mutmut`).
- Keep route handlers thin (`app/routers/`) and push validation/domain rules into pure service functions (`app/services/`) for clean CRAP scoring and fast unit tests.
- On client repos without `mutmut` or `radon`, `spec-gauntlet` uses its built-in Python cyclomatic complexity analyzer and `coverage_plus_audit` mode automatically.
