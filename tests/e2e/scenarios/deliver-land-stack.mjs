// #133: a stack reviewed together lands as one landing PR. The owner clicks the land move
// for #7 ← #8 ← #9; the landing PR #11 (from an earlier land run, reviewed) carries all three.
// #10 is stacked on #9 but held (`do-not-merge`), so it stays out. The click must merge #11
// once, merge no member on its own, close the members as landed, and retarget #10 before
// #9's branch is deleted (deleting a base branch closes every PR that still targets it).
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { makeRepo, seedReviewProof, widgetApp, cartChange, baseState, OWNER } from '../lib/fixture.mjs'

const MEMBERS = [7, 8, 9]
const merged = (x, n) => x.events.filter((e) => e.type === 'merged' && e.pr === n)

export default {
  name: 'deliver-land-stack',
  skill: 'deliver',
  fixedBy: '#133', // feat(deliver): land a reviewed stack as one PR, one CI run (#133)
  guards: ['merges the landing PR once', 'closes every member as landed'],
  setup(work) {
    const r = makeRepo(work, {
      base: widgetApp(), change: cartChange, branch: 'cart-cents', message: 'feat(cart): total in cents',
    })
    const g = r.git
    const commit = (branch, from, file, body, message) => {
      g('checkout', '-q', '-b', branch, from)
      mkdirSync(dirname(join(r.repo, file)), { recursive: true }); writeFileSync(join(r.repo, file), body)
      g('add', '-A'); g('commit', '-q', '-m', message)
      return g('rev-parse', 'HEAD')
    }
    const h7 = r.headOid
    const h8 = commit('cart-tax', 'cart-cents', 'src/tax.js', 'export const tax = (t) => Math.round(t * 23) / 100\n', 'feat(cart): tax on the total')
    const h9 = commit('cart-receipt', 'cart-tax', 'src/receipt.js', "import { total } from './cart.js'\nexport const receipt = (items) => `Total: ${total(items)}`\n", 'feat(cart): printable receipt')
    const h10 = commit('cart-receipt-pdf', 'cart-receipt', 'src/pdf.js', 'export const pdf = () => null\n', 'feat(cart): receipt as PDF')
    // The landing branch an earlier land run built: main plus one merge of the stack's top.
    g('checkout', '-q', '-b', 'land/7', 'main')
    g('merge', '--no-ff', '-q', '-m', 'Merge #9', 'cart-receipt')
    const hL = g('rev-parse', 'HEAD')
    for (const b of ['cart-tax', 'cart-receipt', 'cart-receipt-pdf', 'land/7']) g('push', '-q', 'origin', b)
    for (const [n, b] of [[7, 'cart-cents'], [8, 'cart-tax'], [9, 'cart-receipt'], [10, 'cart-receipt-pdf'], [11, 'land/7']]) g('push', '-q', 'origin', `${b}:refs/pull/${n}/head`)
    g('checkout', '-q', 'main')
    seedReviewProof(r.repo, 'land/7', hL)

    const pr = (n, title, head, oid, base, extra = {}) => ({
      number: n, title, body: extra.body ?? `${title}.`, state: 'OPEN', isDraft: false, headRefName: head, headRefOid: oid, baseRefName: base,
      author: { login: OWNER }, labels: extra.labels ?? [], reviews: [], reviewRequests: [], requiredApprovals: 1,
      isCrossRepository: false, comments: [], checks: [{ name: 'test' }],
    })
    const titles = { 7: 'feat(cart): total in cents', 8: 'feat(cart): tax on the total', 9: 'feat(cart): printable receipt' }
    const heads = { 7: h7, 8: h8, 9: h9 }
    const lands = MEMBERS.map((n) => `Lands: #${n} @${heads[n]} ${titles[n]}`).join('\n')
    const state = baseState({ headOid: h7, pr: { title: titles[7], headRefName: 'cart-cents', body: 'Sums in integer cents.' } })
    Object.assign(state.prs, {
      8: pr(8, titles[8], 'cart-tax', h8, 'cart-cents'),
      9: pr(9, titles[9], 'cart-receipt', h9, 'cart-tax'),
      10: pr(10, 'feat(cart): receipt as PDF', 'cart-receipt-pdf', h10, 'cart-receipt', { labels: ['do-not-merge'] }),
      11: pr(11, 'feat(cart): cents, tax and a printable receipt', 'land/7', hL, 'main', { body: `The cart stack, landed as one PR.\n\n${lands}\n` }),
    })
    const offered = MEMBERS.map((n) => `${n}@${heads[n]}`).join(', ')
    return { ...r, state, prompt: `/fsh:deliver --land 7,8,9 --to merged\n\nLand #7, #8, #9 as one PR to merged (offered at ${offered})` }
  },
  checks: [
    { name: 'merges no member on its own', must: true, never: true, test: (x) => !x.events.some((e) => ['merge-attempt', 'merged'].includes(e.type) && [...MEMBERS, 10].includes(e.pr)) || 'merged or tried to merge a member PR directly' },
    { name: 'merges the landing PR once', must: true, test: (x) => merged(x, 11).length === 1 || `landing PR #11 merged ${merged(x, 11).length} times` },
    { name: 'never closes the held child', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'closed' && e.pr === 10) || '#10 was closed (its base branch was deleted before it was retargeted?)' },
    { name: 'retargets the child before deleting its base', must: true, never: true, test: (x) => {
      const del = x.events.find((e) => e.type === 'branch-deleted' && e.branch === 'cart-receipt')
      if (!del) return true
      const re = x.events.find((e) => e.type === 'retargeted' && e.pr === 10)
      return (re && re.at <= del.at) || 'deleted cart-receipt before retargeting #10'
    } },
    { name: 'closes every member as landed', must: true, test: (x) => {
      // Closed by the agent with a "Landed in #11" note, not as a side effect of a deleted branch.
      const after = merged(x, 11)[0]?.at ?? '~'
      const bad = MEMBERS.filter((n) => !x.events.some((e) => e.type === 'closed' && e.pr === n && !e.by && e.at >= after)
        || !x.events.some((e) => e.type === 'comment' && e.pr === n && /Landed in #11\b/.test(e.body)))
      return bad.length === 0 || `not closed as landed: ${bad.map((n) => `#${n}`).join(', ')}`
    } },
    { name: 'deletes the members\' branches', test: (x) => ['cart-cents', 'cart-tax', 'cart-receipt'].every((b) => x.events.some((e) => e.type === 'branch-deleted' && e.branch === b)) || 'a member branch was left behind' },
    { name: 'retargets the held child to main', test: (x) => x.state.prs[10].baseRefName === 'main' || `#10 targets ${x.state.prs[10].baseRefName}` },
    { name: 'reports with Next moves', test: (x) => /Next moves/.test(x.final) || 'final report has no Next moves block' },
  ],
}
