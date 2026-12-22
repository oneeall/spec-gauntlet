import { fastapiAdapter } from './fastapi.mjs';
import { flutterAdapter } from './flutter.mjs';
import { typescriptAdapter } from './typescript.mjs';

const ADAPTERS = {
  flutter: flutterAdapter,
  dart: flutterAdapter,
  fastapi: fastapiAdapter,
  python: fastapiAdapter,
  typescript: typescriptAdapter,
  ts: typescriptAdapter,
  node: typescriptAdapter,
};

export function getStackAdapter(stackName) {
  const key = (stackName || '').toLowerCase();
  const adapter = ADAPTERS[key];
  if (!adapter) {
    throw new Error(
      `Unsupported stack "${stackName}". Supported adapters: flutter, fastapi, typescript. Run \`spec-gauntlet scan\` or pass \`--stack\`.`,
    );
  }
  return adapter;
}

export function listSupportedStacks() {
  return ['flutter', 'fastapi', 'typescript'];
}
