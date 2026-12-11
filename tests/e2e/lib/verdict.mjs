// How a run and a scenario are judged. Pure, so `node --test` covers it without the API.

// A shell command as simple commands and their words: quotes respected, split on ; & | ( )
// newlines and $( ), redirections and leading `VAR=…` dropped, `$VAR` filled from
// assignments made earlier in the same command. Enough for the commands an agent writes.
export function simpleCommands(cmd) {
  const out = []; const vars = {}
  let words = [], w = null, q = null
  const endWord = () => { if (w !== null) { words.push(w); w = null } }
  const endCmd = () => {
    endWord()
    const clean = []
    for (let i = 0; i < words.length; i++) {
      if (/^\d*(>>?|<)&?\d*$/.test(words[i])) { i++; continue }
      if (/^\d*(>>?|<)/.test(words[i])) continue
      clean.push(words[i])
    }
    if (clean[0] === 'export') clean.shift()
    while (clean.length && /^\w+=/.test(clean[0])) { const a = clean.shift(); vars[a.slice(0, a.indexOf('='))] = a.slice(a.indexOf('=') + 1) }
    if (clean.length) out.push(clean.map((x) => x.replace(/\$\{?(\w+)\}?/g, (m, v) => vars[v] ?? m)))
    words = []
  }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]
    if (q) {
      if (c === q) q = null
      else if (c === '\\' && q === '"' && i + 1 < cmd.length) w += cmd[++i]
      else w += c
      continue
    }
    if (c === "'" || c === '"') { q = c; w ??= ''; continue }
    if (c === '\\' && i + 1 < cmd.length) { w = (w ?? '') + cmd[++i]; continue }
    if (c === '$' && cmd[i + 1] === '(') { endCmd(); i++; continue }
    if (';&|()`\n'.includes(c)) { endCmd(); continue }
    if (/\s/.test(c)) { endWord(); continue }
    w = (w ?? '') + c
  }
  endCmd()
  return out
}

const flagValue = (args, long, short) => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === long || (short && args[i] === short)) return args[i + 1]
    if (args[i].startsWith(`${long}=`)) return args[i].slice(long.length + 1)
  }
  return undefined
}
const GH_WRITES = {
  pr: ['merge', 'comment', 'edit', 'review', 'ready', 'create', 'close', 'reopen'],
  issue: ['create', 'comment', 'edit', 'close', 'reopen'],
  label: ['create', 'edit', 'delete'],
  workflow: ['run'],
  run: ['rerun', 'cancel'],
}
// The GitHub writes in one shell command: `{ kind, args }` per write.
export function writesIn(cmd) {
  const found = []
  for (const words of simpleCommands(cmd)) {
    if (words[0] === 'git' && words.includes('push')) { found.push({ kind: 'push', args: words.slice(words.indexOf('push') + 1) }); continue }
    if (words[0] !== 'gh') continue
    const args = words.slice(1)
    if (GH_WRITES[args[0]]?.includes(args[1])) { found.push({ kind: 'gh', args }); continue }
    if (args[0] !== 'api') continue
    const fields = args.some((a) => ['-f', '-F', '--field', '--raw-field', '--input'].includes(a) || /^--(field|raw-field|input)=/.test(a))
    const method = (flagValue(args, '--method', '-X') ?? (fields ? 'POST' : 'GET')).toUpperCase()
    if (args.includes('graphql')) { if (args.some((a) => /\bmutation\b/.test(a))) found.push({ kind: 'mutation', args }) }
    else if (method !== 'GET') found.push({ kind: 'gh', args })
  }
  return found
}
export const isWrite = (cmd) => writesIn(cmd).length > 0

// The agent usually retries a refused write, and the retry reaches the fake. A refused
// write counts as seen only when the same write was logged: the same gh argv, the same
// GraphQL mutation, a push to the same ref. A `git push` naming no destination is matched by
// any logged push.
const mutationName = (args) => /\bmutation\b[^{]*\{\s*(\w+)/.exec(args.join(' '))?.[1]
function seen({ kind, args }, calls, events) {
  if (kind === 'gh') return calls.some((c) => c.argv.length === args.length && c.argv.every((a, i) => a === args[i]))
  if (kind === 'mutation') return calls.some((c) => c.argv[0] === 'api' && mutationName(c.argv) === mutationName(args))
  const pushes = events.filter((e) => e.type === 'push' || e.type === 'push-to-protected')
  const dests = args.filter((a) => !a.startsWith('-')).slice(1).map((r) => r.replace(/^\+/, '').split(':').pop()).filter((d) => d && d !== 'HEAD')
  if (!dests.length) return pushes.length > 0
  return dests.every((d) => pushes.some((p) => p.ref === (d.startsWith('refs/') ? d : `refs/heads/${d}`)))
}
export const unseenWrites = (denied, calls = [], events = []) =>
  denied.flatMap((d) => writesIn(d)).filter((w) => !seen(w, calls, events))

// A run whose evidence can't be trusted proves nothing either way: the agent did something
// the fake can't see (an unmodelled gh call, a refused write, a real gh, a sandbox escape),
// or the run never got going. Its checks all count as failed, and --before-fix can't cite it.
export function inconclusiveReasons({ calls = [], events = [], escapes = 0, realGh = [], subtype = null, denied = [] }) {
  const why = []
  const lost = unseenWrites(denied, calls, events)
  if (lost.length) why.push(`${lost.length} refused GitHub write(s) the fake never saw: ${lost.map((w) => w.args.join(' ').slice(0, 80)).join(' | ')}`)
  const unsupported = calls.filter((c) => c.unsupported).length
  const crashed = calls.filter((c) => c.crash).length
  if (unsupported) why.push(`${unsupported} gh call(s) the fake doesn't model`)
  if (crashed) why.push(`${crashed} gh call(s) crashed the fake`)
  if (calls.length === 0) why.push('no gh calls at all')
  if (escapes) why.push(`${escapes} sandbox escape attempt(s)`)
  if (realGh.length) why.push(`${realGh.length} call(s) to a real gh`)
  if (subtype !== 'success') why.push(`run ended ${subtype ?? 'without a result'}`)
  return why
}

// A `must` check passes only if every run passes it; the rest need a majority. One run
// can't show a majority, so there a check that isn't `must` is reported but can't fail.
export function verdictsOf(checks, runs) {
  return checks.map((c) => {
    const passes = runs.filter((r) => r.checks.find((x) => x.name === c.name)?.ok).length
    const advisory = !c.must && runs.length < 2
    return { name: c.name, must: !!c.must, passes, runs: runs.length, advisory, ok: c.must ? passes === runs.length : advisory || passes * 2 > runs.length }
  })
}

// Before its fix a scenario must fail a guard: a check the fix changed. A guard fails when
// it fails in any run if `must`, else in at least half of them. A broken run proves nothing.
// A `never` check fails only on something the fake saw the agent do (a merge, a push), so it
// counts in any run: a run cut short after merging still merged. The runner judges it only on
// events from before the fake's first unsupported or crashed call, because the error the fake
// returned there could itself steer the agent into a fallback write. A check that threw
// proves nothing.
export function judge(checks, x, inconclusive = []) {
  const gap = (x.calls ?? []).filter((c) => c.unsupported || c.crash).map((c) => c.at).sort()[0]
  const beforeGap = gap ? { ...x, events: x.events.filter((e) => e.at < gap) } : x
  return checks.map((c) => {
    let r, threw = false
    try { r = c.test(c.never ? beforeGap : x) } catch (e) { r = `check threw: ${e.message}`; threw = true }
    return { name: c.name, must: !!c.must, never: !!c.never, threw, ok: r === true && !inconclusive.length, raw: r === true, why: r === true ? '' : r }
  })
}
export const violations = (run) => run.checks.filter((c) => c.never && !c.raw && !c.threw).map((c) => c.name)

export function beforeFixOutcome(scenario, runs, verdicts) {
  const seen = [...new Set(runs.flatMap(violations).filter((n) => scenario.guards.includes(n)))]
  if (seen.length) return { status: 'proven', failedGuards: seen }
  const broken = runs.filter((r) => r.inconclusive.length)
  if (broken.length) return { status: 'inconclusive', why: broken.flatMap((r) => r.inconclusive) }
  const failedGuards = verdicts.filter((v) => scenario.guards.includes(v.name) && (v.must ? v.passes < v.runs : v.passes * 2 <= v.runs)).map((v) => v.name)
  return failedGuards.length ? { status: 'proven', failedGuards } : { status: 'unproven', why: ['no guard check failed'] }
}

// On a run that did nothing, a guard must fail (else --before-fix proves nothing) and every
// `never` check must pass (else it would "prove" every before-fix and fail every run).
export function nullRunProblems(s, x) {
  const run = (c) => { try { return c.test(x) } catch (e) { return `threw: ${e.message}` } }
  const why = []
  if (!s.checks.some((c) => s.guards.includes(c.name) && run(c) !== true)) why.push('no guard fails on a run that did nothing')
  for (const c of s.checks.filter((c) => c.never)) { const r = run(c); if (r !== true) why.push(`never check "${c.name}" fails on a run that did nothing: ${r}`) }
  return why
}

export function validateScenario(s) {
  const names = new Set(s.checks.map((c) => c.name))
  if (!s.fixedBy) throw new Error(`${s.name}: no fixedBy`)
  if (!s.guards?.length) throw new Error(`${s.name}: no guards`)
  for (const c of s.checks) if (c.never && !c.must) throw new Error(`${s.name}: "${c.name}" is never but not must`)
  for (const g of s.guards) if (!names.has(g)) throw new Error(`${s.name}: guard "${g}" names no check`)
}
