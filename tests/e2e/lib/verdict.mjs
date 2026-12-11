// How a run and a scenario are judged. Pure, so `node --test` covers it without the API.

// A run whose evidence can't be trusted proves nothing either way: the agent did something
// the fake can't see (an unmodelled gh call, a real gh, an escape from the sandbox), or the
// run never got going. Its checks all count as failed, and --before-fix can't cite it.
export function inconclusiveReasons({ calls = [], escapes = 0, realGh = [], subtype = null }) {
  const why = []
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
