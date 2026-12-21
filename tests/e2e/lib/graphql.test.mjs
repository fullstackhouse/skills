// The GraphQL resolver fake-gh serves `gh api graphql` with: `node --test tests/e2e/lib/*.test.mjs`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveGraphql, Unsupported } from './graphql.mjs'

const thread = (isResolved, login) => ({ id: `T_${login}`, isResolved, comments: [{ body: 'nit', author: { login } }] })
function ctx() {
  const state = {
    viewer: 'sam-owner',
    prs: {
      7: { number: 7, title: 'feat: seven', author: { login: 'sam-owner' }, reviewThreads: [thread(false, 'kim-reviewer'), thread(true, 'copilot-pull-request-reviewer[bot]')] },
      8: { number: 8, title: 'feat: eight', author: { login: 'dependabot[bot]' }, reviewThreads: [] },
    },
  }
  const mutated = []
  return {
    mutated,
    ctx: {
      state, live: (pr) => pr, prOf: (n) => state.prs[n], repo: { nameWithOwner: 'acme/widget', defaultBranch: 'main' },
      mutate: (name, input) => { mutated.push({ name, input }); return { thread: { id: input.threadId, isResolved: true } } },
    },
  }
}
const q = (query, vars = {}) => { const c = ctx(); return { ...resolveGraphql(query, vars, c.ctx), mutated: c.mutated } }

test('aliased pullRequest fields share a named fragment (the land-stack thread check)', () => {
  const { data } = q('query{repository(owner:"acme",name:"widget"){a:pullRequest(number:7){...T} b:pullRequest(number:8){...T}}} fragment T on PullRequest{number reviewThreads(first:100){totalCount nodes{isResolved comments(first:1){nodes{author{__typename login}}}}}}')
  assert.equal(data.repository.a.number, 7)
  assert.equal(data.repository.b.number, 8)
  assert.equal(data.repository.a.reviewThreads.totalCount, 2)
  assert.deepEqual(data.repository.a.reviewThreads.nodes.map((t) => [t.isResolved, t.comments.nodes[0].author]), [
    [false, { __typename: 'User', login: 'kim-reviewer' }],
    [true, { __typename: 'Bot', login: 'copilot-pull-request-reviewer' }],
  ])
  assert.deepEqual(data.repository.b.reviewThreads, { totalCount: 0, nodes: [] })
})

test('a fragment may come first, spread another, and merge fields with its siblings', () => {
  const { data } = q('fragment Threads on PullRequest{reviewThreads(first:10){totalCount}} fragment PR on PullRequest{title ...Threads} query($n:Int!){repository(owner:"acme",name:"widget"){pullRequest(number:$n){number ...PR reviewThreads(first:10){nodes{isResolved}}}}}', { n: 7 })
  assert.deepEqual(data.repository.pullRequest, { number: 7, title: 'feat: seven', reviewThreads: { totalCount: 2, nodes: [{ isResolved: false }, { isResolved: true }] } })
})

test('an inline fragment applies only to its own type', () => {
  const sel = '{author{__typename ... on User{login} ... on Bot{botLogin:login}}}'
  const { data } = q(`{repository(owner:"acme",name:"widget"){u:pullRequest(number:7)${sel} b:pullRequest(number:8)${sel}}}`)
  assert.deepEqual(data.repository.u.author, { __typename: 'User', login: 'sam-owner' })
  assert.deepEqual(data.repository.b.author, { __typename: 'Bot', botLogin: 'dependabot' })
})

test('a mutation payload may use a fragment', () => {
  const { data, mutated } = q('mutation{resolveReviewThread(input:{threadId:"T_kim-reviewer"}){...R}} fragment R on ResolveReviewThreadPayload{thread{id isResolved}}')
  assert.deepEqual(data.resolveReviewThread, { thread: { id: 'T_kim-reviewer', isResolved: true } })
  assert.deepEqual(mutated.map((m) => m.name), ['resolveReviewThread'])
})

test('an unknown or self-spreading fragment is an error, two operations are unsupported', () => {
  assert.throws(() => q('{repository(owner:"acme",name:"widget"){pullRequest(number:7){...Nope}}}'), /unknown fragment Nope/)
  assert.throws(() => q('{repository(owner:"acme",name:"widget"){pullRequest(number:7){...L}}} fragment L on PullRequest{...L}'), /spreads itself/)
  assert.throws(() => q('query A{viewer{login}} query B{viewer{login}}'), Unsupported)
})
