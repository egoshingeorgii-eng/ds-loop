import type { SelectionInfo } from '../shared/messages.ts';
import {
  areas,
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

function states(s: States, key: string) {
  const cell = (c?: States['rows'][number]['code']) =>
    `<td class="ps-${c?.status ?? ''}">${c?.status === 'ok' ? '✓' : (c?.status ?? '—')}</td>`;
  return `<details data-key="states-${key}"><summary>States · ${s.rows.length}</summary>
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
function row(r: Finding, d: Decision | undefined, index: number) {
  const selected = (value: string) => (d?.choice === value ? 'selected' : '');
  return `<div class="ps-row">
    <details data-key="finding-${index}"><summary><span class="ps-${r.status}">${e(r.title)}</span> · ${e(r.edit ?? r.status)}</summary>
      <div class="ps-pair"><b>Figma</b><span>${e(r.figma)}</span><b>Code</b><span>${e(r.code)}</span></div>
      ${r.edit === 'docs' ? '<p>Documentation · ' + (r.scope ? 'Update ' + e(r.scope) : 'Create new frame') + '</p>' : ''}
      <p class="caption">${e(r.id)} · ${e(r.kind)} · ${e(r.ref)}</p>
      ${r.requires?.length ? '<p>Requires ' + e(r.requires.join(', ')) + '</p>' : ''}
      ${r.status !== 'difference' ? `<input class="input" data-field="passNote" data-index="${index}" aria-label="Design note" placeholder="Why does it work this way?" value="${e(d?.reason ?? '')}"/>` : ''}
    </details>
    ${r.proposal ? '<p>' + e(r.proposal) + '</p>' : ''}
    ${
      r.status === 'difference'
        ? `<select class="input" data-pass="choice" data-index="${index}" aria-label="Decision for ${e(r.title)}">
      <option value="">Review later</option>${r.edit ? '<option value="apply" ' + selected('apply') + '>Sync to Figma</option>' : ''}
      <option value="keep" ${selected('keep')}>Keep difference</option><option value="skip" ${selected('skip')}>Skip</option></select>
      ${r.options && d?.choice === 'apply' ? '<select class="input" aria-label="Architecture" data-pass="option" data-index="' + index + '"><option value="">Choose an option…</option>' + r.options.map((o) => '<option value="' + e(o) + '" ' + (d.option === o ? 'selected' : '') + '>' + e(o) + '</option>').join('') + '</select>' : ''}
      ${d ? `<input class="input" data-field="passReason" data-index="${index}" aria-label="Reason" placeholder="${d.choice === 'keep' ? 'Why keep this difference?' : 'Note (optional)'}" value="${e(d.reason)}"/>` : ''}`
        : ''
    }
    </div>`;
}
function overview(p: Passport, editor: Editor) {
  const i = p.inspection;
  const kept = new Set(editor.decisions.filter((d) => d.choice === 'keep').map((d) => d.id));
  const count = (s: string) => i.rows.filter((r) => r.status === s && !kept.has(r.id)).length;
  return `<div class="ps-counts">${['difference', 'unchecked', 'match'].map((s, j) => `<div><b class="ps-${s}">${count(s)}</b>${['Open', 'Unchecked', 'Matched'][j]}</div>`).join('')}</div>
  <p class="caption">${kept.size ? kept.size + ' kept · ' : ''}${e(i.mode)} · ${e(i.at.slice(0, 10))} · ${e(i.commit.slice(0, 9))}</p>
  ${i.targets
    .map((t) => {
      const all = i.rows.filter((r) => r.target === t.id);
      return `<section class="ps-target"><strong>${e(t.name)}</strong> · ${t.nodeId ? 'Update in place · ' + e(t.nodeId) : 'Create in ' + e(t.parentId)}
      <details data-key="sources-${t.id}"><summary>Overview</summary>
        <div class="ps-pair"><b>Code</b><span>${e(t.code)}</span><b>Storybook</b><span>${e(t.storybook)}</span><b>Code Connect</b><span>${e(t.connect)}</span></div>
      </details>
      ${areas
        .map((area) => {
          const group = all.filter((r) => r.area === area);
          const diff = group.filter((r) => r.status === 'difference');
          return group.length
            ? `<details data-key="group-${t.id}-${area}" ${diff.length ? 'open' : ''}>
          <summary>${area === 'States' ? 'State findings' : area} · ${group.length}</summary>
          ${group
            .map((r) =>
              row(
                r,
                editor.decisions.find((d) => d.id === r.id),
                i.rows.indexOf(r)
              )
            )
            .join('')}</details>`
            : '';
        })
        .join('')}
      ${states(t.states, t.id)}
    </section>`;
    })
    .join('')}
  ${i.checks.length ? '<div class="group"><b>Verification</b>' + i.checks.map((x) => '<p>' + e(x) + '</p>').join('') + '</div>' : ''}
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
  const intro = `<div class="ps-heading"><div><div class="caption">${p ? 'Audit results' : 'Component passport'}</div><h2>${e(sel.name)}</h2></div></div>`;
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
  const checks = openChecks(p);
  const open = p.inspection.rows.filter(
    (r) => r.status === 'difference' && !editor.decisions.some((d) => d.id === r.id)
  );
  const items = open
    .slice(0, 3)
    .map((r) => '<li>' + e(r.impact || (r.proposal && r.proposal.length < 95 ? r.proposal : r.title)) + '</li>')
    .join('');
  const last = p.history[0];
  const ready = !stop && !hasEdits && !sel.passportError;
  const summary = `<div class="row">${btn('audit', 'Run again · Copy audit prompt', false, !ready)}</div><div class="group"><b>${open.length ? open.length + ' differences to review' : 'No decisions left open'}</b>
    ${items ? '<ul class="ps-list">' + items + '</ul>' : ''}
    ${open.length > 3 ? '<span class="caption">See all ' + open.length + ' in the comparison below.</span>' : ''}
    </div>
    ${checks.length ? '<div class="group"><details data-key="unknown"><summary>Still to check · ' + checks.length + '</summary><ul class="ps-list">' + checks.map((x) => '<li>' + e(x) + '</li>').join('') + '</ul></details>' + btn('verify', 'Copy follow-up prompt', false, !ready) + '</div>' : ''}
    <div class="group"><b>Plan your changes</b><p>Rebuild carries these findings into a separate draft. Describe what you want to change there.</p></div>
    ${changes(p).length ? '<div class="group">Update the original instead' + btn('sync', 'Copy sync prompt · ' + changes(p).length, false, !ready || !!block) + (block ? '<p>' + e(block) + '</p>' : '') + '</div>' : ''}
    ${!changes(p).length && open.some((r) => r.edit) ? '<p class="caption">To sync the original, choose edits in the comparison and save them.</p>' : ''}
    ${open.some((r) => !r.edit) ? '<div class="group"><p class="caption">Some differences have no proposed edit. Ask the agent for options before changing the original.</p>' + btn('prepare', 'Prepare sync · Copy prompt', false, !ready) + '</div>' : ''}
    <details data-key="comparison"><summary>Compare details and choose changes</summary>${overview(p, editor)}</details>
    ${last && p.history.length > 1 ? '<details data-key="latest"><summary>Since last check · ' + last.resolved.length + ' fixed</summary>' + last.details.map((x) => '<p>' + e(x) + '</p>').join('') + '</details>' : ''}
    <details data-key="context"><summary>Edit audit context</summary><div class="group">${context}</div></details>
    ${checks.length ? '' : btn('verify', 'Copy verify prompt', false, !ready)}
    ${btn('report', 'Copy Linear report', false, hasEdits)}`;
  return panel(
    summary,
    hasEdits
      ? btn('discard', 'Discard') + btn('save', 'Save decisions', true, stop || !!sel.passportError)
      : '<button class="btn btn-primary" data-action="route" data-route="Rebuild">Continue to Rebuild →</button>'
  );
}
