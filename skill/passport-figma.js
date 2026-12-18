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
      const t = i.targets.find((x) => x.id === r.target);
      if (
        !d ||
        !r.edit ||
        r.status !== 'difference' ||
        a.edit !== r.edit ||
        a.proposal !== r.proposal ||
        a.option !== d.option ||
        a.reason !== d.reason ||
        a.node !== t.nodeId ||
        a.parent !== t.parentId ||
        a.scope !== r.scope ||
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
      work.push({ approval: a, component: n, parent, docs });
    }
    return work;
  }
  return { fingerprint, instances, instanceChanges, preflight };
})();
