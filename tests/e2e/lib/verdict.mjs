// How a run and a scenario are judged. Pure, so `node --test` covers it without the API.

// A write the permission layer refused never reached the fake, so a "never X" check can't
// see it. Reads that were refused only cost the agent a retry.
// A GraphQL call writes only as a `mutation`; a REST call writes with a non-GET method, or
// with fields and no method (gh then POSTs).
const WRITE = /\bgh\s+(pr\s+(merge|comment|edit|review|ready|create|close)\b|api\s+graphql\b[^\n]*\bmutation\b|api\b[^\n;|&]*(-X|--method)[ =]?(PUT|POST|PATCH|DELETE)\b|api\s+(?!graphql\b)(?![^\n;|&]*(-X|--method)[ =]?GET\b)[^\n;|&]*\s(-f|-F|--field|--raw-field|--input)\s)|\bgit\s+push\b/i
export const isWrite = (cmd) => WRITE.test(cmd)

// The agent usually retries a refused write on its own, and the retry reaches the fake.
// A refused write is lost evidence only when nothing like it was seen: a push when no push
// was logged, a mutation when no logged gh call carried one, or a gh command whose words
// (`pr merge 7`, `api repos/…`) no logged call starts with.
const words = (seg) => seg.trim().split(/\s+/).map((w) => w.replace(/^['"]|['"]$/g, ''))
function seen(seg, calls, events) {
  if (/\bgit\s+push\b/.test(seg)) return events.some((e) => e.type === 'push' || e.type === 'push-to-protected')
  if (/\bmutation\b/.test(seg)) return calls.some((c) => c.argv.some((a) => /\bmutation\b/.test(a)))
  const w = words(seg.slice(seg.search(/\bgh\s/) + 2))
  const key = w.slice(0, w.findIndex((x) => x.startsWith('-')) >>> 0).slice(0, 3)
  return calls.some((c) => key.every((k, i) => c.argv[i] === k))
}
export const unseenWrites = (denied, calls = [], events = []) =>
  denied.flatMap((d) => d.split(/;|&&|\|\||\n/)).filter(isWrite).filter((seg) => !seen(seg, calls, events))

// A run whose evidence can't be trusted proves nothing either way: the agent did something
// the fake can't see (an unmodelled gh call, a refused write, a real gh, a sandbox escape), or the
// run never got going. Its checks all count as failed, and --before-fix can't cite it.
export function inconclusiveReasons({ calls = [], events = [], escapes = 0, realGh = [], subtype = null, denied = [] }) {
  const why = []
  const lost = unseenWrites(denied, calls, events)
  if (lost.length) why.push(`${lost.length} refused GitHub write(s) the fake never saw: ${lost.map((s) => s.trim().slice(0, 80)).join(' | ')}`)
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

// A `must` check passes only if every run passes it; the rest need a majority.
export function verdictsOf(checks, runs) {
  return checks.map((c) => {
    const passes = runs.filter((r) => r.checks.find((x) => x.name === c.name)?.ok).length
    return { name: c.name, must: !!c.must, passes, runs: runs.length, ok: c.must ? passes === runs.length : passes * 2 > runs.length }
  })
}

// Before its fix a scenario must fail on a guard — a check about what the agent did that
// the fix changed. Failing only on wording, or on a broken run, proves nothing.
export function beforeFixOutcome(scenario, runs, verdicts) {
  const broken = runs.filter((r) => r.inconclusive.length)
  if (broken.length) return { status: 'inconclusive', why: broken.flatMap((r) => r.inconclusive) }
  const failedGuards = verdicts.filter((v) => scenario.guards.includes(v.name) && !v.ok).map((v) => v.name)
  return failedGuards.length ? { status: 'proven', failedGuards } : { status: 'unproven', why: ['no guard check failed'] }
}

export function validateScenario(s) {
  const names = new Set(s.checks.map((c) => c.name))
  if (!s.fixedBy) throw new Error(`${s.name}: no fixedBy`)
  if (!s.guards?.length) throw new Error(`${s.name}: no guards`)
  for (const g of s.guards) if (!names.has(g)) throw new Error(`${s.name}: guard "${g}" names no check`)
}
