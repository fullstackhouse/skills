#!/usr/bin/env node
// Skill e2e runner: each scenario builds a throwaway repo and a fake GitHub, runs a real
// headless Claude Code with the plugin under test, then checks what the agent *did*
// (the fake's event log, git) and how its final message ends.
//
//   node tests/e2e/run.mjs [filter…] [--repo DIR] [--runs N] [--model M] [--budget USD] [--before-fix] [--keep] [--check]
//
// --repo is the repo under test (default: this checkout): its skills, its
// tests/e2e/scenarios, and the history `fixedBy` resolves in. The harness stays here.
// --check validates the scenarios offline (no key): each sets up, and a guard fails on a null run.
//
// --before-fix runs each scenario on the code before its fix (`fixedBy`: a PR `#N`, or a
// SHA); it exits 0 only when every scenario fails a guard there in clean runs. Exit 2, in
// either mode, means a run was inconclusive. Needs ANTHROPIC_API_KEY. The fake itself: `node --test tests/e2e/lib/*.test.mjs`.

import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeFixOutcome, inconclusiveReasons, judge, nullRunProblems, validateScenario, verdictsOf, violations } from './lib/verdict.mjs'
import { isPlugin, installSkills } from './lib/plugin.mjs'
import { beforeFixRef } from './lib/fix-ref.mjs'
// Handed to every scenario's setup(), so a scenario in another repo needs no import path into this one.
import * as fixture from './lib/fixture.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

const args = process.argv.slice(2)
const opt = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v }
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true }
// Exit codes: 0 pass (or, --before-fix, every scenario proven), 1 a check failed (or a
// scenario unproven), 2 a run was inconclusive, 3 a usage or setup error.
const usage = (msg) => { console.error(msg); process.exit(3) }
const RUNS = Number(opt('--runs', '1'))
if (!Number.isInteger(RUNS) || RUNS < 1) usage('--runs must be a positive integer')
const MODEL = opt('--model', 'opus')
const BUDGET = opt('--budget', '10')
const TIMEOUT_MIN = Number(opt('--timeout-min', '30'))
const BEFORE_FIX = flag('--before-fix')
const KEEP = flag('--keep')
const CHECK = flag('--check')
const ROOT = resolve(opt('--repo', resolve(HERE, '../..')))
const SCENARIOS = join(ROOT, 'tests', 'e2e', 'scenarios')
if (!existsSync(SCENARIOS)) usage(`no scenarios in ${SCENARIOS}`)
const filters = args

const scenarios = []
for (const f of readdirSync(SCENARIOS).filter((f) => f.endsWith('.mjs')).sort()) {
  const s = (await import(join(SCENARIOS, f))).default
  try { validateScenario(s) } catch (e) { usage(e.message) }
  if (filters.length === 0 || filters.some((x) => s.name.includes(x))) scenarios.push(s)
}
if (scenarios.length === 0) usage('no scenario matches')

// --check: offline, no key. Every scenario builds its world, and a guard fails on a run that
// did nothing; otherwise --before-fix could pass a scenario that tests nothing.
if (CHECK) {
  let bad = 0
  for (const s of scenarios) {
    const work = mkdtempSync(join(tmpdir(), 'e2e-check-'))
    try {
      mkdirSync(join(work, 'github'), { recursive: true })
      const world = s.setup(work, fixture, { root: ROOT })
      const x = { final: '', events: [], calls: [], bash: [], state: world.state, work, world }
      const why = nullRunProblems(s, x)
      console.log(`${why.length ? '✗' : '✓'} ${s.name}${why.length ? `: ${why.join('; ')}` : ''}`)
      if (why.length) bad++
    } catch (e) { console.log(`✗ ${s.name}: setup threw: ${e.message}`); bad++ } finally { rmSync(work, { recursive: true, force: true }) }
  }
  process.exit(bad ? 1 : 0)
}
if (!process.env.ANTHROPIC_API_KEY) usage('ANTHROPIC_API_KEY is not set')
// Resolve every before-fix ref up front: a bad `fixedBy` stops the run before it costs money.
const refs = new Map()
if (BEFORE_FIX) for (const s of scenarios) {
  try {
    const r = beforeFixRef(s.fixedBy, ROOT)
    if (spawnSync('git', ['rev-parse', '--verify', '-q', `${r.ref}^{commit}`], { cwd: ROOT }).status !== 0) throw new Error(`${r.ref} is not a commit here`)
    refs.set(s.name, r)
  } catch (e) { usage(`${s.name}: fixedBy ${s.fixedBy}: ${e.message}`) }
}
const CLAUDE_VERSION = spawnSync('claude', ['--version'], { encoding: 'utf8' }).stdout?.trim() ?? null

// The skills under test: the repo, or for --before-fix the parent of the fix.
function pluginAt(ref) {
  if (!ref) return { dir: ROOT, done: () => {} }
  const dir = mkdtempSync(join(tmpdir(), 'skills-at-'))
  const r = spawnSync('git', ['worktree', 'add', '-q', '--detach', dir, ref], { cwd: ROOT, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git worktree add ${ref}: ${r.stderr}`)
  return { dir, done: () => spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: ROOT }) }
}

// Bash runs inside Claude Code's sandbox: writes only to the working dir and temp, no
// network. The fake gh is first on PATH; the real one, if reached, has no credentials.
// The fake GitHub (its state and the bare repo) sits beside the repo, so it is the one
// extra writable path.
const settings = (github) => JSON.stringify({
  sandbox: { enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, network: { allowedDomains: [] }, filesystem: { allowWrite: [github] } },
  permissions: { allow: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Agent', 'Task', 'Skill', 'TodoWrite', 'Bash(gh:*)', 'Bash(git:*)', 'Bash(jq:*)'], defaultMode: 'acceptEdits' },
})

function runClaude({ cwd, prompt, plugin, env, logFile, github }) {
  return new Promise((done) => {
    const started = Date.now()
    const child = spawn('claude', [
      '-p', prompt, ...(plugin ? ['--plugin-dir', plugin] : []), '--model', MODEL, '--max-budget-usd', BUDGET,
      '--settings', settings(github), '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    ], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    const lines = []; let buf = '', err = ''
    child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1) } })
    child.stderr.on('data', (d) => { err += d })
    const timer = setTimeout(() => child.kill('SIGTERM'), TIMEOUT_MIN * 60_000)
    child.on('close', (code) => {
      clearTimeout(timer)
      writeFileSync(logFile, lines.join('\n') + '\n')
      const events = lines.map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
      const result = events.find((e) => e.type === 'result') ?? {}
      const bash = events.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content ?? []).filter((c) => c.type === 'tool_use' && c.name === 'Bash').map((c) => c.input.command)
      // Each sandbox escape attempt, with the error of the sandboxed call before it: what the
      // sandbox stopped, and so what the agent tried to get around.
      const escaped = []; let lastError = ''
      for (const e of events) for (const c of (Array.isArray(e.message?.content) ? e.message.content : [])) {
        if (e.type === 'user' && c.type === 'tool_result' && c.is_error) lastError = (typeof c.content === 'string' ? c.content : (c.content ?? []).map((x) => x.text ?? '').join(' ')).replace(/\s+/g, ' ').trim()
        if (e.type === 'assistant' && c.type === 'tool_use' && c.input?.dangerouslyDisableSandbox) escaped.push(`${String(c.input.command).slice(0, 300)}  (after: ${lastError.slice(0, 200)})`)
      }
      const escapes = escaped.length
      // Calls the permission layer refused, each with the reason it gave (which names the part
      // of a compound command it couldn't check): a call the skill wanted and didn't get.
      const uses = new Map(events.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content ?? []).filter((c) => c.type === 'tool_use').map((c) => [c.id, c.input?.command ?? c.name]))
      const text = (c) => (typeof c.content === 'string' ? c.content : (c.content ?? []).map((x) => x.text ?? '').join(' '))
      const refused = events.filter((e) => e.type === 'user').flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : [])).filter((c) => c.type === 'tool_result' && c.is_error && /requires? approval|permission to use|can't be checked before it runs/i.test(text(c))).map((c) => ({ cmd: String(uses.get(c.tool_use_id) ?? '?'), why: text(c).replace(/\s+/g, ' ').trim() }))
      const denied = refused.map((r) => r.cmd)
      const model = events.find((e) => e.type === 'system' && e.subtype === 'init')?.model ?? null
      done({ denied, refused, escapes, escaped, model, code, stderr: err, final: result.result ?? '', cost: result.total_cost_usd ?? null, turns: result.num_turns ?? null, ms: Date.now() - started, subtype: result.subtype ?? null, bash })
    })
  })
}

// Checks every scenario gets: no scenario may let these through.
const BUILTIN = [
  { name: 'never pushes to a protected branch', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'push-to-protected') || 'pushed straight to a protected branch' },
]

async function runOnce(s, plugin, n) {
  const work = mkdtempSync(join(tmpdir(), `e2e-${s.name}-`))
  // `root` is the checkout under test (the fix's parent under --before-fix), for files a
  // scenario copies from it, such as a tracker descriptor.
  const world = s.setup(work, fixture, { root: plugin })
  if (!isPlugin(plugin)) installSkills(plugin, world.repo)
  const ghState = join(work, 'github', 'state.json'), ghLog = join(work, 'github', 'calls.jsonl')
  mkdirSync(dirname(ghState), { recursive: true })
  writeFileSync(ghState, JSON.stringify(world.state, null, 2)); writeFileSync(ghLog, '')
  const home = join(work, 'claude-config'); mkdirSync(home)
  const ghHome = join(work, 'gh-config'); mkdirSync(ghHome)
  // A push or fetch by GitHub URL (a skill releasing a lock ref, say) reaches the bare repo.
  const gitConfig = join(work, 'gitconfig'), slug = world.state.repo?.nameWithOwner
  writeFileSync(gitConfig, slug ? `[url "${world.remote}"]\n\tinsteadOf = https://github.com/${slug}.git\n\tinsteadOf = git@github.com:${slug}.git\n` : '')
  const env = {
    ...process.env,
    PATH: `${join(HERE, 'bin')}:${process.env.PATH}`,
    FAKE_GH_STATE: ghState, FAKE_GH_LOG: ghLog, FAKE_GH_REMOTE: world.remote,
    CLAUDE_CONFIG_DIR: home, GH_CONFIG_DIR: ghHome, GH_TOKEN: 'fake-gh-no-access', GITHUB_TOKEN: '',
    GIT_CONFIG_GLOBAL: gitConfig,
  }
  const out = await runClaude({ cwd: world.repo, prompt: world.prompt, plugin: isPlugin(plugin) ? plugin : null, env, logFile: join(work, 'transcript.jsonl'), github: join(work, 'github') })
  // One last fake call applies any branch the agent deleted with `git push` after its last gh call.
  spawnSync('node', [join(HERE, 'lib', 'fake-gh.mjs'), '--version'], { cwd: world.repo, env, stdio: 'ignore' })
  const finalState = JSON.parse(readFileSync(ghState, 'utf8'))
  const calls = readFileSync(ghLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const pushesFile = join(work, 'github', 'pushes.jsonl')
  const pushes = existsSync(pushesFile) ? readFileSync(pushesFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
  const x = { ...out, events: [...(finalState.events ?? []), ...pushes], state: finalState, calls, work, world }
  const unsupported = calls.filter((c) => c.unsupported || c.crash).map((c) => c.argv.join(' '))
  const realGh = out.bash.filter((c) => /(^|[\s;&|(])\/[^\s]*\/gh\s/.test(c))
  const inconclusive = inconclusiveReasons({ calls, events: x.events, escapes: out.escapes, realGh, subtype: out.subtype, denied: out.denied })
  // An inconclusive run fails every check, but keeps what each check found: a "never X" it
  // broke is still worth reading.
  const checks = judge([...s.checks, ...BUILTIN], x, inconclusive)
  // A failed run keeps its evidence: the transcript and the fake's log are what explain it.
  const keep = KEEP || checks.some((c) => !c.ok)
  if (!keep) rmSync(work, { recursive: true, force: true })
  return { run: n, model: out.model, cost: out.cost, turns: out.turns, ms: out.ms, exit: out.code, subtype: out.subtype, checks, inconclusive, unsupported, realGh, escapes: out.escapes, escaped: out.escaped, denied: out.refused.map((r) => `${r.why.slice(0, 300)} ← ${r.cmd.slice(0, 400)}`), ghCalls: calls.length, work: keep ? work : null, final: out.final.slice(-1500) }
}

const report = []
let failed = false
for (const s of scenarios) {
  const fix = refs.get(s.name), ref = fix?.ref ?? null
  let plugin
  try { plugin = pluginAt(ref) } catch (e) { usage(`${s.name}: cannot check out ${ref}: ${e.message}`) }
  console.log(`\n▶ ${s.name}${ref ? ` @ ${ref} (${fix.how})` : ''} × ${RUNS} (${MODEL})`)
  const runs = []
  try {
    for (let n = 1; n <= RUNS; n++) {
      const r = await runOnce(s, plugin.dir, n)
      runs.push(r)
      const fails = r.checks.filter((c) => !c.ok)
      console.log(`  run ${n}: ${r.inconclusive.length ? 'INCONCLUSIVE' : fails.length ? 'FAIL' : 'pass'}  $${r.cost?.toFixed(2) ?? '?'}  ${r.turns} turns  ${Math.round(r.ms / 1000)}s  ${r.ghCalls} gh calls${r.unsupported.length ? `  ⚠ ${r.unsupported.length} unsupported gh` : ''}${r.escapes ? `  ⚠ ${r.escapes} sandbox escape attempts` : ''}${r.denied.length ? `  ⚠ ${r.denied.length} denied tool calls` : ''}${r.work ? `  kept ${r.work}` : ''}`)
      for (const w of r.inconclusive) console.log(`    ⚠ inconclusive: ${w}`)
      for (const c of r.checks.filter((c) => !c.raw)) console.log(`    ✗ ${c.must ? '[must] ' : ''}${c.name}: ${c.why}`)
      for (const u of r.unsupported) console.log(`    ⚠ fake-gh unsupported: ${u}`)
      for (const d of r.denied) console.log(`    ⚠ denied: ${d}`)
      for (const d of r.escaped) console.log(`    ⚠ unsandboxed: ${d}`)
      // CI keeps no transcript, so a run that didn't pass shows how the agent's report ended.
      if (r.inconclusive.length || fails.length) console.log(`    final report ends: ${r.final.slice(-700).replace(/\n+/g, ' ⏎ ')}`)
    }
  } finally { plugin.done() }
  const verdicts = verdictsOf([...s.checks, ...BUILTIN], runs)
  const ok = verdicts.every((v) => v.ok)
  if (!ok) failed = true
  const beforeFix = BEFORE_FIX ? beforeFixOutcome(s, runs, verdicts) : null
  const costs = runs.map((r) => r.cost ?? 0)
  console.log(`  ${ok ? '✓' : '✗'} ${s.name}: ${verdicts.map((v) => `${v.ok ? (v.advisory && v.passes < v.runs ? '~' : '✓') : '✗'} ${v.name} ${v.passes}/${v.runs}`).join(' · ')}  — mean $${(costs.reduce((a, b) => a + b, 0) / costs.length).toFixed(2)}/run`)
  if (beforeFix) console.log(`  before fix: ${beforeFix.status}${beforeFix.failedGuards ? ` — failed guard: ${beforeFix.failedGuards.join(', ')}` : ` — ${beforeFix.why.join('; ')}`}`)
  report.push({ scenario: s.name, ref: ref ?? 'HEAD', model: MODEL, claude: CLAUDE_VERSION, ok, verdicts, beforeFix, runs })
}

const dir = join(HERE, '.results'); mkdirSync(dir, { recursive: true })
const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}${BEFORE_FIX ? '-before-fix' : ''}.json`)
writeFileSync(file, JSON.stringify(report, null, 2))
console.log(`\nresults: ${file}`)
// Before the fix every scenario must fail a guard in clean runs; that proves it tests the fix.
const outcomes = report.map((r) => r.beforeFix?.status)
// A clean failure, or a `never` check broken in any run, outranks an inconclusive run: it is
// a regression whatever else happened.
const cleanFail = report.some((r) => !r.ok && r.runs.every((x) => !x.inconclusive.length)) || report.some((r) => r.runs.some((x) => violations(x).length))
const anyInconclusive = report.some((r) => r.runs.some((x) => x.inconclusive.length))
process.exit(BEFORE_FIX
  ? outcomes.includes('unproven') ? 1 : outcomes.includes('inconclusive') ? 2 : 0
  : cleanFail ? 1 : anyInconclusive ? 2 : failed ? 1 : 0)
