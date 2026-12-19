import { NAMESPACE } from './contract.ts';
import { nodeUrl } from './prompt.ts';

export type RunKind = 'audit' | 'sync' | 'verify' | 'plan' | 'code';
export interface Run {
  v: 1;
  id: string;
  kind: RunKind;
  fileKey: string;
  nodeId: string;
  revision: string;
  prompt: string;
}

export function shortPrompt(run: Run): string {
  return `[ds-loop v1 · run ${run.id}] ${nodeUrl(run.fileKey, run.nodeId)}`;
}

// No TextEncoder in Figma's main sandbox. Count the serialized entry, including escapes.
export function fitsEntry(key: string, json: string): boolean {
  let bytes = NAMESPACE.length + key.length; // DS Loop keys are ASCII.
  for (const ch of json) {
    const cp = ch.codePointAt(0)!;
    bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
    if (bytes > 100_000) return false;
  }
  return true;
}
