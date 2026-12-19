import type { SelectionInfo } from '../shared/messages.ts';
import {
  evidenceLayers,
  openChecks,
  changes,
  syncBlocker,
  type Decision,
  type Finding,
  type States,
  type Passport,
} from '../shared/passport.ts';

type Component = Extract<SelectionInfo, { kind: 'component' }>;
const e = (s: string) => s.replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
export interface Editor {
  revision: string;
  context: string;
  decisions: Decision[];
  message?: string;
  output?: string;
  fullPrompt?: string;
  busy?: boolean;
  confirming?: boolean;
  showResults?: boolean;
  checking?: boolean;
  filter?: Filter;
  waiting?: 'audit' | 'sync' | 'verify' | 'prepare' | false;
  pasting?: boolean;
  pasted?: string;
  pasteError?: string;
  recovery?: 'audit' | 'convert';
}
export function editorFor(p?: Passport): Editor {
  return {
    revision: p?.revision ?? '',
    context: p?.inspection.context ?? '',
    decisions: p?.decisions.map((d) => ({ ...d })) ?? [],
  };
}
export function dirty(editor: Editor, p?: Passport) {
  return JSON.stringify(editor.decisions) !== JSON.stringify(p?.decisions ?? []);
}
const btn = (action: string, label: string, primary = false, disabled = false) =>
  `<button class="btn btn-${primary ? 'primary' : 'secondary'}" data-action="pass-${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;

function states(s: States, key: string, name = '') {
  const cell = (c?: States['rows'][number]['code']) =>
    `<td class="ps-${c?.status ?? ''}">${c?.status === 'ok' ? '✓' : (c?.status ?? '—')}</td>`;
  return `<details data-key="states-${key}"><summary>${name ? e(name) + ' · ' : ''}States · ${s.rows.length}</summary>
    <p class="caption">${e(s.codeFrom)}${s.verified ? ' · ' + e(s.verified.commit) + ' · ' + e(s.verified.at.slice(0, 10)) : ''}</p>
    <table><thead><tr><th>State</th><th>Figma</th><th>Code</th><th>Storybook</th></tr></thead>
    <tbody>${(['state', 'content', 'keyboard'] as const)
      .map((k) => {
        const rows = s.rows.filter((r) => r.kind === k);
        return rows.length
          ? `<tr><th colspan="4">${k}</th></tr>` +
              rows
                .map(
                  (r) =>
                    `<tr><td>${e(r.state)}</td>${cell(r.figma)}${cell(r.code)}${cell(r.storybook)}</tr>
        <tr><td colspan="4" class="caption">${e([r.source + ' · ' + r.ref, r.figma.property, r.figma.value?.toString(), r.figma.layer, r.figma.ref, r.code?.ref, r.storybook?.ref].filter(Boolean).join(' · '))}</td></tr>`
                )
                .join('')
          : '';
      })
      .join('')}</tbody></table><p class="caption">— Unchecked · gap Missing · n/a Not applicable</p>
    ${s.questions.map((q) => `<p>${e(q.id)} · ${e(q.text)}</p>`).join('')}</details>`;
}
const paths = {
  Passport: 'M4 3h13a3 3 0 0 1 3 3v15H4z M8 3v18 M12 8h4 M12 12h3',
  Rebuild: 'm12 3 10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5',
  Create: 'M5 12h14 M12 5v14',
  component: 'm12 2 4 4-4 4-4-4z m6 6 4 4-4 4-4-4z M6 8l4 4-4 4-4-4z m6 6 4 4-4 4-4-4z',
  again: 'M3 11a9 9 0 1 1 2 7 M3 4v7h7',
  arrow: 'M4 12h16 M14 6l6 6-6 6',
  down: 'm6 9 6 6 6-6',
  controls: 'M3 7h7m4 0h7M3 17h2m5 0h11M10 4v6h4V4zM5 14v6h5v-6z',
  layout: 'M3 4h18v16H3z M3 10h18 M10 10v10',
  spacing: 'M3 4v16M21 4v16 M6 12h12 M9 9l-3 3 3 3 M15 9l3 3-3 3',
  type: 'M4 8V5h16v3M12 5v14M8 19h8',
  color: 'M12 3C9 7 5 11 5 14a7 7 0 0 0 14 0c0-3-4-7-7-11Z M9 14q0 3 3 3',
  focus: 'M3 9V4h5 M16 4h5v5 M3 15v5h5 M16 20h5v-5 M9 9h6v6H9z',
  docs: 'M5 3h10l4 4v14H5z M14 3v6h5 M9 13h6 M9 17h4',
  pointer: 'M5 3l15 9-7 1-3 7z',
  person: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8 M4 21v-2a8 6 0 0 1 16 0v2',
  keyboard: 'M2 5h20v14H2zM6 10h.2 M10 10h.2 M14 10h.2 M18 10h.2 M8 15h8',
  link: 'M9 15l6-6 M6 12l-2 2a4 4 0 1 0 6 6l3-3 M11 7l3-3a4 4 0 1 1 6 6l-2 2',
  locate: 'M12 1v5m0 12v5M1 12h5m12 0h5 M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M11 12h2',
  difference: 'M5 8h14l-4-4 M19 16H5l4 4',
  unchecked: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 8v4l3 2',
  match: 'M4 12l5 5L20 6',
  code: 'm7 7-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16',
  figma:
    'M12 2H9a3.33 3.33 0 1 0 0 6.66h3V2h3a3.33 3.33 0 1 1 0 6.66h-3v6.67H9a3.33 3.33 0 1 1 0-6.67h3 M12 15.33v3.33A3.33 3.33 0 1 1 9 15.33 M12 12a3.33 3.33 0 1 0 6.66 0 3.33 3.33 0 1 0-6.66 0',
  copy: 'M9 9h11v12H9z M5 15H3V3h11v2',
};
export function icon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

function findingIcon(r: Finding): keyof typeof paths {
  const text = r.title + ' ' + r.id;
  if (/avatar|person|аватар|профил/i.test(text)) return 'person';
  if (/focus|фокус/i.test(text)) return 'focus';
  if (/copy|копир/i.test(text)) return 'copy';
  if (/font|typograph|text|digit|шрифт|цифр|текст/i.test(text)) return 'type';
  if (/size|spacing|padding|radius|размер|отступ/i.test(text)) return 'spacing';
  if (/color|fill|contrast|цвет|контраст/i.test(text)) return 'color';
  if (/hover|click|наведен|нажат/i.test(text)) return 'pointer';
  const byArea: Record<Finding['area'], keyof typeof paths> = {
    Anatomy: 'layout',
    Properties: 'controls',
    Variants: 'component',
    States: 'pointer',
    Tokens: 'color',
    Accessibility: 'keyboard',
    Usage: 'Rebuild',
    Documentation: 'docs',
    'Code Connect': 'link',
  };
  return byArea[r.area];
}

function proof(r: Finding, index: number, p: Passport, active?: string) {
  const layers = evidenceLayers(r);
  const local = layers.filter((l) => !l.fileKey || l.fileKey === p.inspection.fileKey);
  const jump = (id: string) => `data-action="evidence" data-index="${index}" data-node="${e(id)}"`;
  return `<details data-key="proof-${index}" class="ps-proof">
    <summary ${local.length ? jump(local[0]!.nodeId) : ''}>${local.length ? icon('locate') : icon('code')} View evidence</summary>
    ${layers
      .map((l) =>
        l.fileKey && l.fileKey !== p.inspection.fileKey
          ? `<a href="https://www.figma.com/design/${e(l.fileKey)}/?node-id=${encodeURIComponent(l.nodeId)}" target="_blank" rel="noreferrer">${e(l.label)} ↗</a>`
          : `<button class="btn btn-secondary" aria-pressed="${active === l.nodeId}" ${jump(l.nodeId)}>${icon(active === l.nodeId ? 'match' : 'locate')}${e(l.label)}</button>`
      )
      .join('')}
    <p>${e(r.ref)}</p>
    <p>${e(r.id)} · ${e(r.kind)}</p>
    ${r.display ? '<p>Figma · ' + e(r.figma) + '</p><p>Code · ' + e(r.code) + '</p>' : ''}
    ${r.proposal ? '<p>' + e(r.proposal) + '</p>' : ''}
    ${r.edit === 'docs' ? '<p>Documentation · ' + (r.scope ? e(r.scope) : 'New frame') + '</p>' : ''}
  </details>`;
}

function shortTitle(p: Passport, id: string) {
  const r = p.inspection.rows.find((x) => x.id === id);
  return r?.display?.title ?? r?.title ?? id;
}

type Filter = Finding['status'];
function row(r: Finding, index: number, p: Passport, editor: Editor, active?: string) {
  const d = editor.decisions.find((x) => x.id === r.id);
  const t = p.inspection.targets.find((x) => x.id === r.target)!;
  const decided = d && d.choice !== 'note';
  const label = decided ? { apply: 'Sync', keep: 'Keep', skip: 'Skip' }[d.choice as 'apply' | 'keep' | 'skip'] : '';
  const caption = r.impact || r.display?.change || (r.status === 'unchecked' ? 'Needs a closer look' : r.area);
  const title = r.display?.title ?? r.title;
  const change = r.display?.change ?? r.proposal;
  const option = (value: string, title: string) =>
    `<button type="button" data-action="decision" data-index="${index}" data-choice="${value}" aria-pressed="${d?.choice === value}">${title}</button>`;
  const choices = `<div class="ps-options" role="group" aria-label="Decision for ${e(title)}">
    ${r.edit ? option('apply', 'Include in sync') : ''}${option('keep', 'Keep')}${option('skip', 'Skip')}
  </div>`;
  const target = p.inspection.targets.length > 1 ? e(t.name) + ' / ' : '';
  return `<details class="ps-finding" data-key="finding-${index}">
    <summary>
      <span class="ps-mark ps-${r.status}">${icon(findingIcon(r))}</span>
      <span class="ps-name"><strong>${e(title)}</strong><span>${e(caption)}</span></span>
      ${label ? '<span class="ps-chip">' + label + '</span>' : ''}${icon('down')}
    </summary>
    <div class="ps-body">
      <span class="ps-area">${target}${e(r.area)}</span>
      ${r.impact ? '<p>' + e(r.impact) + '</p>' : ''}
      <div class="ps-compare">
        <div><b>${icon('figma')}Figma</b>${e(r.display?.figma ?? r.figma)}</div>
        <div><b>${icon('code')}Product</b>${e(r.display?.product ?? r.code)}</div>
      </div>
      ${change ? '<p><b>Suggested change</b><br>' + e(change) + '</p>' : ''}
      ${r.requires?.length ? '<p>Requires ' + e(r.requires.map((id) => shortTitle(p, id)).join(', ')) + '</p>' : ''}
      ${r.status === 'difference' ? choices : ''}
      ${r.options && d?.choice === 'apply' ? '<select class="input" aria-label="Architecture" data-pass="option" data-index="' + index + '"><option value="">Choose an option…</option>' + r.options.map((o) => '<option value="' + e(o) + '" ' + (d.option === o ? 'selected' : '') + '>' + e(o) + '</option>').join('') + '</select>' : ''}
      ${d || r.status !== 'difference' ? `<input class="input" data-field="${r.status === 'difference' ? 'passReason' : 'passNote'}" data-index="${index}" aria-label="Design note" placeholder="${d?.choice === 'keep' ? 'Why keep this difference?' : 'Add a note (optional)'}" value="${e(d?.reason ?? '')}"/>` : ''}
      ${proof(r, index, p, active)}
    </div>
  </details>`;
}

function findings(p: Passport, editor: Editor, ready: boolean, showFollowUp: boolean, active?: string) {
  const i = p.inspection;
  const checks = openChecks(p);
  const issues = i.rows.filter((r) => r.status === 'difference');
  const matches = i.rows.filter((r) => r.status === 'match');
  const current = editor.filter ?? (issues.length ? 'difference' : checks.length ? 'unchecked' : 'match');
  const pending = issues.filter((r) => !editor.decisions.some((d) => d.id === r.id));
  const metric = (status: Filter, title: string, n: number) =>
    `<button data-action="filter" data-filter="${status}" aria-pressed="${current === status}">
      <span><i class="ps-dot ps-${status}"></i>${title}</span><strong>${n}</strong></button>`;
  const visible = i.rows.map((r, k) => (r.status === current ? row(r, k, p, editor, active) : '')).join('');
  const extra =
    current === 'unchecked'
      ? checks.filter(
          (c) =>
            !i.rows.some(
              (r) => r.status === 'unchecked' && i.targets.find((t) => t.id === r.target)?.name + ' · ' + r.title === c
            )
        )
      : [];
  const followUp = checks.length && showFollowUp ? btn('verify', 'Copy follow-up prompt', false, !ready) : '';
  const headings = { difference: 'Review changes', unchecked: 'Needs verification', match: 'Matches' };
  return `<div class="ps-metrics" role="group" aria-label="Filter results">
    ${metric('difference', 'Changes', issues.length)}${metric('unchecked', 'To check', checks.length)}${metric('match', 'Matched', matches.length)}
    </div>
    <section class="ps-group">
      <div class="ps-line"><h3>${headings[current]}</h3>
      ${current === 'difference' && issues.length ? '<span>' + (issues.length - pending.length) + ' of ' + issues.length + ' reviewed</span>' : ''}</div>
      ${current === 'unchecked' && checks.length ? '<p class="caption">Ask the agent to verify the remaining items.</p>' + followUp : ''}
      <div class="ps-findings" data-key="comparison">${visible}${extra.map((c) => '<div class="ps-extra">' + icon('unchecked') + e(c) + '</div>').join('')}
      ${!visible && !extra.length ? '<div class="ps-extra">' + ['No differences found', 'No outstanding checks', 'No confirmed matches'][['difference', 'unchecked', 'match'].indexOf(current)] + '</div>' : ''}</div>
    </section>
    ${current === 'difference' && pending.some((r) => !r.edit) ? '<div class="ps-line"><span>Missing edit proposals</span>' + btn('prepare', 'Prepare sync', false, !ready) + '</div>' : ''}
    ${current !== 'unchecked' && followUp ? '<div class="ps-line"><span>' + checks.length + ' left to check</span>' + followUp + '</div>' : ''}`;
}

function overview(p: Passport) {
  const i = p.inspection;
  return `<details data-key="sources"><summary>Sources and verification</summary>
    <p class="caption">${e(i.mode)} · ${e(i.at)} · ${e(i.commit)}</p>
    ${i.targets
      .map(
        (t) => `<div class="ps-row"><b>${e(t.name)} · ${t.nodeId ? 'Existing' : 'New'}</b>
      <p>Figma · ${e(t.nodeId || t.parentId)}</p><p>Code · ${e(t.code)}</p><p>Storybook · ${e(t.storybook)}</p><p>Code Connect · ${e(t.connect)}</p></div>`
      )
      .join('')}
    ${i.checks.map((x) => '<p>' + e(x) + '</p>').join('')}</details>
  ${i.targets.map((t) => states(t.states, t.id, i.targets.length > 1 ? t.name : '')).join('')}
  <details data-key="history"><summary>History · ${p.history.length}</summary>
    ${p.history
      .map(
        (h) => `<div class="ps-row"><b>${e(h.mode)} · ${e(h.at.slice(0, 10))} · ${e(h.commit.slice(0, 9))}</b>
    ${(['added', 'changed', 'resolved', 'removed'] as const).map((k) => (h[k].length ? '<p>' + k + ' · ' + e(h[k].join(', ')) + '</p>' : '')).join('')}
    ${h.details.map((x) => '<p>' + e(x) + '</p>').join('')}
    ${h.decisions.map((d) => '<p>' + e([shortTitle(p, d.id), d.choice, d.option, d.reason].filter(Boolean).join(' · ')) + '</p>').join('')}</div>`
      )
      .join('')}
  </details>`;
}

export function renderPassport(sel: Component, editor: Editor, fileInput: string, draftStates?: States, rebuildLink = '') {
  const p = sel.passport,
    hasEdits = dirty(editor, p);
  const stop = !!(editor.busy || fileInput || sel.remote);
  const block = p && !hasEdits ? syncBlocker(p) : '';
  const ready = !stop && !hasEdits && !sel.passportError;
  const reviewing = p && !editor.waiting && !sel.pendingAt && !sel.remote && !editor.confirming && !editor.showResults && !sel.passportError;
  const back = sel.evidenceNode
    ? `<button class="link ps-back" data-action="show-node" data-node="${e(sel.nodeId)}">${icon('locate')} Back to ${e(sel.name)}</button>`
    : '';
  const intro = `<div class="ps-heading"><span class="ps-emblem">${icon('component')}</span>
    <div><h2>${e(sel.name)}</h2><span class="caption">${p ? 'Audited ' + e(p.inspection.at.slice(0, 10)) : sel.variantCount + (sel.variantCount === 1 ? ' variant' : ' variants')}</span></div>
    ${reviewing ? btn('audit', icon('again') + 'Copy audit prompt', false, !ready) : ''}</div>`;
  if (sel.remote)
    return '<div class="screen passport">' + intro + 'Open the main component in its library to start an audit.</div>';
  if (editor.pasting && !sel.pendingAt) {
    const action = editor.recovery === 'audit' ? btn('audit', 'Copy new audit prompt', true, stop)
      : editor.recovery === 'convert' ? btn('convert', 'Copy JSON request', true, stop)
      : btn('manual', 'Import results', true, stop || !editor.pasted?.trim());
    return `<div class="screen passport">
      <div class="ps-heading"><b>Paste agent result</b>${btn('back', 'Back')}</div>
      <label for="agent-reply">${e(sel.name)} · Agent reply</label>
      <textarea id="agent-reply" class="want-text" rows="8" data-field="passPaste" placeholder="Paste the agent’s JSON or text reply here…">${e(editor.pasted ?? '')}</textarea>
      <p class="caption">JSON imports findings into this component’s passport. A text reply can be converted in the same chat. No design layers change.</p>
      ${editor.pasteError ? '<p role="alert">' + e(editor.pasteError) + '</p>' : ''}
      ${editor.message ? '<p role="status">' + e(editor.message) + '</p>' : ''}
      ${editor.output ? '<textarea data-prompt readonly class="want-text" rows="4">' + e(editor.output) + '</textarea>' : ''}
    </div><div class="foot ps-foot">${action}</div>`;
  }
  const status =
    editor.message && (!sel.pendingAt || !editor.waiting) && (!sel.invalidInspection || editor.waiting === 'audit') ? '<p role="status">' + e(editor.message) + '</p>' : '';
  const error = sel.passportError && !(sel.invalidInspection && editor.waiting === 'audit') ? '<p role="alert">' + e(sel.passportError) + '</p>' : '';
  const output = editor.output
    ? '<textarea data-prompt readonly class="want-text" rows="4">' + e(editor.output) + '</textarea>'
    : '';
  const panel = (
    body: string,
    foot: string
  ) => `<div class="screen passport">${intro}${reviewing || !p && !editor.waiting ? rebuildLink : ''}${fileInput}${error}${body}${output}</div>
    <div class="foot ps-foot">${back}${status}${foot}</div>`;
  if (sel.pendingAt)
    return panel(
      '<b>Results received from Figma</b><p>Import to review the findings. Design layers stay unchanged.</p>' +
        (hasEdits ? '<p>Importing discards unsaved decisions.</p>' : ''),
      btn('import', 'Import results', true, stop)
    );
  if (sel.invalidInspection && editor.waiting !== 'audit')
    return panel('<p>Send a new audit prompt to your agent, then import the corrected reply.</p>',
      btn('audit', 'Copy new audit prompt', true, stop));
  if (editor.waiting)
    return panel(
      `<div class="group"><b>${editor.waiting === 'sync' ? 'Sync prompt' : editor.waiting === 'verify' ? 'Follow-up prompt' : editor.waiting === 'prepare' ? 'Prepare sync' : 'Audit prompt'} · Waiting for results</b><p>Send the prompt to your agent in the product repo. Results appear here automatically.</p></div>` +
        '<p class="caption">If the agent returns JSON, choose Paste agent result.</p>' +
        (editor.fullPrompt ? '<details data-key="full-prompt"><summary>View full prompt</summary><textarea data-prompt readonly rows="6" class="want-text">' + e(editor.fullPrompt) + '</textarea></details>' : '') +
        '<div class="row">' +
        btn(editor.waiting, 'Copy prompt again') +
        btn('refresh', 'Check Figma') +
        '</div>',
      btn('cancel', 'Back') + btn('paste', 'Paste agent result', false, stop)
    );
  const context = `<label for="ps-context">Audit context · optional</label>
    <textarea id="ps-context" class="want-text" data-field="passContext" rows="4" placeholder="Task, design links or areas to check…">${e(editor.context)}</textarea>
    <p class="caption">Context is shared with editors of this file.</p>`;
  if (!p)
    return panel(
      '<div class="group"><b>Compare this design with the product</b><p>Copy the prompt and send it to your agent. The audit leaves your design unchanged.</p></div>' +
        '<div class="group">' +
        context +
        '</div>' +
        (sel.legacyStates
          ? states(sel.legacyStates, 'legacy')
          : draftStates
            ? 'Previous v2' + states(draftStates, 'v2')
            : ''),
      btn('audit', 'Copy audit prompt', true, stop)
    );
  const last = p.history[0];
  const selected = changes({ ...p, decisions: editor.decisions });
  const differences = p.inspection.rows.filter(r => r.status === 'difference');
  const pending = differences.filter(r => !editor.decisions.some(d => d.id === r.id));
  if (editor.confirming && hasEdits) {
    const cards = selected.map(r => {
      const option = editor.decisions.find(d => d.id === r.id)?.option;
      const target = p.inspection.targets.find(t => t.id === r.target)!;
      return `<div class="rb-row"><b>${e(target.name)} · ${e(r.display?.title ?? r.title)}</b>
        <p>Before · ${e(r.display?.figma ?? r.figma)}</p>
        <p>After · ${e(option || r.display?.change || r.proposal || r.code)}</p></div>`;
    });
    return panel(`<section class="group"><h3>Update the original in Figma</h3>
      ${cards.join('')}<p>Save your decisions, then copy the sync prompt for your agent. Only the changes above will be applied.</p></section>`,
      btn('edit', 'Back', false, stop) + btn('save', 'Save decisions', true, stop || !!sel.passportError));
  }
  if (last?.mode === 'sync' && editor.showResults)
    return panel(`<section class="group"><h3>Sync results</h3>
      <b>${last.resolved.length} fixed · ${differences.length} remaining</b>
      ${last.resolved.map(title => '<p>' + e(title) + '</p>').join('')}
      ${p.inspection.checks.map(check => '<p>' + e(check) + '</p>').join('')}</section>`,
      btn('overview', 'Back to Passport', true));

  const count = changes(p).length;
  const offerResults = last?.mode === 'sync' && editor.showResults === undefined && !hasEdits && !count;
  const result = last?.mode === 'sync'
    ? `<div class="ps-line"><b>${last.resolved.length} fixed · ${differences.length} remaining</b>${offerResults ? '' : btn('results', 'View results')}</div>`
    : '';
  const summary = `${result}${findings(p, editor, ready, !!pending.length || !!count || offerResults, sel.evidenceNode)}
    ${block && count ? '<p role="alert">' + e(block) + '</p>' : ''}
    <section class="ps-tools">
      ${last && p.history.length > 1 ? '<details data-key="latest"><summary>Since last check · ' + last.resolved.length + ' fixed</summary>' + last.details.map((x) => '<p>' + e(x) + '</p>').join('') + '</details>' : ''}
      ${overview(p)}
      <details data-key="context"><summary>Audit context</summary><div class="group">${context}</div></details>
    </section>
    ${btn('report', icon('copy') + 'Copy Linear report', false, hasEdits)}`;
  if (hasEdits) {
    const label = selected.length === 1 ? 'Review 1 selected change' : 'Review ' + selected.length + ' selected changes';
    return panel(summary, btn('discard', 'Discard', false, stop) +
      (selected.length ? btn('confirm', label, true, stop || !!sel.passportError)
        : btn('save', 'Save decisions', true, stop || !!sel.passportError)));
  }
  if (offerResults) return panel(summary, btn('results', 'View results', true));
  if (count && !block) return panel(summary, btn('sync', 'Copy sync prompt · ' + count, true, !ready));
  if (pending.length || (block && count)) {
    const n = pending.length;
    const label = n ? 'Review ' + n + (n === 1 ? ' change' : ' changes') : 'Review dependencies';
    return panel(summary, btn('review', label, true, stop));
  }
  return panel(summary, btn('verify', openChecks(p).length ? 'Copy follow-up prompt' : 'Copy verify prompt', true, !ready));
}
