import fs from 'node:fs/promises';
import path from 'node:path';
import { analyzeFilesCrap, summarizeFileCoverage } from './crap-analyzer.mjs';
import { parseFeatureSpec, validateFeatureSpec } from './gherkin-parser.mjs';
import { loadProjectConfig, resolveExecutionProfile } from './profiles.mjs';
import { scanProject } from './scanner.mjs';
import { checkGitScopeLock, matchesScope } from './scope-lock.mjs';
import { getStackAdapter } from '../stacks/index.mjs';

async function collectFilesUnder(projectRoot, roots, extensions) {
  const results = [];
  async function walk(dirRel) {
    const abs = path.join(projectRoot, dirRel);
    let entries;
    try {
      entries = await fs.readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || ['node_modules', 'build', 'dist', '.venv', 'venv', '__pycache__'].includes(entry.name)) {
        continue;
      }
      const nextRel = path.posix.join(dirRel.replaceAll('\\', '/'), entry.name);
      if (entry.isDirectory()) {
        await walk(nextRel);
      } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
        results.push(nextRel);
      }
    }
  }
  for (const r of roots) {
    await walk(r.replace(/\/$/, ''));
  }
  return results;
}

/**
 * Run the 5-stage spec-gauntlet verification pipeline (or a single stage `--gate 1..5`).
 */
export async function runGauntlet({
  projectRoot = process.cwd(),
  specPath,
  onlyGate = null,
  stackOverride = null,
  profileOverride = null,
}) {
  const root = path.resolve(projectRoot);
  const projectConfig = (await loadProjectConfig(root)) || {};
  const scan = await scanProject(root);
  const stackName = stackOverride || projectConfig.stack || scan.stack;
  const adapter = getStackAdapter(stackName);
  const profile = await resolveExecutionProfile({ projectRoot: root, profileOverride });

  const thresholds = {
    maxComplexity: projectConfig.thresholds?.maxComplexity ?? 10,
    maxCrap: projectConfig.thresholds?.maxCrap ?? 30,
    minCoveragePct: projectConfig.thresholds?.minCoveragePct ?? 90,
    minMutationScorePct: projectConfig.thresholds?.minMutationScorePct ?? 80,
  };
  const hardeningMode = projectConfig.hardeningMode || 'auto'; // auto | mutation | coverage_plus_audit

  const parsedSpec = await parseFeatureSpec(specPath, root);
  const allSourceFiles = await collectFilesUnder(root, adapter.sourceRoots, adapter.sourceExtensions);
  const scopedSourceFiles =
    parsedSpec.scopes.length > 0
      ? allSourceFiles.filter((f) => matchesScope(f, parsedSpec.scopes))
      : allSourceFiles;

  const context = {
    projectRoot: root,
    projectConfig,
    parsedSpec,
    scopedSourceFiles,
    thresholds,
    hardeningMode,
    coverageMap: new Map(),
    coverageSummary: {},
    crapSummary: [],
    mutationResult: null,
  };

  const stages = [
    {
      id: 1,
      name: 'Spec Gate',
      async run() {
        const errors = validateFeatureSpec(parsedSpec);
        return {
          passed: errors.length === 0,
          summary: `${parsedSpec.scenarios.length} Gherkin scenarios, ${parsedSpec.qaSteps.length} QA steps, scope=${parsedSpec.scopes.length > 0 ? `${parsedSpec.scopes.length} pattern(s)` : 'open'}`,
          errors,
        };
      },
    },
    {
      id: 2,
      name: 'Coder Gate',
      async run() {
        const errors = [];
        const scopeCheck = checkGitScopeLock({
          projectRoot: root,
          scopePatterns: parsedSpec.scopes,
          sourceRoots: adapter.sourceRoots,
        });
        for (const v of scopeCheck.violations) {
          errors.push(`Scope Lock violation (file outside # @scope:): ${v}`);
        }
        if (scopedSourceFiles.length === 0) {
          errors.push(
            `No implementation files found under ${adapter.sourceRoots.join(', ')} matching spec scope.`,
          );
        }

        const coderRes = await adapter.runCoderGate(context);
        errors.push(...coderRes.errors);
        if (coderRes.coverageMap && coderRes.coverageMap.size > 0) {
          context.coverageMap = coderRes.coverageMap;
        }
        return {
          passed: errors.length === 0,
          summary: `${coderRes.summary} (scope: ${scopeCheck.mode})`,
          errors,
        };
      },
    },
    {
      id: 3,
      name: 'Cleaner Gate',
      async run() {
        const errors = [];
        const cleanRes = await adapter.runCleanerGate(context);
        errors.push(...cleanRes.errors);

        if (cleanRes.coverageMap && cleanRes.coverageMap.size > 0) {
          context.coverageMap = cleanRes.coverageMap;
        } else if (context.coverageMap.size === 0 && adapter.loadCoverageMap) {
          context.coverageMap = await adapter.loadCoverageMap(context);
        }

        const crapTargetFiles = adapter.filterComplexityFiles
          ? adapter.filterComplexityFiles(scopedSourceFiles)
          : scopedSourceFiles;

        const crap = await analyzeFilesCrap({
          projectRoot: root,
          files: crapTargetFiles,
          coverageMap: context.coverageMap,
          maxComplexity: thresholds.maxComplexity,
          maxCrap: thresholds.maxCrap,
        });
        context.crapSummary = crap.reports;
        errors.push(...crap.violations);

        const maxFoundComplexity = crap.reports.reduce((m, r) => Math.max(m, r.complexity), 0);
        const maxFoundCrap = crap.reports.reduce((m, r) => Math.max(m, r.crap), 0);

        return {
          passed: errors.length === 0,
          summary: `${cleanRes.summary}; ${crap.reports.length} fn(s) analyzed (max complexity=${maxFoundComplexity}/${thresholds.maxComplexity}, max CRAP=${maxFoundCrap}/${thresholds.maxCrap})`,
          errors,
        };
      },
    },
    {
      id: 4,
      name: 'Hardener Gate',
      async run() {
        const hardRes = await adapter.runHardenerGate(context);
        if (hardRes.coverageMap && hardRes.coverageMap.size > 0) {
          context.coverageMap = hardRes.coverageMap;
        }
        const logicFiles = adapter.filterLogicFiles
          ? adapter.filterLogicFiles(scopedSourceFiles)
          : scopedSourceFiles;
        context.coverageSummary = summarizeFileCoverage(context.coverageMap, logicFiles);
        context.mutationResult = hardRes.mutationResult || null;

        const errors = [...hardRes.errors];
        if (hardRes.enforceCoverage !== false) {
          for (const rel of logicFiles) {
            const pct = context.coverageSummary[rel];
            if (pct === undefined) continue;
            if (pct < thresholds.minCoveragePct) {
              errors.push(
                `Coverage for ${rel} is ${pct}% (minimum required: ${thresholds.minCoveragePct}%).`,
              );
            }
          }
        }

        const covText = Object.entries(context.coverageSummary)
          .map(([f, p]) => `${path.basename(f)}=${p}%`)
          .join(', ');
        return {
          passed: errors.length === 0,
          summary: `${hardRes.summary}${covText ? ` (${covText})` : ''}`,
          errors,
        };
      },
    },
    {
      id: 5,
      name: 'QA Gate',
      async run() {
        const qaRes = await adapter.runQaGate(context);
        const errors = [...qaRes.errors];

        const reportDir = path.join(root, '.agents', 'reports');
        const slug = path.basename(specPath).replace(/\.feature$/i, '');
        const reportPath = path.join(reportDir, `${slug}.gauntlet-report.json`);

        if (errors.length === 0) {
          await fs.mkdir(reportDir, { recursive: true });
          const report = {
            status: 'PASSED',
            specGauntletVersion: '2.0.0',
            timestamp: new Date().toISOString(),
            stack: adapter.name,
            specPath,
            specSha256: parsedSpec.sha256,
            qaPath: parsedSpec.qaPath,
            scopes: parsedSpec.scopes,
            executorProfile: {
              name: profile.name,
              transport: profile.transport,
              orchestrator: profile.roles?.orchestrator?.model,
              reviewer: profile.roles?.reviewer?.model,
              executor: profile.roles?.implementer?.model,
              escalationMode: profile.roles?.reviewer?.invokeOn || 'user_confirmed_escalation',
            },
            coverage: context.coverageSummary,
            crapMetrics: {
              functionsAnalyzed: context.crapSummary.length,
              maxComplexity: context.crapSummary.reduce((m, r) => Math.max(m, r.complexity), 0),
              maxCrap: context.crapSummary.reduce((m, r) => Math.max(m, r.crap), 0),
            },
            hardening: context.mutationResult,
            gatesPassed: 5,
          };
          await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
        }

        return {
          passed: errors.length === 0,
          summary: `${qaRes.summary} (${path.relative(root, reportPath)})`,
          errors,
          reportPath: path.relative(root, reportPath),
        };
      },
    },
  ];

  const selected = onlyGate ? stages.filter((s) => s.id === onlyGate) : stages;
  if (selected.length === 0) {
    throw new Error(`Invalid --gate "${onlyGate}" (expected 1..5).`);
  }

  const results = [];
  for (const stage of selected) {
    const start = Date.now();
    const res = await stage.run();
    const ms = Date.now() - start;
    results.push({ id: stage.id, name: stage.name, ms, ...res });
    if (!res.passed) {
      return {
        passed: false,
        failedGate: stage.id,
        stack: adapter.name,
        profile,
        results,
      };
    }
  }

  return {
    passed: true,
    failedGate: null,
    stack: adapter.name,
    profile,
    results,
  };
}
