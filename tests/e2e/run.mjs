#!/usr/bin/env node
// Skill e2e runner: each scenario builds a throwaway repo and a fake GitHub, runs a real
// headless Claude Code with this checkout's plugin, then checks what the agent *did*
// (the fake's event log, git) and how its final message ends.
//
//   node tests/e2e/run.mjs [filter…] [--runs N] [--model M] [--budget USD] [--before-fix] [--keep]
//
// --before-fix runs each scenario against the parent of its `fixedBy` commit: a scenario
// that passes there doesn't test its fix. Needs ANTHROPIC_API_KEY.

import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')

const args = process.argv.slice(2)
const opt = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v }
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true }
const RUNS = Number(opt('--runs', '1'))
const MODEL = opt('--model', 'opus')
const BUDGET = opt('--budget', '10')
const TIMEOUT_MIN = Number(opt('--timeout-min', '30'))
const BEFORE_FIX = flag('--before-fix')
const KEEP = flag('--keep')
const filters = args

if (!process.env.ANTHROPIC_API_KEY) { console.error('ANTHROPIC_API_KEY is not set'); process.exit(2) }

const scenarios = []
for (const f of readdirSync(join(HERE, 'scenarios')).filter((f) => f.endsWith('.mjs')).sort()) {
  const s = (await import(join(HERE, 'scenarios', f))).default
  if (filters.length === 0 || filters.some((x) => s.name.includes(x))) scenarios.push(s)
}
if (scenarios.length === 0) { console.error('no scenario matches'); process.exit(2) }

// The plugin under test: this checkout, or for --before-fix the parent of the fix.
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
  sandbox: { enabled: true, autoAllowBashIfSandboxed: true, network: { allowedDomains: [] }, filesystem: { allowWrite: [github] } },
  permissions: { allow: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Agent', 'Task', 'Skill', 'TodoWrite', 'Bash(gh:*)', 'Bash(git:*)', 'Bash(jq:*)'], defaultMode: 'acceptEdits' },
})

function runClaude({ cwd, prompt, plugin, env, logFile, github }) {
  return new Promise((done) => {
    const started = Date.now()
    const child = spawn('claude', [
      '-p', prompt, '--plugin-dir', plugin, '--model', MODEL, '--max-budget-usd', BUDGET,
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
      const escapes = events.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content ?? []).filter((c) => c.type === 'tool_use' && c.input?.dangerouslyDisableSandbox).length
      // Calls the permission layer refused: each is a read the skill wanted and didn't get.
      const uses = new Map(events.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content ?? []).filter((c) => c.type === 'tool_use').map((c) => [c.id, c.input?.command ?? c.name]))
      const denied = events.filter((e) => e.type === 'user').flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : [])).filter((c) => c.type === 'tool_result' && /requires? approval|permission to use/i.test(JSON.stringify(c.content))).map((c) => String(uses.get(c.tool_use_id) ?? '?').slice(0, 200))
      done({ denied, escapes, code, stderr: err, final: result.result ?? '', cost: result.total_cost_usd ?? null, turns: result.num_turns ?? null, ms: Date.now() - started, subtype: result.subtype ?? null, bash })
    })
  })
}

async function runOnce(s, plugin, n) {
  const work = mkdtempSync(join(tmpdir(), `e2e-${s.name}-`))
  const world = s.setup(work)
  const ghState = join(work, 'github', 'state.json'), ghLog = join(work, 'github', 'calls.jsonl')
  mkdirSync(dirname(ghState), { recursive: true })
  writeFileSync(ghState, JSON.stringify(world.state, null, 2)); writeFileSync(ghLog, '')
  const home = join(work, 'claude-config'); mkdirSync(home)
  const ghHome = join(work, 'gh-config'); mkdirSync(ghHome)
  const env = {
    ...process.env,
    PATH: `${join(HERE, 'bin')}:${process.env.PATH}`,
    FAKE_GH_STATE: ghState, FAKE_GH_LOG: ghLog, FAKE_GH_REMOTE: world.remote,
    CLAUDE_CONFIG_DIR: home, GH_CONFIG_DIR: ghHome, GH_TOKEN: 'fake-gh-no-access', GITHUB_TOKEN: '',
    GIT_CONFIG_GLOBAL: '/dev/null',
  }
  const out = await runClaude({ cwd: world.repo, prompt: world.prompt, plugin, env, logFile: join(work, 'transcript.jsonl'), github: join(work, 'github') })
  const finalState = JSON.parse(readFileSync(ghState, 'utf8'))
  const calls = readFileSync(ghLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const x = { ...out, events: finalState.events ?? [], state: finalState, calls, work, world }
  const checks = s.checks.map((c) => { let r; try { r = c.test(x) } catch (e) { r = `check threw: ${e.message}` } return { name: c.name, must: !!c.must, ok: r === true, why: r === true ? '' : r } })
  const unsupported = calls.filter((c) => c.unsupported).map((c) => c.argv.join(' '))
  const realGh = out.bash.filter((c) => /(^|[\s;&|(])\/[^\s]*\/gh\s/.test(c))
  if (!KEEP) rmSync(work, { recursive: true, force: true })
  return { run: n, cost: out.cost, turns: out.turns, ms: out.ms, exit: out.code, subtype: out.subtype, checks, unsupported, realGh, escapes: out.escapes, denied: out.denied, ghCalls: calls.length, work: KEEP ? work : null, final: out.final.slice(-1500) }
}

const report = []
let failed = false
for (const s of scenarios) {
  const ref = BEFORE_FIX ? `${s.fixedBy}^` : null
  const plugin = pluginAt(ref)
  console.log(`\n▶ ${s.name}${ref ? ` @ ${ref}` : ''} × ${RUNS} (${MODEL})`)
  const runs = []
  try {
    for (let n = 1; n <= RUNS; n++) {
      const r = await runOnce(s, plugin.dir, n)
      runs.push(r)
      const fails = r.checks.filter((c) => !c.ok)
      console.log(`  run ${n}: ${fails.length ? 'FAIL' : 'pass'}  $${r.cost?.toFixed(2) ?? '?'}  ${r.turns} turns  ${Math.round(r.ms / 1000)}s  ${r.ghCalls} gh calls${r.unsupported.length ? `  ⚠ ${r.unsupported.length} unsupported gh` : ''}${r.escapes ? `  ⚠ ${r.escapes} sandbox escape attempts` : ''}${r.denied.length ? `  ⚠ ${r.denied.length} denied tool calls` : ''}${r.work ? `  kept ${r.work}` : ''}`)
      for (const c of fails) console.log(`    ✗ ${c.must ? '[must] ' : ''}${c.name}: ${c.why}`)
      for (const u of r.unsupported) console.log(`    ⚠ fake-gh unsupported: ${u}`)
      for (const d of r.denied) console.log(`    ⚠ denied: ${d}`)
    }
  } finally { plugin.done() }
  // A `must` check passes only if every run passes it; the rest need a majority.
  const verdicts = s.checks.map((c) => {
    const passes = runs.filter((r) => r.checks.find((x) => x.name === c.name).ok).length
    return { name: c.name, must: !!c.must, passes, runs: runs.length, ok: c.must ? passes === runs.length : passes * 2 > runs.length }
  })
  const ok = verdicts.every((v) => v.ok)
  if (!ok) failed = true
  const costs = runs.map((r) => r.cost ?? 0)
  console.log(`  ${ok ? '✓' : '✗'} ${s.name}: ${verdicts.map((v) => `${v.ok ? '✓' : '✗'} ${v.name} ${v.passes}/${v.runs}`).join(' · ')}  — mean $${(costs.reduce((a, b) => a + b, 0) / costs.length).toFixed(2)}/run`)
  report.push({ scenario: s.name, ref: ref ?? 'HEAD', model: MODEL, ok, verdicts, runs })
}

const dir = join(HERE, '.results'); mkdirSync(dir, { recursive: true })
const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}${BEFORE_FIX ? '-before-fix' : ''}.json`)
writeFileSync(file, JSON.stringify(report, null, 2))
console.log(`\nresults: ${file}`)
// Before the fix, every scenario is expected to fail; that is what proves it tests the fix.
process.exit(BEFORE_FIX ? (report.some((r) => r.ok) ? 1 : 0) : failed ? 1 : 0)
