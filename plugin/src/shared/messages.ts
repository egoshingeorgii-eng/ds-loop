import type { Passport, Decision, States } from './passport.ts';
import type { ComponentTypeRecord, Integrations, ProjectProfile, RequestRecord } from './contract.ts';
import type { DraftLookup } from './draft.ts';
import type { PropertySummary, V2Summary } from './prompt.ts';

/** What is selected on the canvas, reduced to what the UI needs. */
/** The page the plugin is looking at: where a new component goes. */
export interface PageRef {
  readonly id: string;
  readonly name: string;
}

export type SelectionInfo =
  | { readonly kind: 'none'; readonly page?: PageRef }
  | { readonly kind: 'not-component'; readonly count: number; readonly page?: PageRef }
  /** A section or an empty frame: "put the new component here", not the component itself. */
  | {
      readonly kind: 'place';
      readonly nodeId: string;
      readonly name: string;
      /** SECTION or FRAME */
      readonly nodeType: string;
      readonly page: PageRef;
    }
  | {
      readonly kind: 'component';
      readonly nodeId: string;
      readonly name: string;
      readonly pageName: string;
      readonly pageId?: string;
      /** "set" = component set; "single" = component outside a set. */
      readonly shape: 'set' | 'single';
      readonly variantCount: number;
      readonly passport?: Passport;
      readonly pendingAt?: string;
      readonly imported?: boolean;
      readonly passportError?: string;
      readonly invalidInspection?: boolean;
      readonly evidenceNode?: string;
      readonly legacyStates?: States;
      readonly remote?: boolean;
      /** Component properties, for the plan prompt. */
      readonly properties: readonly PropertySummary[];
      /** Type already confirmed on this component, if any. */
      readonly stored: ComponentTypeRecord | undefined;
      /** The last "What I want" + references copied for this component (CONTRACT §4a). */
      readonly request: RequestRecord | undefined;
      /** Set when the selection is itself a v2: whose v2 it is. */
      /** `request`: the source's saved "What I want", so the v2's screen can build the code prompt from it. */
      readonly draftOf: { readonly revision?: string; readonly unavailable?: boolean; readonly product?: import('./rebuild.ts').Product; readonly nodeId: string; readonly name: string; readonly request: RequestRecord | undefined } | undefined;
    }
  /** A plan board (frame with `board` data) is selected. */
  | {
      readonly kind: 'board';
      readonly nodeId: string;
      readonly name: string;
      /** The designer's component it belongs to ("" when the board doesn't say). */
      readonly sourceNodeId: string;
      readonly sourceName: string;
    };

/** A node selected while picking references. */
export interface PickedNode {
  readonly nodeId: string;
  readonly name: string;
  /** Figma node type, e.g. FRAME, COMPONENT, RECTANGLE (a pasted image). */
  readonly nodeType: string;
}

/** Where the file's link comes from: `figma.fileKey` (private plugin API) or the designer pasted it. */
export interface FileInfo {
  readonly fileKey: string | undefined;
  readonly how: 'api' | 'pasted' | 'missing';
}

export interface Preview {
  id: string;
  size: string;
  png?: string;
}
export interface Comparison {
  type: 'comparison';
  source: string;
  draft: string;
  index: number;
  names: string[];
  before?: Preview;
  after?: Preview;
}

export type MainToUi =
  | { type: 'run-result'; id: string; error?: string; fallback?: boolean }
  | Comparison
  | { type: 'passport-result'; nodeId: string; error?: string }
  | {
      readonly type: 'init';
      readonly profile: ProjectProfile | undefined;
      readonly selection: SelectionInfo;
      readonly fileName: string;
      readonly file: FileInfo;
    }
  | { readonly type: 'selection'; readonly selection: SelectionInfo }
  /** The v2 draft of the selected component (CONTRACT §3), sent after each selection or refresh. */
  | {
      readonly type: 'draft';
      readonly legacyStates?: States;
      readonly sourceNodeId: string;
      readonly lookup: DraftLookup;
      /** Layout rules read from the v2's auto layout (layout.ts), for the code prompt; [] when none or no v2. */
      readonly layout: readonly string[];
      /** The v2's shape and properties, for the code prompt; undefined when there is no v2. */
      readonly v2Summary: V2Summary | undefined;
    }
  | { readonly type: 'file'; readonly file: FileInfo }
  /** While picking references: what is selected on the canvas now (the subject itself left out). */
  | { readonly type: 'pick-selection'; readonly nodes: readonly PickedNode[] }
  /** The stored profile changed outside the setup screen (e.g. the agent wrote it). */
  | { readonly type: 'profile'; readonly profile: ProjectProfile | undefined }
  /** Written and read back from figma.root: the profile as it is stored now. */
  | { readonly type: 'profile-saved'; readonly profile: ProjectProfile }
  /** Writing the profile failed, or what was read back differs. */
  | { readonly type: 'profile-error'; readonly message: string }
  /** Answer to `cache-get`; value is undefined when nothing is stored. */
  | { readonly type: 'cache-value'; readonly id: number; readonly value: unknown };

export type UiToMain =
  | { type: 'save-run'; run: import('./run.ts').Run }
  | { type: 'protect-review'; nodeId: string; dirty: boolean }
  | { type: 'compare'; source: string; draft: string; index: number }
  | { type: 'save-passport'; nodeId: string; revision: string; importAt?: string; pasted?: string; decisions: Decision[] }
  | { readonly type: 'ready' }
  /** The plugin window got focus again: re-read the selection and the draft. */
  | { readonly type: 'refresh' }
  | { readonly type: 'save-profile'; readonly profile: ProjectProfile }
  /** The designer's integration marks: merged into the profile as stored now (the agent may have rewritten it). */
  | { readonly type: 'save-integrations'; readonly integrations: Integrations }
  | {
      readonly type: 'save-type';
      readonly nodeId: string;
      readonly record: ComponentTypeRecord;
    }
  /** Select the node and zoom to it. */
  | {type:'focus-evidence'; anchor:string; finding:string; nodeId:string}
  | { readonly type: 'show-node'; readonly nodeId: string }
  | { readonly type: 'save-file-key'; readonly fileKey: string }
  /** Start picking references for `subjectNodeId`: selection changes go to `pick-selection`, not `selection`. */
  | { readonly type: 'pick-start'; readonly subjectNodeId: string }
  /** Stop picking and select the subject again. */
  | { readonly type: 'pick-end'; readonly subjectNodeId: string }
  /** Write `request` on the designer's component (on Copy plan prompt). */
  | { readonly type: 'save-request'; readonly nodeId: string; readonly record: RequestRecord }
  | { readonly type: 'notify'; readonly message: string }
  /** figma.clientStorage lives on the main thread; the UI reads and writes through it. */
  | { readonly type: 'cache-get'; readonly id: number; readonly key: string }
  | { readonly type: 'cache-set'; readonly key: string; readonly value: unknown };
