"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));

  // src/shared/contract.ts
  var NAMESPACE = "ds_loop";
  var Keys = {
    profile: "profile",
    passport: "passport",
    inspection: "inspection",
    states: "states",
    type: "type",
    draft: "draft",
    mapping: "mapping",
    board: "board",
    request: "request",
    run: "run",
    /** Dropped from the flow (CONTRACT §4); kept so the name stays reserved. */
    answers: "answers"
  };
  var CONTRACT_VERSION = 1;
  var BASE_IDS = [
    "shadcn-baseui",
    "shadcn-radix",
    "baseui",
    "radix",
    "react-aria",
    "mui",
    "other"
  ];
  function isProjectProfile(value) {
    if (typeof value !== "object" || value === null) return false;
    const v = value;
    return v.v === CONTRACT_VERSION && typeof v.base === "string" && BASE_IDS.includes(v.base) && typeof v.baseLabel === "string" && Array.isArray(v.packages);
  }
  function isComponentTypeRecord(value) {
    if (typeof value !== "object" || value === null) return false;
    const v = value;
    return v.v === CONTRACT_VERSION && typeof v.type === "string";
  }
  var lookOf = (r) => (r == null ? void 0 : r.look) === "designer" ? "designer" : "repo";
  var targetOf = (r) => (r == null ? void 0 : r.target) === "existing" ? "existing" : "v2";
  var isReference = (x) => {
    if (typeof x !== "object" || x === null) return false;
    const r = x;
    return typeof r.nodeId === "string" && typeof r.name === "string" && (r.takeOnly === void 0 || typeof r.takeOnly === "string");
  };
  function readRequestRecord(value) {
    if (typeof value !== "object" || value === null) return void 0;
    const v = value;
    if (v.v !== CONTRACT_VERSION || typeof v.text !== "string") return void 0;
    const refs = Array.isArray(v.references) ? v.references.filter(isReference) : [];
    return {
      v: CONTRACT_VERSION,
      text: v.text,
      references: refs.map((r) => {
        var _a;
        return { nodeId: r.nodeId, name: r.name, takeOnly: (_a = r.takeOnly) != null ? _a : "" };
      }),
      // Unknown values (a newer plugin's) read as the default rather than failing the whole record.
      look: lookOf({ look: v.look }),
      target: targetOf({ target: v.target }),
      updatedAt: typeof v.updatedAt === "string" ? v.updatedAt : ""
    };
  }
  function parseStored(raw) {
    if (raw === "") return void 0;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return void 0;
    }
  }

  // src/shared/rebuild.ts
  function auditedProduct(p) {
    if (!p) return;
    const anchors = p.inspection.targets.filter((t) => t.nodeId === p.inspection.nodeId);
    if (anchors.length !== 1) return;
    const ref = anchors[0].code.trim();
    const match = /^(?:[\w@./()\[\]-]+\/)?([A-Z][\w$]*)\.[jt]sx?(?:#([A-Z][\w$]*))?(?::\d+(?:-\d+)?)?$/.exec(ref);
    if (!match || match[2] && match[2] !== match[1]) return;
    return { type: match[1], ref };
  }

  // src/shared/integrations.ts
  var withMarks = (profile, marks) => __spreadProps(__spreadValues({}, profile), {
    integrations: { codeConnect: marks.codeConnect, console: marks.console }
  });

  // src/shared/readBase.ts
  var RESOLVE_TTL_MS = 24 * 60 * 60 * 1e3;

  // src/shared/run.ts
  function fitsEntry(key, json) {
    let bytes = NAMESPACE.length + key.length;
    for (const ch of json) {
      const cp = ch.codePointAt(0);
      bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
      if (bytes > 1e5) return false;
    }
    return true;
  }

  // src/shared/passport.ts
  var areas = [
    "Anatomy",
    "Properties",
    "Variants",
    "States",
    "Tokens",
    "Accessibility",
    "Usage",
    "Documentation",
    "Code Connect"
  ];
  var kinds = ["prop", "internal", "css", "data", "composition", "figma", "other"];
  var str = (x) => typeof x === "string";
  var filled = (x) => str(x) && !!x.trim();
  var strings = (x) => Array.isArray(x) && x.every(filled);
  var unique = (xs) => new Set(xs).size === xs.length;
  var ids = (xs) => Array.isArray(xs) && xs.every((x) => filled(x == null ? void 0 : x.id) && /^[a-zA-Z0-9._-]+$/.test(x.id)) && unique(xs.map((x) => x.id));
  var node = (s) => str(s) && /^\d+:\d+$/.test(s);
  var date = (s) => str(s) && Number.isFinite(Date.parse(s));
  var sha = (s) => str(s) && /^[a-f0-9]{7,64}$/i.test(s);
  var cell = (c) => c && ["ok", "gap", "n/a"].includes(c.status) && (c.value === void 0 || str(c.value) || typeof c.value === "boolean") && [c.ref, c.layer, c.property, c.q].every((x) => x === void 0 || str(x));
  function validStates(s) {
    return (s == null ? void 0 : s.v) === 1 && str(s.codeFrom) && ids(s.rows) && ids(s.questions) && (!s.verified || date(s.verified.at) && sha(s.verified.commit)) && s.rows.every(
      (r) => filled(r.state) && ["state", "keyboard", "content"].includes(r.kind) && ["base", "apg", "repo", "figma"].includes(r.source) && filled(r.ref) && cell(r.figma) && (r.figma.status !== "ok" || filled(r.figma.property) || filled(r.figma.layer)) && (r.code === void 0 || cell(r.code)) && (r.storybook === void 0 || cell(r.storybook))
    ) && s.questions.every((q) => filled(q.text) && strings(q.rows) && q.rows.every((id) => s.rows.some((r) => r.id === id)));
  }
  function validTokenFinding(r) {
    const t = r.token;
    if (t === void 0) return true;
    if (!t || r.area !== "Tokens" || !["missing-code", "missing-figma", "value", "name", "unchecked", "match"].includes(t.reason) || r.status !== (t.reason === "match" ? "match" : t.reason === "unchecked" ? "unchecked" : "difference") || (t.figma === void 0 ? t.code === void 0 : !filled(t.figma)) || t.code !== void 0 && !filled(t.code) || t.mode !== void 0 && !str(t.mode)) return false;
    const e = t.edit;
    if (e === void 0) return r.edit === void 0;
    if (!e || r.edit !== "update" || !filled(e.id) || !filled(e.collectionId) || !t.figma || !t.code) return false;
    if (e.kind === "rename") return t.reason === "name" && filled(e.before) && filled(e.after);
    const literal = (v) => {
      var _a;
      return str(v) || (typeof v === "number" ? Number.isFinite(v) : !!v && [v.r, v.g, v.b, (_a = v.a) != null ? _a : 1].every((x) => typeof x === "number" && x >= 0 && x <= 1));
    };
    return e.kind === "value" && t.reason === "value" && filled(e.modeId) && literal(e.before) && literal(e.after);
  }
  function validInspection(i) {
    var _a;
    if (!((i == null ? void 0 : i.v) === 1 && filled(i.fileKey) && node(i.nodeId) && str(i.basedOn) && ["audit", "sync", "verify"].includes(i.mode) && date(i.at) && sha(i.commit) && str(i.context) && strings(i.checks) && (i.mode === "audit" || i.checks.length > 0) && ids(i.targets) && ((_a = i.targets[0]) == null ? void 0 : _a.nodeId) === i.nodeId && ids(i.rows) && i.rows.length > 0))
      return false;
    return unique(i.targets.map((t) => t.nodeId).filter(Boolean)) && i.targets.every(
      (t) => filled(t.name) && node(t.parentId) && (t.nodeId === "" || node(t.nodeId)) && (t.nodeId ? filled(t.fingerprint) : t.fingerprint === "") && filled(t.code) && filled(t.storybook) && filled(t.connect) && validStates(t.states) && i.rows.some((r) => r.target === t.id && (t.nodeId || r.edit === "create"))
    ) && i.rows.every((r) => {
      const t = i.targets.find((t2) => t2.id === r.target);
      return t && areas.includes(r.area) && kinds.includes(r.kind) && filled(r.title) && (r.impact === void 0 || filled(r.impact)) && (r.display === void 0 || r.display && filled(r.display.title) && filled(r.display.figma) && filled(r.display.product) && (r.display.change === void 0 || filled(r.display.change))) && (r.layers === void 0 || Array.isArray(r.layers) && r.layers.every(
        (l) => filled(l == null ? void 0 : l.label) && /^(?:I)?\d+:\d+(?:;\d+:\d+)*$/.test(l.nodeId) && str(l.nodeId) && (l.fileKey === void 0 || str(l.fileKey) && /^[a-zA-Z0-9]+$/.test(l.fileKey))
      )) && validTokenFinding(r) && filled(r.ref) && filled(r.figma) && filled(r.code) && ["match", "difference", "unchecked"].includes(r.status) && (r.status !== "match" || ![r.figma, r.code, r.ref].some((x) => /^(?:unchecked|unknown|not checked|—|\?)$/i.test(x.trim()))) && (r.edit !== "docs" || r.area === "Documentation") && (r.scope === void 0 || r.edit === "docs" && node(r.scope) && filled(r.scopeFingerprint)) && (r.proposal === void 0 || filled(r.proposal)) && (r.edit === void 0 || r.status === "difference" && filled(r.proposal) && (r.edit === "create" ? !t.nodeId : r.edit === "docs" || r.edit === "update" && !!t.nodeId)) && (r.options === void 0 || r.edit && strings(r.options) && r.options.length >= 2 && unique(r.options)) && (r.requires === void 0 || strings(r.requires) && r.requires.every((id) => id !== r.id && i.rows.some((x) => x.id === id && x.edit)));
    });
  }
  function validDecisions(ds) {
    return ids(ds) && ds.every((d) => ["apply", "keep", "skip", "note"].includes(d.choice) && str(d.option) && str(d.reason));
  }
  function readPassport(raw) {
    const p = parseStored(raw);
    if ((p == null ? void 0 : p.v) !== 1 || !filled(p.revision) || !validInspection(p.inspection) || !validDecisions(p.decisions) || !Array.isArray(p.history) || !p.history.every(
      (h) => date(h == null ? void 0 : h.at) && sha(h.commit) && ["audit", "verify", "sync"].includes(h.mode) && [h.added, h.changed, h.resolved, h.removed, h.details].every(strings) && validDecisions(h.decisions)
    ))
      return;
    try {
      review(p, p.decisions, p.revision);
    } catch (e) {
      return;
    }
    return p;
  }
  function signature(i, r) {
    const t = i.targets.find((t2) => t2.id === r.target);
    return JSON.stringify([
      t.id,
      t.nodeId,
      t.parentId,
      t.code,
      r.area,
      r.kind,
      r.title,
      r.figma,
      r.code,
      r.status,
      r.edit,
      r.proposal,
      r.options,
      r.requires,
      r.scope,
      r.token
    ]);
  }
  function mergeInspection(previous, i, revision) {
    var _a, _b, _c, _d, _e, _f;
    if (!validInspection(i) || i.basedOn !== ((_a = previous == null ? void 0 : previous.revision) != null ? _a : "") || !previous && i.mode !== "audit" || previous && (i.nodeId !== previous.inspection.nodeId || i.fileKey !== previous.inspection.fileKey))
      throw Error("Stale or invalid result. Run the audit again.");
    const old = previous == null ? void 0 : previous.inspection;
    const event = {
      at: i.at,
      mode: i.mode,
      commit: i.commit,
      added: [],
      changed: [],
      resolved: [],
      removed: [],
      details: [],
      decisions: (_b = previous == null ? void 0 : previous.decisions) != null ? _b : []
    };
    const decisions = [];
    for (const r of i.rows) {
      const before = old == null ? void 0 : old.rows.find((x) => x.id === r.id);
      if (!old || !before) event.added.push(r.title);
      else if (signature(old, before) !== signature(i, r)) {
        const values = [r.title];
        if (before.figma !== r.figma) values.push("Figma " + before.figma + " \u2192 " + r.figma);
        if (before.code !== r.code) values.push("Code " + before.code + " \u2192 " + r.code);
        if (values.length > 1) event.details.push(values.join(" \xB7 "));
        if (before.status === "difference" && r.status === "match") event.resolved.push(r.title);
        else event.changed.push(r.title);
      } else {
        const d = previous == null ? void 0 : previous.decisions.find((d2) => d2.id === r.id);
        if (d && d.choice !== "apply") decisions.push(d);
      }
    }
    for (const r of (_c = old == null ? void 0 : old.rows) != null ? _c : []) if (!i.rows.some((x) => x.id === r.id)) event.removed.push(r.title);
    if (old) {
      const coverage = (inspection) => {
        const map = /* @__PURE__ */ new Map();
        for (const t of inspection.targets) {
          for (const r of t.states.rows) {
            const cells = [r.figma, r.code, r.storybook].map((c) => {
              var _a2;
              return (_a2 = c == null ? void 0 : c.status) != null ? _a2 : "unchecked";
            });
            map.set(t.id + " \xB7 " + r.kind + " \xB7 " + r.state, cells.join(" / "));
          }
          for (const q of t.states.questions) map.set(t.id + " \xB7 " + q.id, q.text);
        }
        return map;
      };
      const prior = coverage(old), next = coverage(i);
      for (const key of /* @__PURE__ */ new Set([...prior.keys(), ...next.keys()])) {
        if (prior.get(key) !== next.get(key))
          event.details.push(key + " \xB7 " + ((_d = prior.get(key)) != null ? _d : "absent") + " \u2192 " + ((_e = next.get(key)) != null ? _e : "absent"));
      }
    }
    return { v: 1, revision, inspection: i, decisions, history: [event, ...(_f = previous == null ? void 0 : previous.history) != null ? _f : []].slice(0, 10) };
  }
  function review(p, ds, revision) {
    if (!validDecisions(ds)) throw Error("Invalid decisions.");
    for (const d of ds) {
      const r = p.inspection.rows.find((r2) => r2.id === d.id);
      if (!r || (d.choice === "note" ? r.status === "difference" : r.status !== "difference") || ["keep", "note"].includes(d.choice) && !filled(d.reason) || d.choice === "apply" && (!r.edit || r.options && !r.options.includes(d.option))) {
        throw Error("Choose an option for each selected change and explain each kept difference.");
      }
    }
    return __spreadProps(__spreadValues({}, p), { decisions: ds, revision });
  }
  var ReplyError = class extends Error {
    constructor(recovery, message) {
      super(message);
      this.recovery = recovery;
    }
  };
  function pastedInspection(text, fileKey, nodeId, revision) {
    var _a, _b;
    const blocks = [...text.matchAll(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gim)];
    if (blocks.length > 1) throw Error("Paste only one result at a time.");
    const data = parseStored(((_b = (_a = blocks[0]) == null ? void 0 : _a[1]) != null ? _b : text).trim());
    if (!validInspection(data))
      throw new ReplyError(
        "convert",
        "This reply needs DS Loop JSON. Copy the request below into the same chat, then paste the returned JSON here."
      );
    if (data.fileKey !== fileKey || data.nodeId !== nodeId)
      throw Error("This result belongs to a different file or component.");
    if (data.basedOn !== revision || !revision && data.mode !== "audit")
      throw new ReplyError("audit", "This result is out of date. Request a new audit.");
    return data;
  }
  function evidenceLayers(r) {
    var _a, _b;
    if (r.layers) return r.layers;
    const ids2 = /* @__PURE__ */ new Set();
    if (!r.ref.includes("://")) {
      const group = r.ref.match(/^(?:Figma\s+)?(\d+:\d+(?:\s*,\s*\d+:\d+)*)(?=\s|$|[;,/])/i);
      for (const id of (_b = (_a = group == null ? void 0 : group[1]) == null ? void 0 : _a.split(/\s*,\s*/)) != null ? _b : []) ids2.add(id);
    }
    if (r.scope) ids2.add(r.scope);
    return [...ids2].map((nodeId, j) => ({ nodeId, label: "Layer " + (j + 1) }));
  }

  // src/shared/draft.ts
  var isObj = (x) => typeof x === "object" && x !== null;
  var versionOf = (x) => isObj(x) && typeof x.v === "number" ? x.v : void 0;
  function isDraftRecord(x) {
    return isObj(x) && x.v === CONTRACT_VERSION && typeof x.sourceNodeId === "string" && (x.createdAt === void 0 || typeof x.createdAt === "string");
  }
  function isRow(x) {
    if (!isObj(x) || !isObj(x.figma) || !isObj(x.code)) return false;
    const f = x.figma;
    const c = x.code;
    const figmaOk = f.kind === "layer" && typeof f.path === "string" || f.kind === "property" && typeof f.name === "string" && (f.values === void 0 || Array.isArray(f.values));
    const codeOk = c.kind === "part" && typeof c.name === "string" || c.kind === "prop" && typeof c.name === "string" || c.kind === "css";
    return figmaOk && codeOk && (x.note === void 0 || typeof x.note === "string");
  }
  var ROW_SOURCES = ["base", "extension", "styling"];
  function parseMapping(raw) {
    const value = parseStored(raw);
    if (!isObj(value) || value.v !== CONTRACT_VERSION || !Array.isArray(value.rows)) return void 0;
    return value.rows.filter(isRow).map((r) => __spreadProps(__spreadValues({}, r), {
      source: ROW_SOURCES.includes(r.source) ? r.source : "base"
    }));
  }
  function describeRow(row) {
    var _a, _b;
    const f = row.figma;
    const figma2 = f.kind === "layer" ? f.path : f.values && f.values.length > 0 ? `${f.name} = ${f.values.join(" / ")}` : f.name;
    const c = row.code;
    const code = c.kind === "part" ? c.name : c.kind === "prop" ? c.on ? `${c.name} on ${c.on}` : c.name : "none \u2014 CSS";
    return { id: row.id, figma: figma2, code, source: row.source, note: (_b = (_a = row.note) == null ? void 0 : _a.trim()) != null ? _b : "" };
  }
  var stamp = (d) => {
    var _a, _b;
    return (_b = (_a = d.updatedAt) != null ? _a : d.createdAt) != null ? _b : "";
  };
  function findBoard(draftNodeId, boardNodeId, candidates) {
    var _a;
    const named = boardNodeId === void 0 ? void 0 : candidates.find((c) => c.nodeId === boardNodeId);
    if (named !== void 0) return { nodeId: named.nodeId, name: named.name };
    let best;
    for (const c of candidates) {
      const value = parseStored(c.board);
      if (!isObj(value) || value.draftNodeId !== draftNodeId) continue;
      if (((_a = versionOf(value)) != null ? _a : 0) > CONTRACT_VERSION) continue;
      const at = typeof value.updatedAt === "string" ? value.updatedAt : "";
      if (best === void 0 || at > best.at) best = { c, at };
    }
    return best === void 0 ? void 0 : { nodeId: best.c.nodeId, name: best.c.name };
  }
  function findDraft(sourceNodeId, candidates, boards = []) {
    var _a, _b;
    let newer;
    let same;
    const matches = [];
    for (const c of candidates) {
      const value = parseStored(c.draft);
      const own = isObj(value) && value.sourceNodeId === "" && c.nodeId === sourceNodeId;
      if (!isObj(value) || value.sourceNodeId !== sourceNodeId && !own) continue;
      if (c.nodeId === sourceNodeId && !own) {
        same != null ? same : same = { kind: "same", nodeId: c.nodeId, name: c.name };
        continue;
      }
      const v = versionOf(value);
      if (v !== void 0 && v > CONTRACT_VERSION) {
        newer != null ? newer : newer = { kind: "newer", nodeId: c.nodeId, name: c.name };
        continue;
      }
      if (isDraftRecord(value)) matches.push({ c, d: value });
    }
    if (matches.length === 0) return (_a = newer != null ? newer : same) != null ? _a : { kind: "none" };
    matches.sort((a, b) => stamp(b.d).localeCompare(stamp(a.d)));
    const [best] = matches;
    if (best === void 0) return { kind: "none" };
    const mappingValue = parseStored(best.c.mapping);
    if (((_b = versionOf(mappingValue)) != null ? _b : 0) > CONTRACT_VERSION) {
      return { kind: "newer", nodeId: best.c.nodeId, name: best.c.name };
    }
    const rows = parseMapping(best.c.mapping);
    return {
      kind: "found",
      nodeId: best.c.nodeId,
      name: best.c.name,
      draft: best.d,
      board: findBoard(best.c.nodeId, typeof best.d.boardNodeId === "string" ? best.d.boardNodeId : void 0, boards),
      rows: rows == null ? void 0 : rows.map(describeRow),
      others: matches.length - 1
    };
  }
  function readBoardRecord(raw) {
    const value = parseStored(raw);
    if (!isObj(value) || value.v !== CONTRACT_VERSION || typeof value.draftNodeId !== "string") return void 0;
    return { draftNodeId: value.draftNodeId, sourceNodeId: typeof value.sourceNodeId === "string" ? value.sourceNodeId : "" };
  }
  function readDraftRecord(raw) {
    const value = parseStored(raw);
    return isDraftRecord(value) ? value : void 0;
  }

  // src/shared/layout.ts
  var MAX_DIFF_LINES = 8;
  var MAX_VARIANT_NAMES = 3;
  var px = (n) => String(Math.round(n * 100) / 100);
  var set = (n) => typeof n === "number" && n > 0;
  function paddingText(n) {
    var _a, _b, _c, _d;
    const t = (_a = n.paddingTop) != null ? _a : 0;
    const r = (_b = n.paddingRight) != null ? _b : 0;
    const b = (_c = n.paddingBottom) != null ? _c : 0;
    const l = (_d = n.paddingLeft) != null ? _d : 0;
    if (t === 0 && r === 0 && b === 0 && l === 0) return "";
    if (t === r && r === b && b === l) return px(t);
    if (t === b && r === l) return `${px(t)} ${px(r)}`;
    return `${px(t)} ${px(r)} ${px(b)} ${px(l)}`;
  }
  function sizing(n, axis) {
    const mode = axis === "width" ? n.layoutSizingHorizontal : n.layoutSizingVertical;
    const size = axis === "width" ? n.width : n.height;
    const min = axis === "width" ? n.minWidth : n.minHeight;
    const max = axis === "width" ? n.maxWidth : n.maxHeight;
    let text = mode === "HUG" ? `hug ${axis}` : mode === "FILL" ? `fill ${axis}` : mode === "FIXED" ? `fixed ${axis}${size === void 0 ? "" : ` ${px(size)}`}` : "";
    if (text === "") return "";
    if (set(min)) text += ` from min ${px(min)}`;
    if (set(max)) text += ` up to max ${px(max)}`;
    return text;
  }
  function alignText(n) {
    const horizontal = n.layoutMode === "HORIZONTAL";
    const out = [];
    const main = n.primaryAxisAlignItems;
    if (main === "SPACE_BETWEEN") out.push("space between");
    else if (main === "CENTER") out.push(horizontal ? "centered horizontally" : "centered vertically");
    else if (main === "MAX") out.push(horizontal ? "pushed to the right" : "pushed to the bottom");
    const cross = n.counterAxisAlignItems;
    if (cross === "CENTER") out.push(horizontal ? "vertically centered" : "horizontally centered");
    else if (cross === "MAX") out.push(horizontal ? "aligned to the bottom" : "aligned to the right");
    else if (cross === "BASELINE") out.push("aligned on the text baseline");
    return out;
  }
  var shown = (n) => n.visible !== false;
  var isAutoLayout = (n) => n.layoutMode === "HORIZONTAL" || n.layoutMode === "VERTICAL";
  var inFlow = (n) => n.layoutPositioning !== "ABSOLUTE";
  function namesList(names) {
    if (names.length <= 1) return names.join("");
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  function frameRule(n, label) {
    var _a;
    const kids = ((_a = n.children) != null ? _a : []).filter(inFlow);
    const horizontal = n.layoutMode === "HORIZONTAL";
    const parts = [horizontal ? "horizontal" : "vertical"];
    for (const s of [sizing(n, "width"), sizing(n, "height")]) if (s !== "") parts.push(s);
    const wraps = n.layoutWrap === "WRAP";
    if (wraps) parts.push(set(n.counterAxisSpacing) ? `wraps, row gap ${px(n.counterAxisSpacing)}` : "wraps");
    else if (horizontal && kids.length > 1) parts.push("no wrap");
    if (n.primaryAxisAlignItems !== "SPACE_BETWEEN" && set(n.itemSpacing) && kids.length > 1) parts.push(`gap ${px(n.itemSpacing)}`);
    const pad = paddingText(n);
    if (pad !== "") parts.push(`padding ${pad}`);
    parts.push(...alignText(n));
    const notable = parts.length > 3 || kids.length > 1 || pad !== "";
    if (!notable) return void 0;
    let tail = "";
    if (horizontal && !wraps && kids.length > 1) {
      const names = kids.filter(shown).map((k) => k.name);
      if (names.length > 1) tail = ` \u2014 ${namesList(names)} stay on one line`;
    }
    return `${label}: ${parts.join(", ")}${tail}${shown(n) ? "" : " (hidden by default)"}`;
  }
  function textRule(n, label) {
    const parts = [];
    const truncates = n.textTruncation === "ENDING";
    const lines = set(n.maxLines) ? n.maxLines : void 0;
    if (n.textAutoResize === "WIDTH_AND_HEIGHT") {
      parts.push("one line, grows in width (no wrap)");
      if (set(n.maxWidth)) parts.push(`up to max ${px(n.maxWidth)}`);
    } else if (n.textAutoResize === "HEIGHT") {
      const w = n.layoutSizingHorizontal === "FILL" ? "at the frame\u2019s width" : sizing(n, "width") !== "" ? `at ${sizing(n, "width")}` : "";
      parts.push(`wraps${w === "" ? "" : ` ${w}`}, height grows`);
    } else {
      parts.push(`fixed box${n.width !== void 0 && n.height !== void 0 ? ` ${px(n.width)}\xD7${px(n.height)}` : ""}`);
    }
    if (truncates) parts.push(lines === void 0 ? "truncates with \u2026" : `truncates with \u2026 after ${lines} line${lines === 1 ? "" : "s"}`);
    else if (n.textAutoResize !== "WIDTH_AND_HEIGHT" && n.layoutSizingHorizontal === "FILL" && n.textAutoResize !== "HEIGHT") parts.push("fill width");
    return `${label}: text, ${parts.join(", ")}${shown(n) ? "" : " (hidden by default)"}`;
  }
  function describeLayout(root) {
    const out = [];
    const walk = (n, path, parentAuto) => {
      var _a;
      const label = path === "" ? "Root" : path;
      if (n.type === "TEXT") {
        if (parentAuto) out.push(textRule(n, label));
        return;
      }
      if (path !== "" && parentAuto && !inFlow(n)) {
        out.push(`${label}: absolute \u2014 outside the auto layout, placed by hand${shown(n) ? "" : " (hidden by default)"}`);
      }
      if (n.type === "INSTANCE" && path !== "") {
        const w = n.layoutSizingHorizontal === "FILL" ? "fill width" : "";
        if (w !== "" && parentAuto && inFlow(n)) out.push(`${label}: instance, ${w}`);
        return;
      }
      const auto = isAutoLayout(n);
      if (auto) {
        const rule = frameRule(n, label);
        if (rule !== void 0) out.push(rule);
      }
      for (const c of (_a = n.children) != null ? _a : []) walk(c, path === "" ? c.name : `${path}/${c.name}`, auto);
    };
    walk(root, "", false);
    return out;
  }
  function layoutRules(source) {
    const variants = source.variants;
    if (variants.length === 0) return [];
    const di = source.defaultIndex >= 0 && source.defaultIndex < variants.length ? source.defaultIndex : 0;
    const def = variants[di];
    if (def === void 0) return [];
    const base = describeLayout(def);
    if (source.shape === "single" || variants.length === 1) return base.map((s) => `- ${s}`);
    const own = new Set(base);
    const extra = /* @__PURE__ */ new Map();
    let differing = 0;
    variants.forEach((v, i) => {
      var _a;
      if (i === di) return;
      const rules = describeLayout(v);
      const fresh = rules.filter((r) => !own.has(r));
      const missing = base.some((r) => !rules.includes(r));
      if (fresh.length > 0 || missing) differing += 1;
      for (const r of fresh) extra.set(r, [...(_a = extra.get(r)) != null ? _a : [], v.name]);
    });
    const head = differing === 0 ? `Default variant "${def.name}" (all ${variants.length} variants lay out the same):` : `Default variant "${def.name}" (${differing} of ${variants.length - 1} other variants differ \u2014 below):`;
    const out = [head, ...base.map((s) => `- ${s}`)];
    if (base.length === 0) out.push("- (no auto layout)");
    const diffs = [...extra.entries()];
    for (const [rule, names] of diffs.slice(0, MAX_DIFF_LINES)) {
      const shownNames = names.slice(0, MAX_VARIANT_NAMES).map((n) => `"${n}"`).join(", ");
      const more = names.length > MAX_VARIANT_NAMES ? ` +${names.length - MAX_VARIANT_NAMES} more` : "";
      out.push(`- Only in ${shownNames}${more}: ${rule}`);
    }
    if (diffs.length > MAX_DIFF_LINES) out.push(`- \u2026and ${diffs.length - MAX_DIFF_LINES} more differences \u2014 read the variants in Figma.`);
    return base.length === 0 && diffs.length === 0 ? [] : out;
  }

  // src/code.ts
  figma.showUI(__html__, { themeColors: true, width: 340, height: 560 });
  var post = (msg) => figma.ui.postMessage(msg);
  function readProfile() {
    const value = parseStored(figma.root.getSharedPluginData(NAMESPACE, Keys.profile));
    return isProjectProfile(value) ? value : void 0;
  }
  async function owningComponent(node2) {
    var _a, _b, _c;
    if (node2.type === "COMPONENT_SET") return node2;
    if (node2.type === "COMPONENT") {
      return ((_a = node2.parent) == null ? void 0 : _a.type) === "COMPONENT_SET" ? node2.parent : node2;
    }
    if (node2.type === "INSTANCE") {
      const main = await node2.getMainComponentAsync();
      if (main === null) return void 0;
      return ((_b = main.parent) == null ? void 0 : _b.type) === "COMPONENT_SET" ? main.parent : main;
    }
    let parent = node2.parent;
    while (parent !== null && parent.type !== "PAGE" && parent.type !== "DOCUMENT") {
      if (parent.type === "COMPONENT_SET") return parent;
      if (parent.type === "COMPONENT") {
        return ((_c = parent.parent) == null ? void 0 : _c.type) === "COMPONENT_SET" ? parent.parent : parent;
      }
      parent = parent.parent;
    }
    return void 0;
  }
  function passportInfo(n) {
    var _a;
    const raw = n.getSharedPluginData(NAMESPACE, Keys.passport);
    const passport = readPassport(raw);
    const file = fileInfo().fileKey;
    if (raw && (!passport || passport.inspection.nodeId !== n.id || passport.inspection.fileKey !== file)) {
      return {
        passportError: "Passport belongs to another component or is invalid. Check the file link and stored data."
      };
    }
    const incoming = n.getSharedPluginData(NAMESPACE, Keys.inspection);
    const i = parseStored(incoming);
    if (incoming && (!validInspection(i) || i.fileKey !== file || i.nodeId !== n.id || i.basedOn !== ((_a = passport == null ? void 0 : passport.revision) != null ? _a : "") || !passport && i.mode !== "audit")) {
      return { passport, invalidInspection: true, passportError: "Invalid or stale agent result. Request a fresh audit." };
    }
    return { passport, pendingAt: i == null ? void 0 : i.at };
  }
  async function savePassport(msg) {
    var _a;
    const n = await figma.getNodeByIdAsync(msg.nodeId);
    if (!n || n.type !== "COMPONENT" && n.type !== "COMPONENT_SET" || n.remote || lastSelection.kind !== "component" || lastSelection.nodeId !== n.id)
      throw Error("Select the original local component.");
    const info = passportInfo(n);
    const { passport, pendingAt, passportError, invalidInspection } = info;
    const replacingInvalid = invalidInspection && msg.pasted !== void 0;
    if (passportError && !replacingInvalid || ((_a = passport == null ? void 0 : passport.revision) != null ? _a : "") !== msg.revision || pendingAt !== msg.importAt)
      throw Error(passportError || "Results changed. Refresh before saving.");
    persistPassport(n, info, msg.decisions, msg.pasted);
  }
  function persistPassport(n, info, decisions, pasted) {
    var _a, _b;
    const { passport, pendingAt, invalidInspection } = info;
    const replacingInvalid = invalidInspection && pasted !== void 0;
    const revision = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    if (pendingAt && pasted !== void 0) throw Error("A result is already waiting. Refresh first.");
    const incoming = pasted !== void 0 ? pastedInspection(pasted, (_a = fileInfo().fileKey) != null ? _a : "", n.id, (_b = passport == null ? void 0 : passport.revision) != null ? _b : "") : pendingAt ? parseStored(n.getSharedPluginData(NAMESPACE, Keys.inspection)) : void 0;
    const next = incoming ? mergeInspection(passport, incoming, revision) : review(passport, decisions, revision);
    const data = JSON.stringify(next);
    if (!fitsEntry(Keys.passport, data)) throw Error("Passport exceeds 100 kB. Ask for a more compact inspection.");
    n.setSharedPluginData(NAMESPACE, Keys.passport, data);
    if (n.getSharedPluginData(NAMESPACE, Keys.passport) !== data) throw Error("Could not confirm the saved passport.");
    if (pendingAt || replacingInvalid) n.setSharedPluginData(NAMESPACE, Keys.inspection, "");
  }
  var editing = /* @__PURE__ */ new Set();
  function importPending(n) {
    const info = passportInfo(n);
    if (!info.pendingAt || n.remote || editing.has(n.id)) return info;
    try {
      persistPassport(n, info, []);
      return __spreadProps(__spreadValues({}, passportInfo(n)), { imported: true });
    } catch (err) {
      return __spreadProps(__spreadValues({}, info), { passportError: String(err) });
    }
  }
  var publishSeq = 0;
  async function saveRun(run) {
    var _a, _b, _c, _d;
    const ticket = ++publishSeq;
    const seq = selectionSeq;
    const n = await figma.getNodeByIdAsync(run.nodeId).catch(() => null);
    if (ticket !== publishSeq) return;
    const sel = lastSelection;
    const stale = () => post({ type: "run-result", id: run.id, error: "Selection or results changed. Refresh and copy again." });
    if (seq !== selectionSeq || !n || run.fileKey !== fileInfo().fileKey || run.v !== 1 || !run.prompt.startsWith("[ds-loop v1 \xB7 " + run.kind + "]\n")) return stale();
    if (n.type === "COMPONENT" || n.type === "COMPONENT_SET") {
      if (n.remote || sel.kind !== "component" || (run.kind === "code" ? (_b = (_a = sel.draftOf) == null ? void 0 : _a.nodeId) != null ? _b : sel.nodeId : sel.nodeId) !== n.id) return stale();
      const info = passportInfo(n);
      if (((_d = (_c = info.passport) == null ? void 0 : _c.revision) != null ? _d : "") !== run.revision || info.pendingAt || info.passportError && !(info.invalidInspection && run.kind === "audit")) return stale();
    } else if (run.kind !== "plan" || run.revision !== "" || !(n.id === figma.currentPage.id || sel.kind === "place" && n.id === sel.nodeId)) return stale();
    const previous = parseStored(n.getSharedPluginData(NAMESPACE, Keys.run));
    if ((previous == null ? void 0 : previous.v) && previous.v > 1) {
      post({ type: "run-result", id: run.id, error: "Update DS Loop to use this newer request." });
      return;
    }
    const data = JSON.stringify(run);
    try {
      if (!fitsEntry(Keys.run, data)) throw Error("Request exceeds 100 kB.");
      n.setSharedPluginData(NAMESPACE, Keys.run, data);
      if (n.getSharedPluginData(NAMESPACE, Keys.run) !== data) throw Error("Could not confirm the request.");
      post({ type: "run-result", id: run.id });
    } catch (err) {
      post({ type: "run-result", id: run.id, fallback: true, error: String(err) });
    }
  }
  var evidence;
  var navigating = false;
  async function describeSelection(seq) {
    var _a, _b, _c, _d;
    const selected = figma.currentPage.selection;
    if (evidence && (selected.length !== 1 || ((_a = selected[0]) == null ? void 0 : _a.id) !== evidence.nodeId || evidence.anchor.removed)) evidence = void 0;
    const selection = evidence ? [evidence.anchor] : selected;
    const page = { id: figma.currentPage.id, name: figma.currentPage.name };
    if (selection.length === 0) return { kind: "none", page };
    const [first] = selection;
    if (selection.length === 1 && first !== void 0 && await owningComponent(first) === void 0) {
      if (first.type === "SECTION" || first.type === "FRAME" && first.children.length === 0) {
        if (readBoardRecord(first.getSharedPluginData(NAMESPACE, Keys.board)) === void 0) {
          return { kind: "place", nodeId: first.id, name: first.name, nodeType: first.type, page };
        }
      }
    }
    if (selection.length === 1 && selection[0] !== void 0) {
      const board = await boardAround(selection[0]);
      if (board !== void 0) return board;
    }
    const owners = /* @__PURE__ */ new Map();
    for (const node2 of selection) {
      const owner = await owningComponent(node2);
      if (owner !== void 0) owners.set(owner.id, owner);
    }
    const [only] = owners.values();
    if (owners.size !== 1 || only === void 0) {
      return { kind: "not-component", count: selection.length, page };
    }
    const legacy = parseStored(only.getSharedPluginData(NAMESPACE, Keys.states));
    const stored = parseStored(only.getSharedPluginData(NAMESPACE, Keys.type));
    const request = readRequestRecord(parseStored(only.getSharedPluginData(NAMESPACE, Keys.request)));
    const draft = readDraftRecord(only.getSharedPluginData(NAMESPACE, Keys.draft));
    const draftSource = draft && draft.sourceNodeId !== "" && draft.sourceNodeId !== only.id ? draft : void 0;
    const sourceNode = draftSource ? await figma.getNodeByIdAsync(draftSource.sourceNodeId) : null;
    const sourceInfo = sourceNode && (sourceNode.type === "COMPONENT" || sourceNode.type === "COMPONENT_SET") ? passportInfo(sourceNode) : void 0;
    const sourceRequest = sourceNode ? readRequestRecord(parseStored(sourceNode.getSharedPluginData(NAMESPACE, Keys.request))) : void 0;
    return __spreadProps(__spreadValues({
      kind: "component",
      nodeId: only.id
    }, seq === selectionSeq ? importPending(only) : passportInfo(only)), {
      remote: !!only.remote,
      legacyStates: validStates(legacy) ? legacy : void 0,
      name: only.name,
      evidenceNode: evidence == null ? void 0 : evidence.nodeId,
      pageName: (_b = evidence == null ? void 0 : evidence.page.name) != null ? _b : figma.currentPage.name,
      pageId: (_c = evidence == null ? void 0 : evidence.page.id) != null ? _c : figma.currentPage.id,
      shape: only.type === "COMPONENT_SET" ? "set" : "single",
      variantCount: only.type === "COMPONENT_SET" ? only.children.length : 1,
      properties: propertiesOf(only),
      stored: isComponentTypeRecord(stored) ? stored : void 0,
      request,
      // A component built new from the base (sourceNodeId "") is the designer's own from now on.
      // A v2 record on the component itself (sourceNodeId = its own id) is not a v2: findDraft reports "same".
      draftOf: draftSource ? {
        revision: (_d = sourceInfo == null ? void 0 : sourceInfo.passport) == null ? void 0 : _d.revision,
        product: auditedProduct(sourceInfo == null ? void 0 : sourceInfo.passport),
        unavailable: !sourceInfo || !!sourceInfo.passportError || !!sourceInfo.pendingAt,
        nodeId: draftSource.sourceNodeId,
        name: draftSource.sourceName || "the component",
        request: sourceRequest
      } : void 0
    });
  }
  async function boardAround(node2) {
    var _a;
    let n = node2;
    while (n !== null && n.type !== "PAGE" && n.type !== "DOCUMENT") {
      const board = readBoardRecord(n.getSharedPluginData(NAMESPACE, Keys.board));
      if (board !== void 0) {
        const v2 = await figma.getNodeByIdAsync(board.draftNodeId);
        const draft = readDraftRecord((_a = v2 == null ? void 0 : v2.getSharedPluginData(NAMESPACE, Keys.draft)) != null ? _a : "");
        const sourceNodeId = board.sourceNodeId || (draft == null ? void 0 : draft.sourceNodeId) || "";
        const source = sourceNodeId === "" ? null : await figma.getNodeByIdAsync(sourceNodeId);
        const sourceName = (draft == null ? void 0 : draft.sourceName) || (source == null ? void 0 : source.name) || (v2 == null ? void 0 : v2.name) || "the component";
        return { kind: "board", nodeId: n.id, name: n.name, sourceNodeId: sourceNodeId || (draft ? board.draftNodeId : ""), sourceName };
      }
      n = n.parent;
    }
    return void 0;
  }
  var PROPERTY_KINDS = {
    VARIANT: "variant",
    TEXT: "text",
    BOOLEAN: "boolean",
    INSTANCE_SWAP: "instance"
  };
  function propertiesOf(node2) {
    let defs;
    try {
      defs = node2.componentPropertyDefinitions;
    } catch (e) {
      return [];
    }
    return Object.entries(defs).filter(([, d]) => d.type in PROPERTY_KINDS).map(([key, d]) => {
      var _a;
      return {
        name: key.replace(/#[^#]*$/, ""),
        kind: PROPERTY_KINDS[d.type],
        values: d.type === "VARIANT" ? [...(_a = d.variantOptions) != null ? _a : []] : []
      };
    });
  }
  function draftCandidates() {
    return figma.currentPage.findAllWithCriteria({ sharedPluginData: { namespace: NAMESPACE, keys: [Keys.draft] } }).map((n) => ({
      nodeId: n.id,
      name: n.name,
      draft: n.getSharedPluginData(NAMESPACE, Keys.draft),
      mapping: n.getSharedPluginData(NAMESPACE, Keys.mapping)
    }));
  }
  async function boardCandidates(drafts) {
    var _a;
    const out = /* @__PURE__ */ new Map();
    for (const n of figma.currentPage.findAllWithCriteria({ sharedPluginData: { namespace: NAMESPACE, keys: [Keys.board] } })) {
      out.set(n.id, { nodeId: n.id, name: n.name, board: n.getSharedPluginData(NAMESPACE, Keys.board) });
    }
    for (const d of drafts) {
      const id = (_a = readDraftRecord(d.draft)) == null ? void 0 : _a.boardNodeId;
      if (typeof id !== "string" || out.has(id)) continue;
      const node2 = await figma.getNodeByIdAsync(id);
      if (node2 !== null && node2.type !== "PAGE" && node2.type !== "DOCUMENT") {
        out.set(id, { nodeId: id, name: node2.name, board: node2.getSharedPluginData(NAMESPACE, Keys.board) });
      }
    }
    return [...out.values()];
  }
  async function sendDraft(selection) {
    var _a, _b, _c;
    const sourceNodeId = selection.kind === "component" ? (_b = (_a = selection.draftOf) == null ? void 0 : _a.nodeId) != null ? _b : selection.nodeId : selection.kind === "board" ? selection.sourceNodeId : "";
    if (sourceNodeId === "") return;
    const drafts = draftCandidates();
    const lookup = findDraft(sourceNodeId, drafts, await boardCandidates(drafts));
    const layout = lookup.kind === "found" ? await layoutOf(lookup.nodeId) : [];
    const v2Summary = lookup.kind === "found" ? await summaryOf(lookup.nodeId) : void 0;
    const legacy = lookup.kind === "found" ? await figma.getNodeByIdAsync(lookup.nodeId) : void 0;
    const states = parseStored((_c = legacy == null ? void 0 : legacy.getSharedPluginData(NAMESPACE, Keys.states)) != null ? _c : "");
    if (selection !== lastSelection) return;
    post({
      type: "draft",
      sourceNodeId,
      lookup,
      layout,
      v2Summary,
      legacyStates: validStates(states) ? states : void 0
    });
  }
  async function summaryOf(v2NodeId) {
    const v2 = await figma.getNodeByIdAsync(v2NodeId);
    if (v2 === null || v2.type !== "COMPONENT_SET" && v2.type !== "COMPONENT") return void 0;
    return {
      shape: v2.type === "COMPONENT_SET" ? "set" : "single",
      variantCount: v2.type === "COMPONENT_SET" ? v2.children.length : 1,
      properties: propertiesOf(v2)
    };
  }
  var LAYOUT_FIELDS = [
    "width",
    "height",
    "layoutMode",
    "layoutWrap",
    "layoutSizingHorizontal",
    "layoutSizingVertical",
    "layoutPositioning",
    "itemSpacing",
    "counterAxisSpacing",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "primaryAxisAlignItems",
    "counterAxisAlignItems",
    "minWidth",
    "maxWidth",
    "minHeight",
    "maxHeight",
    "textAutoResize",
    "textTruncation",
    "maxLines"
  ];
  function snapshot(node2, depth = 0) {
    const out = { type: node2.type, name: node2.name, visible: node2.visible };
    const src = node2;
    for (const f of LAYOUT_FIELDS) {
      try {
        const v = src[f];
        if (typeof v === "string" || typeof v === "number" || v === null) out[f] = v;
      } catch (e) {
      }
    }
    if ("children" in node2 && node2.type !== "INSTANCE" && depth < 12) {
      out.children = node2.children.map((c) => snapshot(c, depth + 1));
    }
    return out;
  }
  async function layoutOf(v2NodeId) {
    const v2 = await figma.getNodeByIdAsync(v2NodeId);
    if (v2 === null) return [];
    try {
      if (v2.type === "COMPONENT_SET") {
        const variants = v2.children.filter((c) => c.type === "COMPONENT");
        let def;
        try {
          def = v2.defaultVariant;
        } catch (e) {
          def = void 0;
        }
        const defaultIndex = Math.max(0, variants.findIndex((v) => v.id === (def == null ? void 0 : def.id)));
        return layoutRules({ shape: "set", variants: variants.map((v) => snapshot(v)), defaultIndex });
      }
      if (v2.type === "COMPONENT" || v2.type === "FRAME") {
        return layoutRules({ shape: "single", variants: [snapshot(v2)], defaultIndex: 0 });
      }
    } catch (e) {
      return [];
    }
    return [];
  }
  var picking;
  function sendPicked() {
    const nodes = figma.currentPage.selection.filter((n) => n.id !== picking).map((n) => ({ nodeId: n.id, name: n.name, nodeType: n.type }));
    post({ type: "pick-selection", nodes });
  }
  var FILE_KEY = "fileKey";
  function fileInfo() {
    if (typeof figma.fileKey === "string" && figma.fileKey !== "") return { fileKey: figma.fileKey, how: "api" };
    const pasted = figma.root.getPluginData(FILE_KEY);
    return pasted ? { fileKey: pasted, how: "pasted" } : { fileKey: void 0, how: "missing" };
  }
  var selectionSeq = 0;
  var lastSelection = { kind: "none" };
  async function sendSelection() {
    if (navigating) return;
    if (picking !== void 0) {
      sendPicked();
      return;
    }
    const seq = ++selectionSeq;
    const selection = await describeSelection(seq);
    if (seq !== selectionSeq) return;
    lastSelection = selection;
    sendProfileIfChanged();
    post({ type: "selection", selection });
    await sendDraft(selection);
  }
  var sentProfile = "";
  function sendProfileIfChanged() {
    const raw = figma.root.getSharedPluginData(NAMESPACE, Keys.profile);
    if (raw === sentProfile) return;
    sentProfile = raw;
    post({ type: "profile", profile: readProfile() });
  }
  figma.on("selectionchange", () => void sendSelection());
  var resultKeys = /* @__PURE__ */ new Set([Keys.inspection, Keys.run, Keys.passport, Keys.draft, Keys.board]);
  var draftTimer;
  function onNodeChange(changes) {
    var _a;
    const sel = lastSelection;
    if (!changes.length || sel.kind !== "component" && sel.kind !== "board") return;
    const watched = new Set(figma.currentPage.selection.map((n) => n.id));
    watched.add(sel.nodeId);
    const anchor = sel.kind === "board" ? sel.sourceNodeId : (_a = sel.draftOf) == null ? void 0 : _a.nodeId;
    if (anchor) watched.add(anchor);
    const refresh = changes.some((change) => {
      if (watched.has(change.id)) return true;
      if (change.type === "DELETE" || change.node.removed || change.type === "PROPERTY_CHANGE" && !change.properties.includes("pluginData")) return false;
      return change.node.getSharedPluginDataKeys(NAMESPACE).some((key) => resultKeys.has(key));
    });
    if (draftTimer !== void 0) clearTimeout(draftTimer);
    if (refresh) {
      draftTimer = void 0;
      void sendSelection();
      return;
    }
    draftTimer = setTimeout(() => {
      draftTimer = void 0;
      if (lastSelection === sel && !picking && !navigating) void sendDraft(sel);
    }, 700);
  }
  var watchedPage = figma.currentPage;
  var pageChanges = (event) => onNodeChange(event.nodeChanges);
  watchedPage.on("nodechange", pageChanges);
  figma.on("currentpagechange", () => {
    if (watchedPage) {
      watchedPage.off("nodechange", pageChanges);
      watchedPage = figma.currentPage;
      watchedPage.on("nodechange", pageChanges);
    }
    void sendSelection();
  });
  void figma.loadAllPagesAsync().then(() => {
    figma.on("documentchange", (event) => {
      onNodeChange(event.documentChanges.filter((c) => c.type === "CREATE" || c.type === "DELETE" || c.type === "PROPERTY_CHANGE"));
    });
    watchedPage == null ? void 0 : watchedPage.off("nodechange", pageChanges);
    watchedPage = void 0;
  }).catch(() => {
  });
  async function showNode(node2) {
    let page = node2.parent;
    while (page !== null && page.type !== "PAGE") page = page.parent;
    if (page !== null && page.type === "PAGE" && page.id !== figma.currentPage.id) {
      await figma.setCurrentPageAsync(page);
    }
    figma.currentPage.selection = [node2];
    figma.viewport.scrollAndZoomIntoView([node2]);
  }
  var comparisonSeq = 0;
  figma.ui.onmessage = async (msg) => {
    var _a, _b, _c, _d, _e, _f, _g;
    switch (msg.type) {
      case "protect-review":
        if (msg.dirty) editing.add(msg.nodeId);
        else editing.delete(msg.nodeId);
        return;
      case "save-run":
        await saveRun(msg.run);
        return;
      case "save-passport": {
        try {
          await savePassport(msg);
          await sendSelection();
          post({ type: "passport-result", nodeId: msg.nodeId });
        } catch (err) {
          post({ type: "passport-result", nodeId: msg.nodeId, error: String(err) });
        }
        return;
      }
      case "ready": {
        let seq = ++selectionSeq;
        let selection = await describeSelection(seq);
        while (seq !== selectionSeq) {
          seq = selectionSeq;
          selection = await describeSelection(seq);
        }
        lastSelection = selection;
        sentProfile = figma.root.getSharedPluginData(NAMESPACE, Keys.profile);
        post({ type: "init", profile: readProfile(), selection, fileName: figma.root.name, file: fileInfo() });
        await sendDraft(selection);
        return;
      }
      case "pick-start":
        picking = msg.subjectNodeId;
        sendPicked();
        return;
      case "pick-end": {
        picking = void 0;
        const node2 = await figma.getNodeByIdAsync(msg.subjectNodeId);
        if (node2 !== null && (node2.type === "COMPONENT_SET" || node2.type === "COMPONENT")) {
          await showNode(node2);
        }
        await sendSelection();
        return;
      }
      case "save-request": {
        const node2 = await figma.getNodeByIdAsync(msg.nodeId);
        if (node2 !== null && (node2.type === "COMPONENT_SET" || node2.type === "COMPONENT")) {
          try {
            node2.setSharedPluginData(NAMESPACE, Keys.request, JSON.stringify(msg.record));
          } catch (e) {
            figma.notify("Could not save the brief in Figma.", { error: true });
          }
        }
        return;
      }
      case "compare": {
        const seq = ++comparisonSeq;
        const sel = lastSelection;
        if (sel.kind !== "component" || ((_b = (_a = sel.draftOf) == null ? void 0 : _a.nodeId) != null ? _b : sel.nodeId) !== msg.source) return;
        const [a, b] = await Promise.all([figma.getNodeByIdAsync(msg.source), figma.getNodeByIdAsync(msg.draft)]);
        const component = (n) => (n == null ? void 0 : n.type) === "COMPONENT_SET" || (n == null ? void 0 : n.type) === "COMPONENT";
        if (!component(a) || !component(b) || a === b || ((_c = readDraftRecord(b.getSharedPluginData(NAMESPACE, Keys.draft))) == null ? void 0 : _c.sourceNodeId) !== a.id) {
          figma.notify("Select the original again to refresh the comparison.");
          return;
        }
        const variants = (node2) => new Map(node2.type === "COMPONENT_SET" ? node2.children.filter((n) => n.type === "COMPONENT").map((n) => [n.name, n]) : [["Single component", node2]]);
        const left = variants(a), right = variants(b);
        const names = [.../* @__PURE__ */ new Set([...left.keys(), ...right.keys()])];
        const index = names[msg.index] === void 0 ? 0 : msg.index;
        const name = (_d = names[index]) != null ? _d : "";
        const preview = async (node2) => {
          if (!node2) return;
          const info = { id: node2.id, size: Math.round(node2.width) + " \xD7 " + Math.round(node2.height) };
          try {
            const scale = Math.min(2, 640 / Math.max(node2.width, node2.height, 1));
            const bytes = await node2.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
            return __spreadProps(__spreadValues({}, info), { png: figma.base64Encode(bytes) });
          } catch (e) {
            return info;
          }
        };
        const [before, after] = await Promise.all([preview(left.get(name)), preview(right.get(name))]);
        if (seq !== comparisonSeq) return;
        post({ type: "comparison", source: a.id, draft: b.id, names, index, before, after });
        return;
      }
      case "refresh":
        await sendSelection();
        return;
      case "focus-evidence": {
        if (navigating || lastSelection.kind !== "component" || lastSelection.nodeId !== msg.anchor) return;
        const source = lastSelection;
        const row = (_e = source.passport) == null ? void 0 : _e.inspection.rows.find((r) => r.id === msg.finding);
        if (!row || !evidenceLayers(row).some((l) => l.nodeId === msg.nodeId && (!l.fileKey || l.fileKey === fileInfo().fileKey))) return;
        const anchor = await figma.getNodeByIdAsync(msg.anchor);
        const target = await figma.getNodeByIdAsync(msg.nodeId);
        if (!anchor || anchor.type !== "COMPONENT_SET" && anchor.type !== "COMPONENT" || !target || target.type === "DOCUMENT" || target.type === "PAGE" || "remote" in target && target.remote) {
          figma.notify("Layer unavailable. Run the audit again to update this link.");
          return;
        }
        if (!row.layers && msg.nodeId !== row.scope) {
          let parent = target;
          const targets = source.passport.inspection.targets.map((t) => t.nodeId);
          while (parent && !targets.includes(parent.id)) parent = parent.parent;
          if (!parent) {
            figma.notify("Could not verify this layer. Run the audit again.");
            return;
          }
        }
        navigating = true;
        selectionSeq++;
        try {
          evidence = { anchor, nodeId: target.id, page: { id: (_f = source.pageId) != null ? _f : figma.currentPage.id, name: source.pageName } };
          await showNode(target);
          if (((_g = figma.currentPage.selection[0]) == null ? void 0 : _g.id) !== target.id) throw Error();
        } catch (e) {
          evidence = void 0;
          figma.notify("Figma could not select this layer.");
        } finally {
          navigating = false;
          await sendSelection();
        }
        return;
      }
      case "show-node": {
        evidence = void 0;
        const node2 = await figma.getNodeByIdAsync(msg.nodeId);
        if (node2 === null || node2.type === "PAGE" || node2.type === "DOCUMENT") {
          figma.notify("That layer is gone \u2014 it may have been deleted.");
          return;
        }
        await showNode(node2);
        return;
      }
      case "save-file-key":
        figma.root.setPluginData(FILE_KEY, msg.fileKey);
        post({ type: "file", file: fileInfo() });
        return;
      case "save-profile": {
        const sent = JSON.stringify(msg.profile);
        try {
          figma.root.setSharedPluginData(NAMESPACE, Keys.profile, sent);
        } catch (e) {
          post({ type: "profile-error", message: `Couldn\u2019t save: ${e instanceof Error ? e.message : String(e)}` });
          return;
        }
        const stored = readProfile();
        if (stored === void 0 || figma.root.getSharedPluginData(NAMESPACE, Keys.profile) !== sent) {
          post({ type: "profile-error", message: "Saved, but reading it back gave something else. Try Save again." });
          return;
        }
        sentProfile = sent;
        post({ type: "profile-saved", profile: stored });
        return;
      }
      case "save-integrations": {
        const current = readProfile();
        if (current === void 0) return;
        const sent = JSON.stringify(withMarks(current, msg.integrations));
        try {
          figma.root.setSharedPluginData(NAMESPACE, Keys.profile, sent);
        } catch (e) {
          figma.notify(`Couldn\u2019t save: ${e instanceof Error ? e.message : String(e)}`, { error: true });
        }
        sentProfile = figma.root.getSharedPluginData(NAMESPACE, Keys.profile);
        post({ type: "profile", profile: readProfile() });
        return;
      }
      case "save-type": {
        const node2 = await figma.getNodeByIdAsync(msg.nodeId);
        if (node2 !== null && (node2.type === "COMPONENT_SET" || node2.type === "COMPONENT")) {
          node2.setSharedPluginData(NAMESPACE, Keys.type, JSON.stringify(msg.record));
        }
        await sendSelection();
        return;
      }
      case "notify":
        figma.notify(msg.message);
        return;
      case "cache-get": {
        let value;
        try {
          value = await figma.clientStorage.getAsync(msg.key);
        } catch (e) {
          value = void 0;
        }
        post({ type: "cache-value", id: msg.id, value });
        return;
      }
      case "cache-set":
        await figma.clientStorage.setAsync(msg.key, msg.value).catch(() => void 0);
        return;
    }
  };
})();
