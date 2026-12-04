---
name: should-have-known
description: Handle a correction about something you (or an earlier agent) should already have known — verify the user's claim against evidence, fix the reply or step it spoiled, then find why the fact didn't reach you and put it, or the route to it, where the next agent in that situation will read it (code, the skill that caused it, the repo's agent docs, the user's global instructions; memory last, because it stays on one machine). Use when invoked as "/should-have-known", or when the user says "don't you remember", "I told you before", "we already decided this", "again?", "you should know this", or answers a question you asked with a fact they consider settled.
---

# should-have-known

The user just told you something you were expected to know. Two failures own this moment:

- **Taking the claim on faith.** The user can misremember too. A rule written from a wrong claim
  misleads every later agent.
- **Fixing only this reply.** You apologise, the next agent asks the same thing, and the user
  pays again. The correction is evidence that a fact isn't reaching agents; fix the delivery.

Be brief with the user throughout: no long apology, no argument.

## 1. Verify the claim

Check the system first, then what's written down, before you believe either party's memory:

- **The system itself:** config, installed version, running process, settings, CI and release
  history, the API.
- **Written sources:** the repo's agent docs and the docs they link to, specs, `git log` and
  PRs, memory files, the user's global instructions, earlier transcripts.

Note what you found and where. Then:

- **The claim is wrong or outdated:** say so in one or two lines with the evidence. If a stale
  doc gave the user that belief, fixing the doc is the durable fix: do step 5 for it, then
  stop.
- **The claim is right:** continue.
- **You can't tell:** say what you checked and ask one question. Don't write a rule you can't
  back up.

## 2. Fix what it spoiled, now

Redo the step, withdraw the question, or rewrite the instruction you gave. That includes
updating or resolving a pending ask or status. The user shouldn't have to say it twice in this
session either.

## 3. Find why you didn't know

Pick exactly one:

- **Not written anywhere.** Write it.
- **Written, but not loaded.** The fact existed, but not where this agent looks: a doc nothing
  in the agent-doc chain links to, memory on another machine or in another project's memory
  directory, a page the skill never opens. Fix the route. Don't add a second copy.
- **Loaded, but lost.** The fact was in context and was buried, worded too weakly, or
  contradicted by another instruction. Reword it, move it up, or remove the conflict.
- **Produced by a procedure.** A skill, template or script told you to do or ask this. Fix that
  procedure; a note elsewhere won't stop it.

## 4. Choose the home by reach

Ask who hits this next, on which machine, and in which repo. Take the first option that reaches
them:

1. **Make the question unnecessary.** Change a default, add a check, or have a command report
   the fact (e.g. a status command that prints the installed version).
2. **The procedure that caused it.** The skill or template.
3. **The repo's agent docs**, `AGENTS.md` or a doc it routes to: facts about that project or
   tool, including how it behaves on the user's machines. Put it in the section agents act
   from (how to work, ship or release), not only in a feature description.
4. **The user's global instructions**: only rules that hold in nearly every repo (how the user
   likes to work, auth, merging). A fact about one tool doesn't belong there, even when it is
   about the user's machine; it clutters every session for the sake of one repo. If the file
   says it is generated (a header like "written by …"), edit its source and ship that.
5. **Memory**: only for facts that live nowhere else and matter only on this machine. Memory is
   per machine and often per project, so an agent on another machine or in another repo never
   sees it. Never make it the only home for a fact another machine needs.

Give the fact one home and link to it from elsewhere; copies drift. Write it short: the fact,
why it matters, and a date if it describes a machine or a person. Don't start a lessons
catalog; put the rule in the doc where the work happens.

If the same fact is needed in many repos, it's a fleet change: hand it to the user's process for
that (`systematize`, or the repo's equivalent) instead of editing repos one by one.

## 5. Ship it

- **A repo, including dotfiles or an instruction-source repo:** make a branch and open a PR
  through that repo's delivery flow (`deliver` when it has one). Follow the repo's commit and
  version rules.
- **Memory:** write it directly, update the existing entry instead of adding a duplicate, and
  add it to the index.

Prove it lands. Starting from the entry point of the situation where the slip happened (the
agent-doc chain on that machine, in that repo, or the skill), confirm the fact or a link to it
is reachable. For a generated global file, confirm the source renders it.

## 6. Report

Two or three lines:

- **Verdict:** you were right or wrong, and the evidence.
- **Fix:** what changed now, and where the durable fix lives (link or PR).
- **Left:** anything the user still has to do. Put that in an ask if the session uses asks.

## Example

An agent on a remote box asks the user to update an app on their laptop before removing a
plugin. The user replies: "the laptop auto-updates it, don't you remember?"

1. **Verify:** the laptop's update log shows it installed the latest release with no one
   clicking. The app's repo docs describe the updater, but only as a feature.
2. **Fix now:** drop the update step and ask only for the plugin removal.
3. **Why:** loaded, but lost. The agent was told to read that doc, but the section it acts from
   (how releases ship) never said "desktops update themselves; don't write a manual step".
4. **Home:** the app repo's shipping section. Not the global instructions: the fact is about
   one tool, so only sessions in that repo need it.
5. **Ship:** a PR to the app repo adding that line.
