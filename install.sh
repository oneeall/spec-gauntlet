#!/usr/bin/env bash
# spec-gauntlet v2 installer
# Installs:
#   1. Global CLI symlink (`~/.local/bin/spec-gauntlet`)
#   2. Global agent skill for Antigravity (`~/.gemini/config/skills/spec-gauntlet`)
#      and DeepSeek DSH (`$DSH_SKILLS_DIR`, default `~/.dsh/skills/spec-gauntlet`)
#   3. Optional per-project init: `./install.sh --project <path> [--stack flutter|fastapi|ts] [--copy-skill] [--ci]`
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_SRC="$REPO_DIR/.agents/skills/spec-gauntlet"
CLI_SRC="$REPO_DIR/bin/spec-gauntlet.mjs"

BIN_DIR="${SPEC_GAUNTLET_BIN_DIR:-$HOME/.local/bin}"
AGY_SKILLS_DIR="${AGY_SKILLS_DIR:-$HOME/.gemini/config/skills}"
DSH_SKILLS_DIR="${DSH_SKILLS_DIR:-$HOME/.dsh/skills}"

TARGET="all"        # all | antigravity | dsh | none
CLI_ONLY="false"
DRY_RUN="false"
PROJECT_DIR=""
PROJECT_STACK=""
PROJECT_PROFILE=""
PROJECT_MODE=""
COPY_SKILL="false"
EXPORT_CI="false"

usage() {
  cat <<'EOF'
Usage: ./install.sh [options]

Global install (default):
  --target all|antigravity|dsh|none   Which agent skill dirs to install (default: all)
  --cli-only                          Only install the global `spec-gauntlet` CLI binary
  --bin-dir <dir>                     CLI symlink directory (default: ~/.local/bin)
  --dsh-dir <dir>                     DeepSeek DSH skills dir (default: $DSH_SKILLS_DIR or ~/.dsh/skills)
  --dry-run                           Print planned actions without changing files

Per-project initialization:
  --project <path>                    Also run `spec-gauntlet init` on target project
  --stack flutter|fastapi|ts          Override auto-detected stack for --project
  --profile google_ai_pro|deepseek_dsh|local_ollama
  --mode auto|mutation|coverage_plus_audit
  --copy-skill                        Copy `.agents/skills/spec-gauntlet/` into --project
  --ci                                Export `.github/workflows/spec-gauntlet.yml` into --project
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --cli-only) CLI_ONLY="true"; TARGET="none"; shift ;;
    --bin-dir) BIN_DIR="$2"; shift 2 ;;
    --dsh-dir) DSH_SKILLS_DIR="$2"; shift 2 ;;
    --dry-run) DRY_RUN="true"; shift ;;
    --project) PROJECT_DIR="$2"; shift 2 ;;
    --stack) PROJECT_STACK="$2"; shift 2 ;;
    --profile) PROJECT_PROFILE="$2"; shift 2 ;;
    --mode) PROJECT_MODE="$2"; shift 2 ;;
    --copy-skill) COPY_SKILL="true"; shift ;;
    --ci) EXPORT_CI="true"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

install_link() {
  local src="$1"
  local dst="$2"
  local label="$3"

  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] $label: $dst -> $src"
    return
  fi

  mkdir -p "$(dirname "$dst")"
  if [[ -L "$dst" ]]; then
    rm "$dst"
  elif [[ -e "$dst" ]]; then
    echo "warning: $dst exists and is not a symlink; skipping (remove manually to replace)" >&2
    return
  fi

  if ln -s "$src" "$dst" 2>/dev/null; then
    echo "installed ($label): $dst -> $src"
  else
    cp -R "$src" "$dst"
    echo "installed ($label): $dst (copied)"
  fi
}

chmod +x "$CLI_SRC" 2>/dev/null || true

# 1. Install global CLI
install_link "$CLI_SRC" "$BIN_DIR/spec-gauntlet" "CLI"

# 2. Install global skills for Antigravity and/or DeepSeek DSH
if [[ "$CLI_ONLY" != "true" ]]; then
  if [[ "$TARGET" == "all" || "$TARGET" == "antigravity" ]]; then
    install_link "$SKILL_SRC" "$AGY_SKILLS_DIR/spec-gauntlet" "Antigravity skill"
  fi
  if [[ "$TARGET" == "all" || "$TARGET" == "dsh" ]]; then
    install_link "$SKILL_SRC" "$DSH_SKILLS_DIR/spec-gauntlet" "DeepSeek DSH skill"
  fi
fi

# 3. Optional per-project initialization
if [[ -n "$PROJECT_DIR" ]]; then
  INIT_ARGS=("init" "$PROJECT_DIR")
  [[ -n "$PROJECT_STACK" ]] && INIT_ARGS+=("--stack" "$PROJECT_STACK")
  [[ -n "$PROJECT_PROFILE" ]] && INIT_ARGS+=("--profile" "$PROJECT_PROFILE")
  [[ -n "$PROJECT_MODE" ]] && INIT_ARGS+=("--mode" "$PROJECT_MODE")
  [[ "$COPY_SKILL" == "true" ]] && INIT_ARGS+=("--copy-skill")
  [[ "$EXPORT_CI" == "true" ]] && INIT_ARGS+=("--ci")

  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] node $CLI_SRC ${INIT_ARGS[*]}"
  else
    node "$CLI_SRC" "${INIT_ARGS[@]}"
  fi
fi

if [[ ":$PATH:" != *":$BIN_DIR:"* ]]; then
  echo ""
  echo "note: add $BIN_DIR to your PATH (e.g. export PATH=\"$BIN_DIR:\$PATH\" in ~/.zshrc)"
fi
echo "done."
