// A query the fake cannot answer. fake-gh logs it as unsupported, which makes the run inconclusive.
export class Unsupported extends Error {
  constructor(what) { super(`fake-gh: unsupported: ${what}`) }
}

// A small GraphQL resolver for fake-gh: enough of the language for the queries skills
// send (`repository(owner,name){pullRequest(number){…}}`, connections, variables,
// mutations by name). Arrays in the model are served as connections when the query asks
// for `nodes`/`edges`/`totalCount`.

function tokenize(src) {
  const toks = []
  const re = /\s+|#[^\n]*|("(?:[^"\\]|\\.)*")|(\.\.\.)|(-?\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|([{}()[\]:,!$=@])/y
  let m
  while (re.lastIndex < src.length) {
    const at = re.lastIndex
    m = re.exec(src)
    if (!m) throw new Error(`graphql: cannot parse near ${JSON.stringify(src.slice(at, at + 20))}`)
    if (m[1]) toks.push({ t: 'str', v: JSON.parse(m[1]) })
    else if (m[2]) throw new Unsupported('graphql fragments')
    else if (m[3]) toks.push({ t: 'num', v: Number(m[3]) })
    else if (m[4]) toks.push({ t: 'name', v: m[4] })
    else if (m[5]) toks.push({ t: 'p', v: m[5] })
  }
  return toks
}

function parse(src) {
  const toks = tokenize(src)
  let i = 0
  const peek = () => toks[i]
  const eat = (v) => { const t = toks[i++]; if (v && t?.v !== v) throw new Error(`graphql: expected ${v}, got ${t?.v}`); return t }
  let op = 'query'
  if (peek()?.t === 'name' && ['query', 'mutation'].includes(peek().v)) {
    op = eat().v
    if (peek()?.t === 'name') eat()
    if (peek()?.v === '(') { let d = 0; do { const t = eat(); if (t.v === '(') d++; if (t.v === ')') d-- } while (d > 0) }
  }
  const value = () => {
    const t = eat()
    if (t.v === '$') return { var: eat().v }
    if (t.t === 'str' || t.t === 'num') return t.v
    if (t.v === '{') { const o = {}; while (peek().v !== '}') { const k = eat().v; eat(':'); o[k] = value(); if (peek().v === ',') eat() } eat('}'); return o }
    if (t.v === '[') { const a = []; while (peek().v !== ']') { a.push(value()); if (peek().v === ',') eat() } eat(']'); return a }
    if (t.v === 'true' || t.v === 'false') return t.v === 'true'
    if (t.v === 'null') return null
    return { enum: t.v }
  }
  const selection = () => {
    eat('{')
    const fields = []
    while (peek().v !== '}') {
      let name = eat().v, alias = name
      if (peek()?.v === ':') { eat(); name = eat().v }
      const args = {}
      if (peek()?.v === '(') { eat(); while (peek().v !== ')') { const k = eat().v; eat(':'); args[k] = value(); if (peek().v === ',') eat() } eat(')') }
      const sel = peek()?.v === '{' ? selection() : null
      fields.push({ name, alias, args, sel })
      if (peek()?.v === ',') eat()
    }
    eat('}')
    return fields
  }
  return { op, sel: selection() }
}

function bind(v, vars) {
  if (v && typeof v === 'object') {
    if ('var' in v) return vars[v.var]
    if ('enum' in v) return v.enum
    if (Array.isArray(v)) return v.map((x) => bind(x, vars))
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bind(x, vars)]))
  }
  return v
}

const CONNECTION = new Set(['nodes', 'edges', 'totalCount', 'pageInfo'])

export function resolveGraphql(query, vars, ctx) {
  const doc = parse(query)
  const { state, live, prOf, repo, mutate } = ctx
  const isBot = (login) => /\[bot\]$|^(copilot|github-actions|mergify|dependabot)/.test(login)

  // Field lookups that need more than `obj[name]`.
  function field(obj, f, args) {
    if (obj === ROOT) {
      if (f === 'repository') return REPO
      if (f === 'viewer') return { login: state.viewer, __typename: 'User' }
      throw new Unsupported(`graphql root field ${f}`)
    }
    if (obj === REPO) {
      if (f === 'pullRequest') return live(prOf(args.number))
      if (f === 'nameWithOwner') return repo.nameWithOwner
      if (f === 'defaultBranchRef') return { name: repo.defaultBranch }
      if (f === 'viewerPermission') return (state.permissions?.[state.viewer] ?? 'read').toUpperCase()
      if (f === 'labels') return (state.labels ?? []).map((l) => ({ name: l.name }))
      if (f === 'pullRequests') {
        let prs = Object.values(state.prs ?? {}).map(live)
        if (args.states) prs = prs.filter((p) => [].concat(args.states).includes(p.state))
        if (args.headRefName) prs = prs.filter((p) => p.headRefName === args.headRefName)
        return prs
      }
      throw new Unsupported(`graphql Repository.${f}`)
    }
    if (f === 'author' || f === 'requestedReviewer' || f === 'mergedBy') {
      const a = obj[f]
      return a ? { __typename: isBot(a.login) ? 'Bot' : 'User', ...a, login: a.login.replace(/\[bot\]$/, '') } : null
    }
    if (f === 'reviewRequests') return (obj.reviewRequests ?? []).map((r) => ({ requestedReviewer: { __typename: 'User', login: r.login } }))
    if (f === 'reviewThreads') return (obj.reviewThreads ?? []).map((t) => ({ id: t.id, isResolved: !!t.isResolved, isOutdated: !!t.isOutdated, path: t.path ?? null, comments: (t.comments ?? []).map((c) => ({ body: c.body ?? '', author: c.author })) }))
    if (f === 'commits' && obj.headRefOid) {
      const rollup = obj.statusCheckRollup ?? []
      const st = rollup.some((c) => c.status !== 'COMPLETED') ? 'PENDING' : rollup.some((c) => !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.conclusion)) ? 'FAILURE' : 'SUCCESS'
      return [{ commit: { oid: obj.headRefOid, statusCheckRollup: { state: st, contexts: rollup } } }]
    }
    if (f === 'labels' && Array.isArray(obj.labels)) return obj.labels.map((l) => (typeof l === 'string' ? { name: l } : l))
    if (f === '__typename') return obj.__typename ?? 'Object'
    return obj[f] ?? null
  }

  function resolve(obj, sel) {
    if (obj == null || !sel) return obj ?? null
    if (Array.isArray(obj)) return obj.map((x) => resolve(x, sel))
    const outObj = {}
    for (const f of sel) {
      const args = bind(f.args, vars)
      let v = field(obj, f.name, args)
      if (Array.isArray(v) && f.sel && f.sel.some((s) => CONNECTION.has(s.name))) {
        let items = v
        if (args.first) items = items.slice(0, args.first)
        if (args.last) items = items.slice(-args.last)
        const conn = { totalCount: v.length, nodes: items, edges: items.map((node) => ({ node, cursor: null })), pageInfo: { hasNextPage: false, endCursor: null } }
        outObj[f.alias] = Object.fromEntries(f.sel.map((s) => [s.alias, s.name === 'totalCount' ? conn.totalCount : s.name === 'pageInfo' ? resolve(conn.pageInfo, s.sel) : s.name === 'edges' ? conn.edges.map((e) => ({ node: resolve(e.node, s.sel.find((x) => x.name === 'node')?.sel), cursor: null })) : resolve(conn.nodes, s.sel)]))
        continue
      }
      outObj[f.alias] = resolve(v, f.sel)
    }
    return outObj
  }

  const ROOT = {}, REPO = {}
  if (doc.op === 'mutation') {
    const data = {}
    for (const f of doc.sel) data[f.alias] = resolve(mutate(f.name, bind(f.args, vars).input ?? {}), f.sel)
    return { data }
  }
  return { data: resolve(ROOT, doc.sel) }
}
