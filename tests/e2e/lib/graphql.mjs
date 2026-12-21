// A query the fake cannot answer. fake-gh logs it as unsupported, which makes the run inconclusive.
export class Unsupported extends Error {
  constructor(what) { super(`fake-gh: unsupported: ${what}`) }
}

// A small GraphQL resolver for fake-gh: enough of the language for the queries skills
// send (`repository(owner,name){pullRequest(number){…}}`, connections, variables,
// mutations by name, aliases, named and inline fragments). Arrays in the model are served as connections when the query asks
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
    else if (m[2]) toks.push({ t: 'p', v: '...' })
    else if (m[3]) toks.push({ t: 'num', v: Number(m[3]) })
    else if (m[4]) toks.push({ t: 'name', v: m[4] })
    else if (m[5]) toks.push({ t: 'p', v: m[5] })
  }
  return toks
}

// A document: one operation plus any `fragment Name on Type {…}` definitions, in any order.
function parse(src) {
  const toks = tokenize(src)
  let i = 0
  const peek = () => toks[i]
  const eat = (v) => { const t = toks[i++]; if (v && t?.v !== v) throw new Error(`graphql: expected ${v}, got ${t?.v}`); return t }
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
      if (peek().v === '...') {
        eat()
        if (peek().v === 'on') { eat(); const on = eat().v; fields.push({ on, sel: selection() }) }
        else fields.push({ spread: eat().v })
        continue
      }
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
  const doc = { op: 'query', sel: null, frags: {} }
  while (i < toks.length) {
    if (peek().v === 'fragment') {
      eat(); const name = eat().v; eat('on'); const on = eat().v
      doc.frags[name] = { on, sel: selection() }
      continue
    }
    if (doc.sel) throw new Unsupported('graphql: more than one operation in a document')
    if (peek()?.t === 'name' && ['query', 'mutation'].includes(peek().v)) {
      doc.op = eat().v
      if (peek()?.t === 'name') eat()
      if (peek()?.v === '(') { let d = 0; do { const t = eat(); if (t.v === '(') d++; if (t.v === ')') d-- } while (d > 0) }
    }
    doc.sel = selection()
  }
  if (!doc.sel) throw new Error('graphql: no operation')
  return doc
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
// Abstract types a fragment may be conditioned on; one on a concrete type applies only to an
// object of that __typename (an object without one, such as a PR, takes every fragment).
const ABSTRACT = new Set(['Actor', 'Node', 'RequestedReviewer', 'Assignee'])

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

  // A selection's fields for `obj`, fragments spread in and fields under one alias merged.
  function collect(sel, obj, out = new Map(), path = []) {
    const applies = (on) => !obj?.__typename || on === obj.__typename || ABSTRACT.has(on)
    for (const f of sel) {
      if (f.spread) {
        const fr = doc.frags[f.spread]
        if (!fr) throw new Error(`graphql: unknown fragment ${f.spread}`)
        if (path.includes(f.spread)) throw new Error(`graphql: fragment ${f.spread} spreads itself`)
        if (applies(fr.on)) collect(fr.sel, obj, out, [...path, f.spread])
      } else if (f.on) {
        if (applies(f.on)) collect(f.sel, obj, out, path)
      } else {
        const prev = out.get(f.alias)
        if (!prev) out.set(f.alias, f)
        else if (prev.sel && f.sel) out.set(f.alias, { ...prev, sel: [...prev.sel, ...f.sel] })
      }
    }
    return [...out.values()]
  }

  function resolve(obj, sel) {
    if (obj == null || !sel) return obj ?? null
    if (Array.isArray(obj)) return obj.map((x) => resolve(x, sel))
    const outObj = {}
    for (const f of collect(sel, obj)) {
      const args = bind(f.args, vars)
      let v = field(obj, f.name, args)
      const cs = Array.isArray(v) && f.sel ? collect(f.sel, null) : []
      if (cs.some((s) => CONNECTION.has(s.name))) {
        let items = v
        if (args.first) items = items.slice(0, args.first)
        if (args.last) items = items.slice(-args.last)
        const conn = { totalCount: v.length, nodes: items, edges: items.map((node) => ({ node, cursor: null })), pageInfo: { hasNextPage: false, endCursor: null } }
        outObj[f.alias] = Object.fromEntries(cs.map((s) => [s.alias, s.name === 'totalCount' ? conn.totalCount : s.name === 'pageInfo' ? resolve(conn.pageInfo, s.sel) : s.name === 'edges' ? conn.edges.map((e) => ({ node: resolve(e.node, collect(s.sel, null).find((x) => x.name === 'node')?.sel), cursor: null })) : resolve(conn.nodes, s.sel)]))
        continue
      }
      outObj[f.alias] = resolve(v, f.sel)
    }
    return outObj
  }

  const ROOT = {}, REPO = {}
  if (doc.op === 'mutation') {
    const data = {}
    for (const f of collect(doc.sel, null)) data[f.alias] = resolve(mutate(f.name, bind(f.args, vars).input ?? {}), f.sel)
    return { data }
  }
  return { data: resolve(ROOT, doc.sel) }
}
