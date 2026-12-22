#!/usr/bin/env node
/**
 * spec-gauntlet Ollama MCP Bridge (JSON-RPC 2.0 over stdio)
 * Language-agnostic local Gemma executor with hard Scope Lock enforcement.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { matchesScope } from '../core/scope-lock.mjs';

const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'gemma3:12b';
const WORKSPACE_ROOT = path.resolve(process.env.WORKSPACE_ROOT || process.cwd());

const TOOLS = [
  {
    name: 'ollama_health',
    description: 'Check whether local Ollama is reachable and the configured Gemma model is available.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'execute_spec',
    description: 'Dispatch a Gherkin spec to local Gemma via Ollama and write files strictly inside allowedScopes.',
    inputSchema: {
      type: 'object',
      required: ['specPath', 'allowedScopes'],
      properties: {
        specPath: { type: 'string' },
        allowedScopes: { type: 'array', items: { type: 'string' } },
        instructions: { type: 'string' },
      },
    },
  },
  {
    name: 'apply_gate_fix',
    description: 'Send failed machine-gate diagnostics to local Gemma and apply a scoped fix inside allowedScopes.',
    inputSchema: {
      type: 'object',
      required: ['specPath', 'allowedScopes', 'gateName', 'diagnostics'],
      properties: {
        specPath: { type: 'string' },
        allowedScopes: { type: 'array', items: { type: 'string' } },
        gateName: { type: 'string' },
        diagnostics: { type: 'string' },
      },
    },
  },
];

export function assertScopedWrite(workspaceRoot, relativePath, allowedScopes) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    throw new Error('Scope Lock violation: empty file path.');
  }
  const normalizedRel = path.posix.normalize(relativePath.replaceAll('\\', '/'));
  if (normalizedRel.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error(`Scope Lock violation: path traversal rejected (${relativePath}).`);
  }
  if (!matchesScope(normalizedRel, allowedScopes)) {
    throw new Error(
      `Scope Lock violation: "${normalizedRel}" does not match allowedScopes [${allowedScopes.join(', ')}].`,
    );
  }
  const resolved = path.resolve(workspaceRoot, normalizedRel);
  const rootWithSep = workspaceRoot.endsWith(path.sep) ? workspaceRoot : `${workspaceRoot}${path.sep}`;
  if (resolved !== workspaceRoot && !resolved.startsWith(rootWithSep)) {
    throw new Error(`Scope Lock violation: path escapes workspace (${relativePath}).`);
  }
  return { normalizedRel, resolved };
}

export async function checkOllamaHealth() {
  if (process.env.MOCK_OLLAMA === '1') {
    return { ok: true, mode: 'mock', host: OLLAMA_HOST, model: OLLAMA_MODEL, modelAvailable: true };
  }
  try {
    const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return { ok: false, host: OLLAMA_HOST, model: OLLAMA_MODEL, error: `HTTP ${res.status}` };
    const data = await res.json();
    const models = (data.models || []).map((m) => m.name);
    const modelAvailable = models.some((m) => m === OLLAMA_MODEL || m.startsWith(`${OLLAMA_MODEL}:`));
    return { ok: true, host: OLLAMA_HOST, model: OLLAMA_MODEL, modelAvailable, availableModels: models };
  } catch (err) {
    return {
      ok: false,
      host: OLLAMA_HOST,
      model: OLLAMA_MODEL,
      error: err instanceof Error ? err.message : String(err),
      hint: `Start Ollama ('ollama serve') and run 'ollama pull ${OLLAMA_MODEL}'.`,
    };
  }
}

async function callOllama(userPrompt) {
  if (process.env.MOCK_OLLAMA === '1') {
    return process.env.MOCK_OLLAMA_RESPONSE
      ? JSON.parse(process.env.MOCK_OLLAMA_RESPONSE)
      : { files: [], summary: 'Mock no-op response.' };
  }
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      format: 'json',
      messages: [
        {
          role: 'system',
          content:
            'You are a strict spec-gauntlet local executor. Return valid JSON {"files":[{"path":"...","content":"..."}],"summary":"..."} strictly within allowedScopes.',
        },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama /api/chat failed (${res.status}): ${await res.text()}`);
  const payload = await res.json();
  return JSON.parse(payload?.message?.content || '{}');
}

export async function processJsonRpcRequest(req) {
  const { id, method, params } = req;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'spec-gauntlet-ollama-bridge', version: '2.0.0' },
      },
    };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    try {
      const name = params?.name;
      const args = params?.arguments || {};
      if (name === 'ollama_health') {
        const health = await checkOllamaHealth();
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(health, null, 2) }], isError: false },
        };
      }
      if (name === 'execute_spec' || name === 'apply_gate_fix') {
        const specContent = await fs.readFile(path.resolve(WORKSPACE_ROOT, args.specPath), 'utf8');
        const prompt =
          name === 'execute_spec'
            ? `Spec (${args.specPath}):\n${specContent}\nAllowed Scopes: ${JSON.stringify(args.allowedScopes)}\n${args.instructions || ''}`
            : `Failed Gate: ${args.gateName}\nDiagnostics:\n${args.diagnostics}\nSpec:\n${specContent}\nAllowed Scopes: ${JSON.stringify(args.allowedScopes)}`;
        const out = await callOllama(prompt);
        const written = [];
        for (const f of out.files || []) {
          const { normalizedRel, resolved } = assertScopedWrite(WORKSPACE_ROOT, f.path, args.allowedScopes);
          await fs.mkdir(path.dirname(resolved), { recursive: true });
          await fs.writeFile(resolved, f.content, 'utf8');
          written.push(normalizedRel);
        }
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, writtenFiles: written, summary: out.summary }) }],
            isError: false,
          },
        };
      }
      throw new Error(`Unknown tool: ${name}`);
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }], isError: true },
      };
    }
  }
  return { jsonrpc: '2.0', id: id ?? null, error: { code: -32601, message: `Method not found: ${method}` } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--health')) {
    const status = await checkOllamaHealth();
    process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
    process.exit(status.ok && status.modelAvailable ? 0 : 1);
  }
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    try {
      const res = await processJsonRpcRequest(JSON.parse(line));
      if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: String(err) } })}\n`,
      );
    }
  });
}
