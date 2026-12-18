import type { SelectionInfo } from '../shared/messages.ts';
import {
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
  busy?: boolean;
  filter?: Filter;
  waiting?: 'audit' | 'sync' | 'verify' | 'prepare' | false;
  pasting?: boolean;
  pasted?: string;
  pasteError?: string;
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

type Filter = Finding['status'];
function row(r: Finding, index: number, p: Passport, editor: Editor) {
  const d = editor.decisions.find((x) => x.id === r.id);
  const t = p.inspection.targets.find((x) => x.id === r.target)!;
  const decided = d && d.choice !== 'note';
  const label = decided ? { apply: 'Sync', keep: 'Keep', skip: 'Skip' }[d.choice as 'apply' | 'keep' | 'skip'] : '';
  const caption =
    r.impact ||
    r.proposal ||
    (r.figma.length + r.code.length < 62 && r.figma !== r.code ? r.figma + ' → ' + r.code : r.area);
  const option = (value: string, title: string) =>
    `<button type="button" data-action="decision" data-index="${index}" data-choice="${value}" aria-pressed="${d?.choice === value}">${title}</button>`;
  const choices = `<div class="ps-options" role="group" aria-label="Decision for ${e(r.title)}">
    ${r.edit ? option('apply', 'Sync to Figma') : ''}${option('keep', 'Keep')}${option('skip', 'Skip')}
  </div>`;
  const target = p.inspection.targets.length > 1 ? e(t.name) + ' / ' : '';
  return `<details class="ps-finding" data-key="finding-${index}">
    <summary>
      <span class="ps-mark ps-${r.status}">${icon(r.status)}</span>
      <span class="ps-name"><strong>${e(r.title)}</strong><span>${e(caption)}</span></span>
      ${label ? '<span class="ps-chip">' + label + '</span>' : ''}${icon('down')}
    </summary>
    <div class="ps-body">
      <span class="ps-area">${target}${e(r.area)}</span>
      ${r.impact ? '<p>' + e(r.impact) + '</p>' : ''}
      <div class="ps-compare">
        <div><b>${icon('figma')}Figma</b>${e(r.figma)}</div>
        <div><b>${icon('code')}Code</b>${e(r.code)}</div>
      </div>
      ${r.proposal ? '<p><b>Suggested change</b><br>' + e(r.proposal) + '</p>' : ''}
      ${r.requires?.length ? '<p>Requires ' + e(r.requires.map((id) => p.inspection.rows.find((x) => x.id === id)?.title || id).join(', ')) + '</p>' : ''}
      ${r.status === 'difference' ? choices : ''}
      ${r.options && d?.choice === 'apply' ? '<select class="input" aria-label="Architecture" data-pass="option" data-index="' + index + '"><option value="">Choose an option…</option>' + r.options.map((o) => '<option value="' + e(o) + '" ' + (d.option === o ? 'selected' : '') + '>' + e(o) + '</option>').join('') + '</select>' : ''}
      ${d || r.status !== 'difference' ? `<input class="input" data-field="${r.status === 'difference' ? 'passReason' : 'passNote'}" data-index="${index}" aria-label="Design note" placeholder="${d?.choice === 'keep' ? 'Why keep this difference?' : 'Add a note (optional)'}" value="${e(d?.reason ?? '')}"/>` : ''}
      <details data-key="proof-${index}" class="ps-proof"><summary>View evidence</summary>
        <p>${e(r.ref)}</p><p>${e(r.id)} · ${e(r.kind)} · ${e(t.nodeId || t.parentId)}</p>
        ${r.edit === 'docs' ? '<p>Documentation · ' + (r.scope ? 'Update ' + e(r.scope) : 'Create new frame') + '</p>' : ''}
      </details>
    </div>
  </details>`;
}

function findings(p: Passport, editor: Editor, ready: boolean) {
  const i = p.inspection;
  const checks = openChecks(p);
  const issues = i.rows.filter((r) => r.status === 'difference');
  const matches = i.rows.filter((r) => r.status === 'match');
  const current = editor.filter ?? (issues.length ? 'difference' : checks.length ? 'unchecked' : 'match');
  const pending = issues.filter((r) => !editor.decisions.some((d) => d.id === r.id));
  const metric = (status: Filter, title: string, n: number) =>
    `<button data-action="filter" data-filter="${status}" aria-pressed="${current === status}">
      <span><i class="ps-dot ps-${status}"></i>${title}</span><strong>${n}</strong></button>`;
  const visible = i.rows.map((r, k) => (r.status === current ? row(r, k, p, editor) : '')).join('');
  const extra =
    current === 'unchecked'
      ? checks.filter(
          (c) =>
            !i.rows.some(
              (r) => r.status === 'unchecked' && i.targets.find((t) => t.id === r.target)?.name + ' · ' + r.title === c
            )
        )
      : [];
  const followUp = checks.length ? btn('verify', 'Copy follow-up prompt', false, !ready) : '';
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
    ${current !== 'unchecked' && checks.length ? '<div class="ps-line"><span>' + checks.length + ' left to check</span>' + followUp + '</div>' : ''}`;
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
    ${h.decisions.map((d) => '<p>' + e([d.id, d.choice, d.option, d.reason].filter(Boolean).join(' · ')) + '</p>').join('')}</div>`
      )
      .join('')}
  </details>`;
}

export function renderPassport(sel: Component, editor: Editor, fileInput: string, draftStates?: States) {
  const p = sel.passport,
    hasEdits = dirty(editor, p);
  const stop = !!(editor.busy || fileInput || sel.remote);
  const block = p ? syncBlocker(p) : '';
  const ready = !stop && !hasEdits && !sel.passportError;
  const reviewing = p && !editor.waiting && !sel.pendingAt && !sel.remote;
  const intro = `<div class="ps-heading"><span class="ps-emblem">${icon('component')}</span>
    <div><h2>${e(sel.name)}</h2><span class="caption">${p ? 'Audited ' + e(p.inspection.at.slice(0, 10)) : sel.variantCount + ' variants'}</span></div>
    ${reviewing ? btn('audit', icon('again') + 'Run again', false, !ready) : ''}</div>`;
  if (sel.remote)
    return '<div class="screen passport">' + intro + 'Open the main component in its library to start an audit.</div>';
  if (editor.pasting && !sel.pendingAt) {
    return `<div class="screen passport">
      <div class="ps-heading"><b>Paste agent result</b>${btn('back', 'Back')}</div>
      <label for="agent-reply">${e(sel.name)} · Agent reply</label>
      <textarea id="agent-reply" class="want-text" rows="8" data-field="passPaste" placeholder="Paste the agent’s JSON or text reply here…">${e(editor.pasted ?? '')}</textarea>
      <p class="caption">JSON imports findings into this component’s passport. A text reply can be converted in the same chat. No design layers change.</p>
      ${editor.pasteError ? '<p role="alert">' + e(editor.pasteError) + '</p>' : ''}
      ${editor.pasted?.trim() && editor.pasteError ? btn('convert', 'Copy JSON request') : ''}
      ${editor.message ? '<p role="status">' + e(editor.message) + '</p>' : ''}
      ${editor.output ? '<textarea readonly class="want-text" rows="4">' + e(editor.output) + '</textarea>' : ''}
    </div><div class="foot ps-foot">${btn('manual', 'Import results', true, stop)}</div>`;
  }
  const status =
    !editor.waiting && editor.message && !editor.output ? '<p role="status">' + e(editor.message) + '</p>' : '';
  const error = sel.passportError ? '<p role="alert">' + e(sel.passportError) + '</p>' : '';
  const output = editor.output
    ? '<textarea readonly class="want-text" rows="4">' + e(editor.output) + '</textarea>'
    : '';
  const panel = (
    body: string,
    foot: string
  ) => `<div class="screen passport">${intro}${fileInput}${error}${body}${output}</div>
    <div class="foot ps-foot">${status}${foot}</div>`;
  if (sel.pendingAt)
    return panel(
      '<b>Results received from Figma</b><p>Import to review the findings. Design layers stay unchanged.</p>' +
        (hasEdits ? '<p>Importing discards unsaved decisions.</p>' : ''),
      btn('import', 'Import results', true, stop)
    );
  if (editor.waiting)
    return panel(
      `<div class="group"><b>${editor.waiting === 'sync' ? 'Sync prompt' : editor.waiting === 'verify' ? 'Follow-up prompt' : editor.waiting === 'prepare' ? 'Prepare sync' : 'Audit prompt'} · Waiting for results</b><p>Send the prompt in your product repo. Paste the reply here when it’s ready.</p></div>` +
        '<p class="caption">Saved directly in Figma? The result appears when you return to the plugin.</p>' +
        '<div class="row">' +
        btn(editor.waiting, 'Copy prompt again') +
        btn('refresh', 'Check Figma') +
        '</div>',
      btn('cancel', 'Back') + btn('paste', 'Paste agent result', true, stop)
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
  const count = changes(p).length;
  const summary = `${findings(p, editor, ready)}
    ${block && count ? '<p role="alert">' + e(block) + '</p>' : ''}
    <section class="ps-tools">
      ${last && p.history.length > 1 ? '<details data-key="latest"><summary>Since last check · ' + last.resolved.length + ' fixed</summary>' + last.details.map((x) => '<p>' + e(x) + '</p>').join('') + '</details>' : ''}
      ${overview(p)}
      <details data-key="context"><summary>Audit context</summary><div class="group">${context}</div></details>
    </section>
    ${openChecks(p).length ? '' : btn('verify', 'Copy verify prompt', false, !ready)}
    ${btn('report', icon('copy') + 'Copy Linear report', false, hasEdits)}`;
  const rebuild = `<button class="btn ${count ? 'btn-secondary' : 'btn-primary'}" data-action="route" data-route="Rebuild">${count ? 'Rebuild' : 'Continue to Rebuild'} ${icon('arrow')}</button>`;
  return panel(
    summary,
    hasEdits
      ? btn('discard', 'Discard') + btn('save', 'Save decisions', true, stop || !!sel.passportError)
      : rebuild + (count ? btn('sync', 'Copy sync prompt · ' + count, true, !ready || !!block) : '')
  );
}
