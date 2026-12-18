import type { SelectionInfo } from '../shared/messages.ts';
import {
  areas,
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
  const intro = `<div class="ps-heading"><div><div class="caption">Component passport</div><h2>${e(sel.name)}</h2></div>${btn('refresh', 'Refresh')}</div>`;
  if (sel.remote)
    return '<div class="screen passport">' + intro + 'Open the main component in its library to start an audit.</div>';
  if (editor.pasting && !sel.pendingAt) {
    return `<div class="screen passport">
      <div class="ps-heading"><b>Paste agent result</b>${btn('back','Back')}</div>
      <label for="agent-reply">${e(sel.name)} · Agent reply</label>
      <textarea id="agent-reply" class="want-text" rows="8" data-field="passPaste" placeholder="Paste the agent’s JSON or text reply here…">${e(editor.pasted ?? '')}</textarea>
      <p class="caption">JSON imports findings into this component’s passport. A text reply can be converted in the same chat. No design layers change.</p>
      ${editor.pasteError ? '<p role="alert">'+e(editor.pasteError)+'</p>' : ''}
      ${editor.pasted?.trim() && editor.pasteError ? btn('convert','Copy JSON request'):''}
      ${editor.message ? '<p role="status">'+e(editor.message)+'</p>' : ''}
      ${editor.output ? '<textarea readonly class="want-text" rows="4">'+e(editor.output)+'</textarea>':''}
    </div><div class="foot ps-foot">${btn('manual','Import results',true,stop)}</div>`;
  }
  const pending = sel.pendingAt;
  return `<div class="screen passport">${intro}
    ${fileInput}
    ${sel.passportError ? '<p role="alert">' + e(sel.passportError) + '</p>' : ''}
    ${sel.pendingAt ? '<p>New results · ' + e(sel.pendingAt) + (hasEdits ? ' · Importing discards unsaved decisions.' : ' · Import to review.') + '</p>' : ''}
    ${
      p && p.history.length > 1
        ? `<details data-key="latest"><summary>Since last check · ${p.history[0]!.added.length} new · ${p.history[0]!.resolved.length} fixed</summary>
      ${p.history[0]!.details.map((x) => '<p>' + e(x) + '</p>').join('')}
      ${(['added', 'changed', 'removed'] as const).map((k) => (p.history[0]![k].length ? '<p>' + k + ' · ' + e(p.history[0]![k].join(', ')) + '</p>' : '')).join('')}
    </details>`
        : ''
    }
    ${editor.output ? '<div class="group"><p>' + e(editor.message ?? '') + '</p><textarea readonly class="want-text" rows="3">' + e(editor.output) + '</textarea></div>' : ''}
    ${
      p
        ? overview(p, editor)
        : `<div class="group"><b>Audit against product code</b>
      <p>Compare properties, variants, states and usage. Only passport metadata is saved. Design layers and code stay untouched.</p></div>
      ${sel.legacyStates ? states(sel.legacyStates, 'legacy') : draftStates ? '<div>Previous v2 · Recheck against this component' + states(draftStates, 'v2') + '</div>' : ''}`
    }
    <details data-key="context" ${p ? '' : 'open'}><summary>Audit context</summary>
      <textarea class="want-text" data-field="passContext" rows="5" placeholder="Task link, Figma references from any file, component paths or instructions…">${e(editor.context)}</textarea>
      <p class="caption">Optional · Links are read-only. Context is shared with editors of this file.</p>
      ${p ? btn('audit', 'Copy re-audit prompt', false, stop || hasEdits || !!pending) : ''}
    </details>
    ${p ? '<div class="row">' + btn('verify', 'Copy verify prompt', false, stop || hasEdits || !!pending || !!sel.passportError) + btn('report', 'Copy Linear report', false, hasEdits || !!pending) + '</div>' : ''}
    ${!pending ? '<p class="caption">If the agent saved results in Figma, click Refresh. If it replied in chat, paste its answer below.</p>' : ''}
    </div>
    <div class="foot ps-foot">
      ${editor.message && !editor.output ? '<p style="flex-basis:100%" role="status">' + e(editor.message) + '</p>' : ''}
      ${!pending && !hasEdits ? btn('paste','Paste agent result',false,stop):''}

      ${
        sel.pendingAt
          ? btn('import', 'Import results', true, stop)
          : !p
            ? btn('audit', 'Copy audit prompt', true, stop)
            : hasEdits
              ? btn('discard', 'Discard') + btn('save', 'Save decisions', true, stop || !!sel.passportError)
              : (block && changes(p).length && !editor.message ? '<span class="hint">' + e(block) + '</span>' : '') +
                btn('sync', 'Copy sync prompt · ' + changes(p).length, true, stop || !!block || !!sel.passportError)
      }
    </div>`;
}
