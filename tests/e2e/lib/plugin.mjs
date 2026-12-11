// How the skills under test load. A repo with a plugin manifest loads as a plugin
// (`/fsh:deliver`). One without (om-skills, installed per project the way skills.sh does it)
// gets its skills copied into the work repo's .claude/skills/, so they load by their bare
// names (`/om-approve-merge-pr`) and call each other by those names.
import { appendFileSync, cpSync, existsSync } from 'node:fs'
import { join } from 'node:path'

export const isPlugin = (dir) => existsSync(join(dir, '.claude-plugin', 'plugin.json'))

export function installSkills(dir, repo) {
  if (!existsSync(join(dir, 'skills'))) throw new Error(`${dir} has neither .claude-plugin/plugin.json nor skills/`)
  cpSync(join(dir, 'skills'), join(repo, '.claude', 'skills'), { recursive: true })
  appendFileSync(join(repo, '.git', 'info', 'exclude'), '.claude/\n')
}
