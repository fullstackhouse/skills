# PR description format

Version 3. Bump it when the sections or what they require change.

The house format for PR bodies. Skills that write one point here. A repo's own PR template or documented format wins over it. Repos keep a hand-kept copy of this doc; change the format here first, then update the copies. A repo's own sections go after ✅ Testing and before ⚠️ Worth knowing, its own guides after "How the pieces fit".

Write from general to specific, so a reader can stop after any section with a correct, just less detailed, picture.

A small PR gets one or two short paragraphs and no headings; when it changes code, config or infrastructure, it ends with a line starting `**How it's built:**` that names the files (and functions) changed and any technical impact. Larger PRs use the sections below, in this order, with these emoji. Drop any section with nothing real to say.

Headings carry the content. Keep the emoji, and make the words specific to this PR wherever that adds something, in any section, so that reading only the headings tells the story:

```markdown
### 🎯 Searching an order number returned every order
### 🔧 Search now matches the whole number
### 🧭 Staff find the right order first time; other searches are unchanged
```

Never `### 🎯 The problem` or `### 🔧 The fix`. Other sections keep a plain label like `### 🔍 Details` only when nothing specific would help.

- **🎯 The problem:** what someone hit and what it cost them, in plain words and without identifiers. If the PR fixes nothing, state the goal instead.
- **🔧 The fix:** the cause in a sentence, then what the PR does about it. Name things by what they do.
- **📦 How it's used:** required whenever the PR changes what a person does or how another module or app calls ours. A refactor, infra or tests alone: `n/a: internal`. See below.
- **🧭 The impact:** what merging itself does: it changes what runs or, for a spec, only commits to a plan. Then what will be different, for whom, and what stays the same. When several behaviours change, add a short before/after table of what people see.
- **🛠 How it's built:** the change for a developer who won't read the whole diff: the main files, how data flows through them and the technical impact, with real names. Required in every PR that changes code, config or infrastructure; docs or specs alone skip it. See below.
- **🧩 How the pieces fit:** when the PR adds a flow or changes how parts work together, even inside one module. Only small internal changes skip it. See below.
- **🔍 Details:** what a reviewer needs, not everything decided: the choice behind the approach and anything counter-intuitive.
- **✅ Testing:** what was proven, the real results and what wasn't verified, not a run log of repeat counts and every check.
- **⚠️ Worth knowing:** risks, follow-ups and breaking changes.

## How it's used

A scenario a reviewer can follow through the change while reading the diff. Open with a named, fictional person and their goal in one line, then:

- **A screen changes:** numbered steps as they click: the screen, the real button or dialog label, what they see and what the system did. End each step with where to look in the diff. When the PR has a preview, first say how to try it there: the menu path and which example data.
- **An API or extension point changes** (a declaration key, an exported function, a route, an event, an option): the scenario in plain words, who does what and what fails or is missing today. Then a minimal example as the caller writes it, and what then goes in the request or comes back.

A PR that does both gives both. At most about ten steps, fictional data only, no client names.

```markdown
### 📦 How it's used: a planner releases an order to the floor
Try it on the preview: Production → Production orders, example order PO-812 (bike frame).

1. Anna, a planner, opens PO-812 and clicks **Release**. A dialog lists the three tasks it will create. → `orders/[id]/page.tsx`
2. She confirms. The order turns *Released* and each task appears on its work center's plan. → `orders/commands/release-order.ts`
3. She drags the welding task to the second welding station on the plan; it moves there for everyone. → `plan/commands/move-task.ts`
```

## How it's built

The sections above stay plain, apart from 📦's file pointers and caller code; this one is technical, so the reader can judge the approach without opening the diff. Write it from the diff, not from memory, and name files, functions, routes, events and tables as the code does, in backticks.

- **Size:** one line: how many production files, in which modules, and what the rest are (tests, docs, generated).
- **What changed:** one bullet per flow or part, at most about six. For a flow, follow the data in order: what starts it, which function calls which, what is read, locked or written, and what comes out. For a part, what the code did and does now. End each bullet with its files.
- **Tech impact:** migrations, API or type contracts, shared code, new dependencies, transactions and locks, performance. Say what changes, then name in one go what doesn't.

About 60 to 200 words. A mechanical change across many files is one bullet with the pattern and the count. Reasons and rejected options go in 🔍 Details; a diagram goes in 🧩.

```markdown
### 🛠 How it's built: release creates the tasks in the order's own transaction
7 production files, all in `manufacturing`; the other 5 are tests.

- **Release:** `POST /api/manufacturing/orders/release` runs `releaseOrder`, which locks the order row, reads its routing steps, inserts one `manufacturing_tasks` row per step and sets the order's status, then emits `manufacturing.order.released`. → `api/orders/release/route.ts`, `commands/release-order.ts`
- **Plan board:** `usePlanTasks` refetches on that event instead of polling every 10 s. → `plan/usePlanTasks.ts`
- **Tech impact:** one migration adds the nullable `manufacturing_tasks.station_id`. Releasing now holds the order lock while tasks are inserted. No API contract, shared code or dependency changes.
```

## How the pieces fit

Zoom in through these levels, each under a bold label:

- **System:** the people and outside systems around ours, and what passes between them.
- **Modules:** the deployable parts and modules, and who calls or notifies whom.
- **Inside a module:** the main components of the module where most of the change lives.

Show only the levels that changed, for spec PRs too, and skip one that would just repeat the level above, even for a new flow. System appears only when people or outside systems change. A new flow inside one module is usually Inside a module alone.

Each level gets one or two plain sentences and one `flowchart TD` Mermaid diagram of about 12 nodes at most. Use plain labels in double quotes, adding the function, route or table name where a node or arrow is one, and label each arrow with what passes along it. When an existing flow changes, show "today" and "after" as two subgraphs.

Keep the description accurate when the PR changes.
