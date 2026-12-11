// Where "before the fix" is. A scenario names its fix by PR (`fixedBy: '#124'`): a squash
// merge gives the fix a new SHA, so a branch SHA recorded while the PR was open would not
// survive it. A merged PR is found by the `(#N)` its squash commit's subject ends with, and
// "before" is that commit's parent. A PR still open has no commit on main yet, so main as it
// stands is "before". A full or short SHA is used as given: its parent.
import { spawnSync } from 'node:child_process'

const git = (args, cwd) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

export function beforeFixRef(fixedBy, cwd, main = 'origin/main') {
  const m = /^#(\d+)$/.exec(String(fixedBy))
  if (!m) return `${fixedBy}^`
  const base = git(['rev-parse', '--verify', '-q', main], cwd) ? main : 'main'
  const hit = git(['log', base, '-F', '--grep', `(#${m[1]})`, '--format=%H %s'], cwd)
    ?.split('\n').find((l) => l.endsWith(`(#${m[1]})`))
  if (hit) return `${hit.split(' ')[0]}^`
  const mb = git(['merge-base', 'HEAD', base], cwd)
  if (!mb) throw new Error(`fixedBy ${fixedBy}: not on ${base}, and no merge-base with HEAD`)
  return mb
}
