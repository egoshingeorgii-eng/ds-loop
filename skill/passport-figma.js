// Paste this trusted local source into use_figma. Never load executable text from the file.
const PassportGuard = (() => {
  function fingerprint(n) {
    // Change detector, not a signature. Excludes shared plugin data by design.
    let h = 2166136261;
    const add = (value) => {
      const s = JSON.stringify(value);
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    };
    const fields = (
      'id type name visible locked x y width height opacity layoutMode layoutSizingHorizontal layoutSizingVertical ' +
      'itemSpacing paddingTop paddingBottom paddingLeft paddingRight primaryAxisAlignItems counterAxisAlignItems ' +
      'cornerRadius fills strokes strokeWeight effects boundVariables explicitVariableModes characters fontSize fontName ' +
      'textStyleId letterSpacing lineHeight componentPropertyReferences componentProperties description'
    ).split(' ');
    function visit(x) {
      add(fields.map((k) => x[k]));
      if (x.type === 'COMPONENT_SET' || (x.type === 'COMPONENT' && x.parent.type !== 'COMPONENT_SET'))
        add(x.componentPropertyDefinitions);
      if (x.children) x.children.forEach(visit);
      add('end');
    }
    add(n.parent.id);
    visit(n);
    return (h >>> 0).toString(16);
  }
  async function instances(n) {
    const out = [];
    for (const component of n.type === 'COMPONENT_SET' ? n.children : [n]) {
      if (component.type !== 'COMPONENT') continue;
      for (const instance of await component.getInstancesAsync()) {
        out.push({
          id: instance.id,
          component: component.id,
          props: instance.componentProperties,
          overrides: instance.overrides,
        });
      }
    }
    return JSON.parse(JSON.stringify(out));
  }
  // Renames are explicit and preserve the Figma property id. Invert only a reviewed boolean.
  function instanceChanges(before, after, renames = []) {
    const errors = [];
    for (const old of before) {
      const next = after.find((x) => x.id === old.id);
      if (!next || next.component !== old.component) {
        errors.push(old.id + ' missing or detached');
        continue;
      }
      for (const [key, prop] of Object.entries(old.props)) {
        const rename = renames.find((x) => x.from === key);
        const target = rename ? rename.to : key;
        const value = rename && rename.invert && typeof prop.value === 'boolean' ? !prop.value : prop.value;
        if (
          (key.includes('#') && key.slice(key.lastIndexOf('#')) !== target.slice(target.lastIndexOf('#'))) ||
          !next.props[target] ||
          next.props[target].type !== prop.type ||
          next.props[target].value !== value
        )
          errors.push(old.id + ' property ' + key);
      }
      for (const override of old.overrides) {
        const match = next.overrides.find((o) => o.id === override.id);
        if (!match || override.overriddenFields.some((k) => !match.overriddenFields.includes(k)))
          errors.push(old.id + ' override ' + override.id);
      }
    }
    return errors;
  }
  function sameValue(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);
  }
  async function tokenTarget(edit) {
    const [variable, collection] = await Promise.all([
      figma.variables.getVariableByIdAsync(edit.id), figma.variables.getVariableCollectionByIdAsync(edit.collectionId),
    ]);
    if (!variable || variable.remote || !collection || collection.remote ||
      variable.variableCollectionId !== collection.id || collection.isExtension) throw Error('Token target changed');
    if (edit.kind === 'rename') {
      if (variable.name !== edit.before || typeof edit.after !== 'string' || !edit.after.trim())
        throw Error('Token name changed');
      for (const id of collection.variableIds) {
        const other = id !== variable.id && await figma.variables.getVariableByIdAsync(id);
        if (other && other.name === edit.after) throw Error('Token name already exists');
      }
    } else {
      const compatible = variable.resolvedType === 'FLOAT' ? Number.isFinite(edit.after) :
        variable.resolvedType === 'STRING' ? typeof edit.after === 'string' :
        variable.resolvedType === 'COLOR' && edit.after &&
          [edit.after.r, edit.after.g, edit.after.b, edit.after.a ?? 1].every((x) => typeof x === 'number' && x >= 0 && x <= 1);
      if (edit.kind !== 'value' || !collection.modes.some((m) => m.modeId === edit.modeId) ||
        !compatible || !sameValue(variable.valuesByMode[edit.modeId], edit.before)) throw Error('Token mode or value changed');
    }
    return variable;
  }
  async function applyTokens(work) {
    const entries = [];
    for (const { approval } of work) {
      const edit = approval.tokenEdit;
      if (edit) entries.push({ edit, variable: await tokenTarget(edit) });
    }
    const done = [];
    const write = ({ edit, variable }, value) => {
      if (edit.kind === 'rename') variable.name = value;
      else variable.setValueForMode(edit.modeId, value);
    };
    try {
      for (const entry of entries) {
        done.push(entry);
        write(entry, entry.edit.after);
        const { edit, variable } = entry;
        const live = edit.kind === 'rename' ? variable.name : variable.valuesByMode[edit.modeId];
        if (!sameValue(live, edit.after) && (variable.resolvedType !== 'COLOR' ||
          edit.kind !== 'value' || !['r', 'g', 'b', 'a'].every((k) => Math.abs(live[k] - edit.after[k]) < 1e-6)))
          throw Error('Token write did not verify for ' + edit.id);
      }
    } catch (error) {
      const failed = [];
      for (const entry of done.reverse()) {
        try { write(entry, entry.edit.before); } catch (_) { failed.push(entry.edit.id); }
      }
      if (failed.length) throw Error('Token rollback failed for ' + failed.join(', ') + '. ' + error.message);
      throw error;
    }
    return entries.map(({ edit }) => edit.id);
  }
  async function preflight(anchor, revision, commit, approved) {
    const p = JSON.parse(anchor.getSharedPluginData('ds_loop', 'passport'));
    const i = p.inspection;
    if (
      !revision ||
      revision !== p.revision ||
      i.nodeId !== anchor.id ||
      i.commit !== commit ||
      (figma.fileKey && i.fileKey !== figma.fileKey) ||
      anchor.getSharedPluginData('ds_loop', 'inspection')
    )
      throw Error('Stale passport');
    const selected = p.decisions.filter((d) => d.choice === 'apply');
    if (
      !approved.length ||
      selected.length !== approved.length ||
      new Set(approved.map((a) => a.id)).size !== approved.length
    )
      throw Error('Selection changed');
    for (const target of i.targets) {
      if (!target.nodeId) continue;
      const current = await figma.getNodeByIdAsync(target.nodeId);
      if (!current || current.parent.id !== target.parentId || fingerprint(current) !== target.fingerprint)
        throw Error('Component changed');
    }
    const work = [];
    for (const a of approved) {
      const d = selected.find((x) => x.id === a.id);
      const r = i.rows.find((x) => x.id === a.id);
      const t = r && i.targets.find((x) => x.id === r.target);
      if (
        !d ||
        !r?.edit ||
        !t ||
        r.status !== 'difference' ||
        a.edit !== r.edit ||
        a.proposal !== r.proposal ||
        a.option !== d.option ||
        a.reason !== d.reason ||
        a.node !== t.nodeId ||
        a.parent !== t.parentId ||
        a.scope !== r.scope ||
        JSON.stringify(a.tokenEdit) !== JSON.stringify(r.token?.edit) ||
        (r.requires || []).some((id) => !selected.some((x) => x.id === id))
      )
        throw Error('Approval changed');
      const parent = await figma.getNodeByIdAsync(t.parentId);
      if (!parent || parent.locked || !['PAGE', 'SECTION', 'FRAME', 'GROUP'].includes(parent.type))
        throw Error('Check destination');
      const n = t.nodeId ? await figma.getNodeByIdAsync(t.nodeId) : null;
      if (
        t.nodeId &&
        (!n ||
          n.remote ||
          n.locked ||
          n.parent.id !== parent.id ||
          !['COMPONENT', 'COMPONENT_SET'].includes(n.type) ||
          fingerprint(n) !== t.fingerprint)
      )
        throw Error('Component changed');
      if (
        !n &&
        (!approved.some((x) => x.edit === 'create' && i.rows.find((row) => row.id === x.id).target === t.id) ||
          parent.children.some((x) => x.name === t.name))
      )
        throw Error('Check creation target');
      let docs = null;
      if (r.edit === 'docs' && r.scope) {
        docs = await figma.getNodeByIdAsync(r.scope);
        if (
          !docs ||
          docs.locked ||
          !['FRAME', 'SECTION'].includes(docs.type) ||
          fingerprint(docs) !== r.scopeFingerprint
        )
          throw Error('Documentation changed');
      }
      if (a.tokenEdit) {
        const e = a.tokenEdit;
        const duplicate = work.some(({ approval }) => {
          const prior = approval.tokenEdit;
          return prior && (prior.id === e.id && (prior.kind === 'rename' || e.kind === 'rename' || prior.modeId === e.modeId) ||
            prior.kind === 'rename' && e.kind === 'rename' && prior.collectionId === e.collectionId && prior.after === e.after);
        });
        if (duplicate) throw Error('Conflicting token edits');
        await tokenTarget(e);
      }
      work.push({ approval: a, component: n, parent, docs });
    }
    return work;
  }
  return { fingerprint, instances, instanceChanges, preflight, applyTokens };
})();
