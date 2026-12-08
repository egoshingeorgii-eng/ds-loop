# Token usage per turn of recent Claude Code transcripts.
# Run from ~/.claude/projects/<your-project>/ :
#   python3 ~/Documents/GitHub/ds-loop/tools/usage.py            # last 6 h, per turn
#   python3 ~/Documents/GitHub/ds-loop/tools/usage.py 3f89ccd6   # one session (id prefix),
#                                                                           # per turn + per tool
# Subagent transcripts (e.g. the helpers install) live in <session-id>/subagents/*.jsonl and are
# counted with the session when a prefix is given.
import json, sys, os, glob, time

def turns_of(paths):
    turns = []; cur = None; tools = {}; ids = {}; seen = set()
    for f in paths:
        for line in open(f):
            try: e = json.loads(line)
            except Exception: continue
            m = e.get('message', {}) or {}
            if e.get('type') == 'user':
                c = m.get('content')
                txt = c if isinstance(c, str) else ''.join(x.get('text', '') for x in c if isinstance(x, dict) and x.get('type') == 'text') if isinstance(c, list) else ''
                if txt and not txt.startswith('<') and '/subagents/' not in f:
                    cur = {'q': txt[:70].replace('\n', ' '), 'cr': 0, 'cw': 0, 'out': 0, 'n': 0}; turns.append(cur)
                if isinstance(c, list):
                    for x in c:
                        if isinstance(x, dict) and x.get('type') == 'tool_result':
                            n = ids.get(x.get('tool_use_id'), '?')
                            tools.setdefault(n, [0, 0, 0])[2] += len(json.dumps(x.get('content')))
            if e.get('type') == 'assistant':
                for x in m.get('content', []) or []:
                    if isinstance(x, dict) and x.get('type') == 'tool_use':
                        n = x['name'].split('__')[-1]; ids[x['id']] = n
                        t = tools.setdefault(n, [0, 0, 0]); t[0] += 1; t[1] += len(json.dumps(x['input']))
                # One API request is written as several lines (one per content block), all with
                # the same message.id and the same usage: count each request once.
                mid = m.get('id')
                if mid in seen: continue
                if mid: seen.add(mid)
                u = m.get('usage', {}) or {}
                if cur is None:  # first prompt wrapped in a <system-reminder> etc.
                    cur = {'q': '(first turn)', 'cr': 0, 'cw': 0, 'out': 0, 'n': 0}; turns.append(cur)
                tgt = cur
                tgt['cr'] += u.get('cache_read_input_tokens', 0); tgt['cw'] += u.get('cache_creation_input_tokens', 0)
                tgt['out'] += u.get('output_tokens', 0); tgt['n'] += 1
    return turns, tools

def show(turns):
    for t in turns:
        if t['n']: print(f"  {t['n']:4} calls  cacheRead {t['cr']/1e6:6.2f}M  cacheWrite {t['cw']/1e3:6.0f}k  out {t['out']/1e3:5.0f}k  | {t['q']}")

if len(sys.argv) > 1:
    main = [f for f in glob.glob(sys.argv[1] + '*.jsonl')]
    if not main: sys.exit('no transcript ' + sys.argv[1])
    subs = glob.glob(main[0][:-6] + '/subagents/*.jsonl')
    turns, tools = turns_of(main + subs)
    print('==', os.path.basename(main[0])[:8], f"(+{len(subs)} subagent transcripts)" if subs else '')
    show(turns)
    print('  tools (calls, input chars, result chars):')
    for k, v in sorted(tools.items(), key=lambda x: -x[1][1] - x[1][2])[:12]:
        print(f"    {k:22} {v[0]:3}  in {v[1]/1000:6.1f}k  out {v[2]/1000:6.1f}k")
else:
    for f in sorted(glob.glob('*.jsonl'), key=os.path.getmtime)[-25:]:
        if os.path.getmtime(f) < time.time() - 6 * 3600: continue
        turns, _ = turns_of([f])
        if not turns: continue
        print('==', f[:8], time.strftime('%H:%M', time.localtime(os.path.getmtime(f))))
        show(turns)
