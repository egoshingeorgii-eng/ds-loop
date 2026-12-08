// Reads a shadcn registry item (ui.shadcn.com/r/styles/<style>/<name>.json):
// which functions the wrapper exports, which base parts each renders, the
// defaults it sets and its classes. Simple text scanning of the .tsx source.
import type { WrapperPart } from './baseSpec.ts';

interface RegistryItem {
  readonly files?: ReadonlyArray<{ readonly content?: unknown; readonly type?: unknown }>;
}

export function parseShadcnItem(json: string): WrapperPart[] | undefined {
  let item: RegistryItem;
  try {
    item = JSON.parse(json) as RegistryItem;
  } catch {
    return undefined;
  }
  const file = item.files?.find((f) => typeof f.content === 'string');
  if (file === undefined || typeof file.content !== 'string') return undefined;
  return parseShadcnSource(file.content);
}

export function parseShadcnSource(src: string): WrapperPart[] {
  // Import alias → namespace name used in the parts ("TooltipPrimitive" → "Tooltip").
  const aliases = new Map<string, string>();
  // Components imported by name from a third-party package: `Toaster as Sonner` from "sonner".
  const named = new Map<string, string>();
  for (const m of src.matchAll(/import\s+\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)) {
    const from = m[2] as string;
    const thirdParty = !from.startsWith('.') && !from.startsWith('@/') && from !== 'react';
    for (const spec of (m[1] as string).split(',')) {
      const a = /^\s*([\w$]+)\s+as\s+([\w$]+)\s*$/.exec(spec);
      if (a) {
        aliases.set(a[2] as string, a[1] as string);
        if (thirdParty && /^[A-Z]/.test(a[1] as string)) named.set(a[2] as string, a[1] as string);
      }
    }
  }
  for (const m of src.matchAll(/import\s+\*\s+as\s+([\w$]+)\s+from\s+["']([^"']+)["']/g)) {
    const alias = m[1] as string;
    aliases.set(alias, alias.replace(/Primitive$/, ''));
  }

  const exported = new Set<string>();
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const n of (m[1] as string).split(',')) {
      const name = n.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) exported.add(name);
    }
  }

  // `function TooltipContent(` or `const Toaster = (` / `= React.forwardRef(`.
  const fnRe =
    /(?:^|\n)(?:export\s+)?(?:function\s+([A-Z][\w$]*)\s*\(|const\s+([A-Z][\w$]*)\s*=\s*(?:\(|(?:React\.)?forwardRef\b))/g;
  const starts = [...src.matchAll(fnRe)].map((m) => ({ name: (m[1] ?? m[2]) as string, at: m.index ?? 0 }));
  const parts: WrapperPart[] = [];
  starts.forEach(({ name, at }, i) => {
    if (exported.size > 0 && !exported.has(name)) return;
    const chunk = src.slice(at, starts[i + 1]?.at ?? src.length);

    const wraps: string[] = [];
    for (const m of chunk.matchAll(/<([\w$]+)\.([A-Z][\w$]*)/g)) {
      const ns = aliases.get(m[1] as string);
      if (ns === undefined) continue;
      const part = `${ns}.${m[2]}`;
      if (!wraps.includes(part)) wraps.push(part);
    }
    for (const m of chunk.matchAll(/<([A-Z][\w$]*)[\s/>]/g)) {
      const original = named.get(m[1] as string);
      if (original !== undefined && !wraps.includes(original)) wraps.push(original);
    }

    const defaults: Record<string, string> = {};
    const params = /\(\s*\{([\s\S]*?)\}\s*:/.exec(chunk);
    if (params) {
      for (const m of (params[1] as string).matchAll(/([\w$]+)\s*=\s*("[^"]*"|'[^']*'|[\w.-]+)/g)) {
        defaults[m[1] as string] = (m[2] as string).replace(/^["']|["']$/g, '');
      }
    }

    const cls =
      /className=\{cn\(\s*["'`]([^"'`]*)["'`]/.exec(chunk)?.[1] ??
      /className=["']([^"']*)["']/.exec(chunk)?.[1] ??
      /cn\(\s*["'`]([^"'`]*)["'`]/.exec(chunk)?.[1] ??
      '';

    parts.push({ name, wraps, defaults, className: cls.replace(/\s+/g, ' ').trim() });
  });
  return parts;
}
