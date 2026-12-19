// Trusted local source for use_figma. Only the pasted line supplies the locator.
async function readRun(line) {
  const match = /^\[ds-loop v1 · run ((audit|sync|verify|plan|code)-[a-zA-Z0-9-]+)\] https:\/\/www\.figma\.com\/design\/([a-zA-Z0-9]+)\?node-id=(\d+-\d+)$/.exec(line.trim());
  const stale = () => { throw Error('Copy a fresh prompt from DS Loop.'); };
  if (!match) stale();
  const [, id, kind, fileKey, linkId] = match;
  const nodeId = linkId.replace('-', ':');
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node || node.id !== nodeId || node.remote || (figma.fileKey && figma.fileKey !== fileKey)) stale();
  const component = node.type === 'COMPONENT' || node.type === 'COMPONENT_SET';
  if (!component && !(kind === 'plan' && ['PAGE', 'SECTION', 'FRAME'].includes(node.type))) stale();
  const raw = node.getSharedPluginData('ds_loop', 'passport');
  const passport = raw ? JSON.parse(raw) : undefined;
  if (raw && (!component || !passport || passport.v !== 1 || typeof passport.revision !== 'string' ||
      !passport.revision || !passport.inspection || passport.inspection.nodeId !== nodeId ||
      passport.inspection.fileKey !== fileKey)) stale();
  const run = JSON.parse(node.getSharedPluginData('ds_loop', 'run') || 'null');
  if (!run || run.v !== 1 || run.id !== id || run.kind !== kind || run.fileKey !== fileKey ||
      run.nodeId !== nodeId || run.revision !== (passport ? passport.revision : '') ||
      typeof run.prompt !== 'string' || !run.prompt.startsWith('[ds-loop v1 · ' + kind + ']\n')) stale();
  const lines = run.prompt.split('\n');
  const url = 'https://www.figma.com/design/' + fileKey;
  if (kind === 'plan' || kind === 'code') {
    const source = lines.find(l => l.startsWith("The designer's component: "));
    if (lines.find(l => l.startsWith('File: ')) !== 'File: ' + url ||
        lines.find(l => l.startsWith('  Link: ')) !== '  Link: ' + url + '?node-id=' + linkId ||
        !source || source.startsWith("The designer's component: none —") === component) stale();
  } else if ((!passport && kind !== 'audit') ||
      lines.find(l => l.startsWith('Anchor ')) !== 'Anchor ' + url + '/?node-id=' + linkId ||
      lines.find(l => l.startsWith('Expected revision ')) !== 'Expected revision ' + JSON.stringify(run.revision)) stale();
  return run;
}
