// Where "before the fix" is. A scenario names its fix by PR (`fixedBy: '#124'`): a squash
// merge gives the fix a new SHA, so a branch SHA recorded while the PR was open would not
// survive it. A merged PR is found by the `(#N)` its squash commit's subject ends with, and
// "before" is that commit's parent. A PR still open has no commit on main yet, so the
// branch's merge-base with main is "before". A full or short SHA is used as given: its
// parent. Returns `{ ref, how }`, so a mistyped PR number shows up as the open-PR fallback.
// Only main's own line counts (--first-parent): a fork that merges its upstream carries the
// upstream's `(#N)` subjects too, numbered in another repo.
// Fetch first: a stale origin/main misses a recent squash.
import { spawnSync } from 'node:child_process'

const git = (args, cwd) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

export function beforeFixRef(fixedBy, cwd, main = 'origin/main') {
  const m = /^#(\d+)$/.exec(String(fixedBy))
  if (!m) return { ref: `${fixedBy}^`, how: 'parent of the given commit' }
  const base = git(['rev-parse', '--verify', '-q', main], cwd) ? main : 'main'
  const hit = git(['log', '--first-parent', base, '-F', '--grep', `(#${m[1]})`, '--format=%H %s'], cwd)
    ?.split('\n').find((l) => l.endsWith(`(#${m[1]})`))
  if (hit) return { ref: `${hit.split(' ')[0]}^`, how: `parent of ${hit.slice(0, 12)}… on ${base}` }
  const mb = git(['merge-base', 'HEAD', base], cwd)
  if (!mb) throw new Error(`fixedBy ${fixedBy}: not on ${base}, and no merge-base with HEAD`)
  return { ref: mb, how: `${fixedBy} is not on ${base}: treated as open, using the merge-base` }
}
