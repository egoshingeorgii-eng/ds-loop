import type { Passport } from './passport.ts';
import type { ComponentTypeRecord } from './contract.ts';

export type RebuildMode = 'update' | 'draft' | 'scratch';
export type Product = { type: string; ref: string };

// Only a single implementation on the selected anchor can identify a product
// component. Never promote a consumer, helper, story or prose mention.
export function auditedProduct(p?: Passport): Product | undefined {
  if (!p) return;
  const anchors = p.inspection.targets.filter(t => t.nodeId === p.inspection.nodeId);
  if (anchors.length !== 1) return;
  const ref = anchors[0]!.code.trim();
  const match = /^(?:[\w@./()\[\]-]+\/)?([A-Z][\w$]*)\.[jt]sx?(?:#([A-Z][\w$]*))?(?::\d+(?:-\d+)?)?$/.exec(ref);
  if (!match || (match[2] && match[2] !== match[1])) return;
  return { type: match[1]!, ref };
}

export function rebuildType(name: string, stored?: ComponentTypeRecord, product?: Product) {
  if (product) return product.type;
  if (stored?.how === 'guessed' && stored.type === 'Badge' && /\btag(?:\s*v\d+)?\b/i.test(name)) return;
  return stored?.type;
}

export function outputName(name: string, mode: Exclude<RebuildMode, 'update'>) {
  return name + (mode === 'scratch' ? ' · Rebuild' : ' · Draft');
}
