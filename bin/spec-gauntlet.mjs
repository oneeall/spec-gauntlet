#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkOllamaHealth } from '../src/bridge/ollama-mcp-bridge.mjs';
import { resolveExecutionProfile } from '../src/core/profiles.mjs';
import { runGauntlet } from '../src/core/runner.mjs';
import { scanProject } from '../src/core/scanner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function parseFlags(args) {
  const flags = { _: [] };
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      flags._.push(token);
    }
  }
  return flags;
}

function printHelp() {
  console.log(`
spec-gauntlet v2.0.0 — Multi-stack 5-stage AI agent verification CLI

Usage:
  spec-gauntlet scan [dir] [--json]
      Auto-detect framework, packages, installed tools, and mutation recommendations.

  spec-gauntlet init [dir] [--stack flutter|fastapi|ts] [--mode auto|mutation|coverage_plus_audit]
                           [--profile google_ai_pro|deepseek_dsh|local_ollama]
                           [--copy-skill] [--ci]
      Initialize minimal .agents/spec-gauntlet.json + starter specs/ in any project.

  spec-gauntlet run --spec <specs/feature.feature> [--gate 1..5] [--stack ...]
                    [--profile ...] [--cwd <dir>]
      Run the 5 automated verification stages (Spec -> Coder -> Cleaner -> Hardener -> QA).

  spec-gauntlet doctor [dir]
      Verify active stack tools, execution profile, and optional Ollama bridge health.
`);
}

async function copyDir(src, dst) {
  await fs.mkdir(dst, { recursive: true });
  for (const entry of await fs.readdir(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else await fs.copyFile(s, d);
  }
}

async function cmdScan(flags) {
  const dir = path.resolve(flags.cwd || flags._[0] || process.cwd());
  const report = await scanProject(dir);
  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`\n=== spec-gauntlet Project Scan ===`);
  console.log(`Directory:   ${report.projectRoot}`);
  console.log(`Stack:       ${report.stack} (${report.language})`);
  console.log(`Git Repo:    ${report.isGitRepo ? 'yes' : 'no (run git init for Scope Lock)'}`);
  console.log(`Configured:  ${report.hasGauntletConfig ? '.agents/spec-gauntlet.json found' : 'not initialized yet'}`);
  console.log(`Packages:    ${report.detectedPackages.length ? report.detectedPackages.join(', ') : '(none detected)'}`);
  console.log(
    `Tools:       ${Object.entries(report.tools)
      .map(([k, v]) => `${k}=${v ? 'ok' : 'missing'}`)
      .join(', ')}`,
  );
  if (report.complexityRecommendation) {
    console.log(`\nStage 3 (Cleaner / CRAP):`);
    console.log(`  ${report.complexityRecommendation}`);
  }
  if (report.mutationRecommendation) {
    const m = report.mutationRecommendation;
    console.log(`\nStage 4 (Hardener / Mutation Recommendation):`);
    console.log(`  Status:          ${m.installed ? `${m.recommendedPackage} installed` : `${m.recommendedPackage} not installed`}`);
    console.log(`  Owned/Main Repo: ${m.ownedRepoOption}`);
    console.log(`  Install Cmd:     ${m.installCommand}`);
    console.log(`  Freelance Repo:  ${m.freelanceClientOption}`);
  }
  console.log('');
}

async function cmdInit(flags) {
  const dir = path.resolve(flags.cwd || flags._[0] || process.cwd());
  const scan = await scanProject(dir);
  const stack = flags.stack || (scan.stack !== 'unknown' ? scan.stack : 'typescript');
  const activeProfile = flags.profile || 'google_ai_pro';
  const hardeningMode =
    flags.mode || (scan.mutationRecommendation?.installed ? 'mutation' : 'coverage_plus_audit');

  const config = {
    version: 2,
    stack,
    activeProfile,
    hardeningMode,
    detectedPackages: scan.detectedPackages,
    thresholds: {
      maxComplexity: 10,
      maxCrap: 30,
      minCoveragePct: 90,
      minMutationScorePct: 80,
    },
  };

  const agentsDir = path.join(dir, '.agents');
  await fs.mkdir(agentsDir, { recursive: true });
  const cfgPath = path.join(agentsDir, 'spec-gauntlet.json');
  await fs.writeFile(cfgPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');

  // Create starter specs/ folder if empty
  const specsDir = path.join(dir, 'specs');
  await fs.mkdir(specsDir, { recursive: true });
  const existingSpecs = await fs.readdir(specsDir);
  if (existingSpecs.length === 0) {
    await fs.copyFile(
      path.join(REPO_ROOT, 'docs', 'templates', 'feature-spec.feature'),
      path.join(specsDir, 'example.feature'),
    );
    await fs.copyFile(
      path.join(REPO_ROOT, 'docs', 'templates', 'qa-script.md'),
      path.join(specsDir, 'example.qa.md'),
    );
  }

  // Optional per-project skill copy (useful for teams / DeepSeek DSH project sharing)
  if (flags['copy-skill']) {
    await copyDir(
      path.join(REPO_ROOT, '.agents', 'skills', 'spec-gauntlet'),
      path.join(dir, '.agents', 'skills', 'spec-gauntlet'),
    );
  }

  // Optional GitHub Actions CI export
  if (flags.ci) {
    const ghDir = path.join(dir, '.github', 'workflows');
    await fs.mkdir(ghDir, { recursive: true });
    const ciYaml = `name: spec-gauntlet
on: [pull_request]
jobs:
  gauntlet:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Install spec-gauntlet CLI
        run: |
          git clone --depth 1 https://github.com/oneeall/spec-gauntlet.git /tmp/spec-gauntlet
          /tmp/spec-gauntlet/install.sh --cli-only
      - name: Run 5-stage spec-gauntlet verification
        run: |
          for spec in specs/*.feature; do
            spec-gauntlet run --spec "$spec"
          done
`;
    await fs.writeFile(path.join(ghDir, 'spec-gauntlet.yml'), ciYaml, 'utf8');
  }

  console.log(`\nInitialized spec-gauntlet v2 in ${dir}`);
  console.log(`  Config:         .agents/spec-gauntlet.json (stack=${stack}, profile=${activeProfile}, hardening=${hardeningMode})`);
  if (flags['copy-skill']) console.log(`  Project Skill:  .agents/skills/spec-gauntlet/`);
  if (flags.ci) console.log(`  CI Workflow:    .github/workflows/spec-gauntlet.yml`);
  console.log(`  Next step:      Edit specs/<feature>.feature + .qa.md, then run \`spec-gauntlet run --spec specs/<feature>.feature\`\n`);
}

async function cmdRun(flags) {
  const specPath = flags.spec;
  if (!specPath) {
    console.error('Error: --spec <specs/feature.feature> is required.');
    process.exit(2);
  }
  const dir = path.resolve(flags.cwd || process.cwd());
  const onlyGate = flags.gate ? Number.parseInt(flags.gate, 10) : null;

  const outcome = await runGauntlet({
    projectRoot: dir,
    specPath,
    onlyGate,
    stackOverride: flags.stack || null,
    profileOverride: flags.profile || null,
  });

  const p = outcome.profile;
  console.log(`\n=== spec-gauntlet v2 Pipeline (${outcome.stack}) ===`);
  console.log(`Spec:    ${specPath}`);
  console.log(
    `Profile: ${p.name} (${p.transport}) | Orchestrator: ${p.roles?.orchestrator?.model} | Reviewer: ${p.roles?.reviewer?.model} | Executor: ${p.roles?.implementer?.model}\n`,
  );

  for (const r of outcome.results) {
    if (r.passed) {
      console.log(`  [PASS] Stage ${r.id}: ${r.name.padEnd(14)} (${r.ms}ms) — ${r.summary}`);
    } else {
      console.error(`  [FAIL] Stage ${r.id}: ${r.name.padEnd(14)} (${r.ms}ms)`);
      for (const e of r.errors) {
        console.error(`         -> ${e}`);
      }
      console.error(
        `\n[BLOCKED AT STAGE ${r.id}] Fix in this stage and re-run. If this fails >=${p.escalationAfterFailures ?? 2} times, ask the user before escalating to ${p.roles?.reviewer?.model || 'Reviewer'}.\n`,
      );
      process.exit(1);
    }
  }

  if (!onlyGate) {
    console.log(`\n--------------------------------------------------------------`);
    console.log(`STATUS: 5/5 STAGES PASSED — READY FOR PR / PRODUCTION`);
    console.log(`--------------------------------------------------------------\n`);
  }
}

async function cmdDoctor(flags) {
  const dir = path.resolve(flags.cwd || flags._[0] || process.cwd());
  const scan = await scanProject(dir);
  const profile = await resolveExecutionProfile({ projectRoot: dir, profileOverride: flags.profile || null });
  console.log(`\n=== spec-gauntlet Doctor ===`);
  console.log(`Node:        ${process.version}`);
  console.log(`Project:     ${scan.projectRoot} (stack=${scan.stack})`);
  console.log(`Profile:     ${profile.name} (${profile.transport})`);
  console.log(
    `Stack Tools: ${Object.entries(scan.tools)
      .map(([k, v]) => `${k}=${v ? 'OK' : 'MISSING'}`)
      .join(', ') || '(none)'}`,
  );
  if (profile.transport === 'mcp_ollama') {
    const ollama = await checkOllamaHealth();
    console.log(`Ollama:      ${ollama.ok && ollama.modelAvailable ? `OK (${ollama.model})` : `UNAVAILABLE (${ollama.error || 'model missing'})`}`);
  }
  console.log('');
}

const [cmd, ...rest] = process.argv.slice(2);
const flags = parseFlags(rest);

try {
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp();
  } else if (cmd === 'scan') {
    await cmdScan(flags);
  } else if (cmd === 'init') {
    await cmdInit(flags);
  } else if (cmd === 'run') {
    await cmdRun(flags);
  } else if (cmd === 'doctor') {
    await cmdDoctor(flags);
  } else {
    console.error(`Unknown command: ${cmd}`);
    printHelp();
    process.exit(2);
  }
} catch (err) {
  console.error(`[ERROR] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
