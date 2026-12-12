// The designer's integration marks (CONTRACT §1 `profile.integrations`): what
// the plugin shows for them and how they reach the prompts. Pure, so tested.
import { integrationsOf, type Integrations, type ProjectProfile } from './contract.ts';

type HasMarks = { readonly integrations?: unknown } | undefined;

/** The plan and code prompts' line: `Integrations: Code Connect on · Console off`. */
export function integrationsLine(profile: HasMarks): string {
  const i = integrationsOf(profile);
  return `Integrations: Code Connect ${i.codeConnect ? 'on' : 'off'} · Console ${i.console ? 'on' : 'off'}`;
}

/** The status line under "Built on …": `Code Connect ✓ · Console audits —`. */
export function integrationsStatus(profile: HasMarks): string {
  const i = integrationsOf(profile);
  return `Code Connect ${i.codeConnect ? '✓' : '—'} · Console audits ${i.console ? '✓' : '—'}`;
}

export const BRIDGE_REMINDER = 'Open Figma Desktop Bridge before you paste the prompt.';

/** The muted line beside Copy plan / code prompt; undefined when Console isn't marked on. */
export const bridgeReminder = (profile: HasMarks): string | undefined =>
  integrationsOf(profile).console ? BRIDGE_REMINDER : undefined;

export type IntegrationKey = keyof Integrations;

/** The two checkboxes, in order. */
export const INTEGRATION_OPTIONS: readonly { readonly key: IntegrationKey; readonly label: string }[] = [
  { key: 'codeConnect', label: 'Code Connect is set up in the repo' },
  { key: 'console', label: 'Use Figma Console audits' },
];

/** One mark changed; the other keeps its value (off when it was never marked). */
export function setMark(profile: HasMarks, key: IntegrationKey, on: boolean): Integrations {
  return { ...integrationsOf(profile), [key]: on };
}

/** The profile with new marks; everything else as stored. */
export const withMarks = (profile: ProjectProfile, marks: Integrations): ProjectProfile => ({
  ...profile,
  integrations: { codeConnect: marks.codeConnect, console: marks.console },
});
