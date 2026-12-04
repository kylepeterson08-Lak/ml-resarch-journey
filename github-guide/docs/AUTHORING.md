# Writing content for the guide

Every lesson is one JSON file. The site renders it, the validator checks it,
and the build merges all of them into a single data file. You never touch
HTML to add or fix a lesson.

```
content/tracks.json                    the curriculum: tracks, lesson order, titles
content/lessons/<track>/<id>.json      one lesson per file
content/drills/<track>.json            decision drills for a track
content/labs.json                      practice-lab scenarios
content/placement.json                 the "where should I start" check
```

Check your work before committing:

```bash
python3 github-guide/tools/validate.py            # everything
python3 github-guide/tools/validate.py --only basics
```

Zero errors is required. Warnings are a human's call.

The reference lesson is
`content/lessons/intermediate/intermediate-merge-conflicts.json`. When this
document is unclear, copy what that file does.

## Voice

- Second person, present tense, active voice. Short sentences.
- Define a term the first time it appears. Then use the same word every time.
- Say what a thing does before saying what it is called.
- No emoji. No exclamation marks. No "simply", "just", "easy" or "obviously".
- Avoid em-dash asides, "not X but Y" constructions and scare quotes.
- US English. Straight quotes.
- Use realistic names: `main`, `feature/add-eval`, `train.py`, `config.yaml`.
- Never invent a UI label, a command flag or a URL. If you are not sure a
  button is called that, describe where it is instead.
- GitHub changes weekly. Avoid prices, quotas and plan limits. When a feature
  depends on the plan, say "availability depends on your plan" and link the
  docs.

## Inline markup

Text fields accept a small subset. Nothing else is rendered.

| Write | Get |
|---|---|
| `**bold**` | bold, used for UI labels and key terms |
| `*italic*` | emphasis |
| `` `code` `` | commands, file names, branch names |
| `[label](https://…)` | external link, https only |
| `[label](#lesson-id)` | internal link to a lesson, lab or drill id |
| `{{Ctrl}}` | a keyboard key |

No raw HTML. Wrap literal angle brackets in backticks: `` `<file>` ``.

## Lesson fields

| Field | Rule |
|---|---|
| `id` | Same as the file name. Starts with the track id. |
| `track` | `basics`, `intermediate`, `advanced` or `expert`. |
| `title` | Must match `lessonTitles` in `tracks.json` exactly. |
| `minutes` | Honest estimate, 3 to 45. |
| `summary` | The one takeaway, 60 to 340 characters. |
| `outcomes` | 3 to 6 things the reader can do afterward. Start with a verb. |
| `prereqs` | Optional. Lesson ids that come earlier. |
| `lenses` | Exactly four keys, 35 to 135 words each. See below. |
| `sections` | 2 to 7. Each has a `heading` and `blocks`. |
| `howto` | 1 to 3 tasks, each with steps for all four tools. |
| `pitfalls` | 2 to 6 `{trap, fix}` pairs. |
| `lab` | Optional. An id from `labs.json`. |
| `moreLabs` | Optional. More lab ids, shown after the main one. |
| `quiz` | 3 to 6 questions. |
| `mission` | `title`, optional `where`, and 3 to 7 `steps`. |
| `terms` | 3 to 8 `{term, def}` pairs. These build the glossary and flashcards. |
| `commands` | 2 to 10 entries. These build the cheat sheet. |
| `links` | 2 to 6 official references. |

Target length is 800 to 1,400 words of body text. Basics lessons can run
shorter. Depth beats length: one worked example is worth three paragraphs.

### The four lenses

Each lens explains the lesson's core idea again, for a different way of
thinking. They are alternatives, so each must stand alone.

- `everyday` uses household or office life. Save points, photocopies, shared
  documents, a filing cabinet.
- `legal` uses legal and tax practice. Redlines and blacklines, document
  management versions, Bates numbering, chain of custody, audit trails,
  workpapers and tick marks, review notes and sign-offs, engagement files,
  amended returns, closing binders, legal holds, records retention,
  segregation of duties. Get the professional concept right. Never give
  legal or tax advice.
- `ml` uses a research workflow. Experiment branches, config files,
  notebooks, datasets, checkpoints, seeds, baselines, ablations, papers.
- `technical` states the mechanism precisely in Git and GitHub terms.

### Blocks

Use a mix. Every lesson needs at least one visual block (`graph`, `flow`,
`compare` or `table`), at least one `reveal`, and at least one `callout`.

```jsonc
{"type": "p", "text": "A paragraph."}
{"type": "list", "items": ["One", "Two"], "ordered": false}
{"type": "code", "lang": "bash", "code": "git status", "caption": "optional", "file": "optional-name.yml"}
{"type": "callout", "kind": "tip", "title": "optional", "text": "…"}
{"type": "table", "head": ["A", "B"], "rows": [["1", "2"]], "caption": "optional"}
{"type": "compare", "items": [{"title": "Merge", "points": ["…", "…"]}, {"title": "Rebase", "points": ["…", "…"]}]}
{"type": "flow", "steps": [{"label": "Working tree"}, {"label": "Staging area", "via": "git add", "note": "optional"}]}
{"type": "graph", "caption": "…", "commits": [{"id": "A"}, {"id": "B", "parents": ["A"]}], "branches": {"main": "B"}, "head": "main"}
{"type": "reveal", "prompt": "Predict: …?", "answer": "…"}
```

- `code` languages: `bash`, `yaml`, `json`, `python`, `diff`, `text`,
  `gitignore`, `markdown`, `toml`, `ini`, `conflict`, `graphql`, `dockerfile`.
  Newlines are `\n`. No trailing newline.
- `callout` kinds: `tip`, `note`, `warn`, `danger`, `law` (legal, tax or
  compliance angle) and `a11y` (accessibility angle).
- `flow`: `via` labels the arrow leading into that step.
- `graph`: list commits oldest first. Each parent must already be listed.
  Optional `msg` per commit, `tags`, `highlight` (commit ids to emphasize),
  and `ghost: true` on a commit that is no longer reachable. `head` is a
  branch name, or a commit id for a detached HEAD. A ghost commit is drawn
  dashed, and any graph that has one gets a line under it saying what the
  dashes mean, so the caption does not have to.
- `reveal`: a predict-then-check prompt. Ask something the reader can reason
  out, then explain the answer.

### How-to tasks

Each task needs `browser`, `phone`, `cli` and `editor`, each a list of 1 to 9
concrete steps.

- `browser`: github.com on a computer. Bold the exact UI labels.
- `phone`: the GitHub Mobile app where it supports the action. Where it does
  not, say so plainly and give the mobile-browser path or the best
  alternative. Be conservative about what the app can do.
- `cli`: `git` and `gh` commands in backticks, one action per step.
- `editor`: VS Code's Source Control view, the GitHub Pull Requests
  extension, Codespaces or github.dev. Where a coding agent can do the task,
  say what to ask for and what to verify afterward.

If a tool cannot do the task, write one step that says so and names the
alternative. Do not pad.

### Quiz

Four choices is the norm. Distractors must be plausible mistakes a learner
would actually make. `answer` is the zero-based index. `why` explains the
right answer and why the tempting wrong one is wrong. Vary the position of
the correct answer.

### Commands

```json
{"cmd": "git merge --abort", "does": "Cancels a merge in progress.", "kind": "git", "risk": "safe"}
```

- `kind`: `git`, `gh`, `shell`, `key` (keyboard shortcut on github.com),
  `search` (a search qualifier) or `web` (a URL pattern).
- `risk`: `safe` (read-only or trivially undone), `caution` (changes local
  history or needs care), `danger` (can destroy work or rewrite shared
  history).

### Links

Official sources only: `docs.github.com`, `git-scm.com`, `cli.github.com`,
`code.visualstudio.com` and the other hosts listed in `tools/validate.py`.
Prefer a stable section page over a deep link you are unsure of.

### Terms the reader can tap

Every `term` a lesson defines becomes tappable wherever it turns up in the
prose of any lesson: the first use in each part gets a dotted underline and
opens the definition in place. You do not mark anything up. Three things are
worth knowing when you write:

- **Bold text is never made tappable.** Bold marks a GitHub button or tab, or
  a word you are introducing. Put a term in plain text where you want it
  tappable.
- **Code, links, headings, tables and the quiz are left alone.**
- **Words with an everyday sense are restricted.** Terms such as "step",
  "team" and "review" are tappable only in the lesson that defines them, so
  the ordinary sense elsewhere is not mistaken for the term. The lists
  `EVERYDAY`, `CORE` and `SINGULAR_ONLY` in `src/js/terms.js` hold these
  choices, and a test fails if a listed word stops being a glossary term. If
  you add a term that is also a common word, add it to `EVERYDAY`.

## Drills

A drill is a short incident with decision points. File:
`content/drills/<track>.json`, a JSON array.

```jsonc
{
  "id": "drill-leaked-secret",
  "track": "advanced",
  "title": "You pushed an API key to a public repository",
  "minutes": 5,
  "situation": "Set the scene in 2 to 4 sentences. Make it specific.",
  "steps": [
    {
      "prompt": "What do you do first?",
      "choices": [
        {"text": "…", "verdict": "best", "feedback": "Why this is right."},
        {"text": "…", "verdict": "ok", "feedback": "Works, with a cost."},
        {"text": "…", "verdict": "bad", "feedback": "What goes wrong."}
      ]
    }
  ],
  "debrief": "The principle to carry away.",
  "lesson": "advanced-security-features"
}
```

Each step has 2 to 4 choices and exactly one `best`. A drill has 2 to 5 steps.

## Labs

Labs run in the practice terminal. Each step has a `goal`, a `say`
explanation, `suggest` (commands that complete the step, shown as tap
targets), a `check` the simulator evaluates, and optional `hint` and `after`.
The test suite replays every lab's suggested commands and fails if any check
does not pass, so a lab cannot ship broken. See `tests/gitsim.test.js`.

Three more step fields:

- `before`: commands run silently when the step begins. Use it for events
  the learner does not cause, such as a teammate pushing.
- `plan`: for a step finished in the interactive-rebase plan editor. Either
  `"default"` (start the plan as Git arranged it) or a list such as
  `[{"pick": "Add eval"}, {"fixup": "wip"}, {"reword": "Add docs", "message": "Document the API"}, {"drop": "debug"}]`.
  Each value is the start of a commit subject. The editor offers the plan as
  a one-tap fill, and the tests apply it.
- A step with a `plan` may leave `suggest` empty.

Setup lines that start with `!` are stage directions, never shown to the
learner: `!origin` creates the remote, `!teammate` pushes a commit to it,
`!bigfile path=... size=150` creates a file of a stated size in megabytes,
and `!pushprotection` makes the simulated GitHub refuse a push that adds a
token (`!pushprotection off` undoes it). The only token format it knows is
`trk_...`, from a provider that does not exist, so nothing in the repository
can be mistaken for a real secret. Use that format for example keys.

The `check` vocabulary is the list `LAB_CHECKS` in `tools/validate.py`. Each
name is implemented in `evaluate()` in `src/js/gitsim.js`. `tagAnnotated`
asks for an annotated tag where `tagExists` accepts any. Two checks reach
outside the repository's commits: `tagPushed` (a tag is on the simulated
GitHub side) and `workflowClean: {"path": ".github/workflows/ci.yml"}` (the
file parses and the Workflow reader raises no error and no warning; add
`"warnings": true` to let warnings pass). A step with `workflowClean` shows
the reader's findings in the step panel as the learner edits.

### Decision steps

A step can be a decision instead of commands. It has `goal`, `say` (the
question) and `decide`, a list of two to four choices, each with `text`,
`verdict` (`best`, `ok` or `bad`) and `feedback`. Exactly one choice is
`best`. Picking it moves the lab on and its feedback stays on screen as the
"Done" note. The other choices explain themselves and ask again. A decision
changes nothing in the repository, so it needs no `check`.

```json
{
  "goal": "Decide what to do first",
  "say": "A key was pushed by mistake. What is the first move?",
  "decide": [
    { "text": "Revoke the key", "verdict": "best", "feedback": "A revoked key is worthless to whoever copied it." },
    { "text": "Delete the file and push", "verdict": "bad", "feedback": "The key is still in history and still valid." }
  ]
}
```

### Incidents

An incident is a lab with `"kind": "incident"`. Something has already gone
wrong when it opens, or goes wrong in the first step. It names the lesson
that covers it in `"lesson"` (an incident belongs to no single lesson's
flow), and its last step is a decision about what to tell the team. The
labs page lists incidents in their own section.

### What the learner sees that you do not write

- **What Git just did.** After every command the lab says what changed, in
  sentences built from the repository itself: a new commit, a label that
  moved and in which direction, commits that became unreachable. You do not
  write these. Use `after` for the meaning, not for the mechanics.
- **Undo and the timeline.** Any action can be taken back, so a step never
  needs to warn that a command cannot be undone here.
- **Challenge mode.** Any guided lab can be run with the commands hidden.
  The learner sees the `goal`, a picture of the graph to aim for (drawn by
  replaying your `suggest` commands), and three hints on request: your
  `say`, then your `hint`, then the commands. So write the `goal` so that it
  states an outcome and does not give the command away, and keep the command
  itself out of the first sentence of `say` where you can.

## The capstone

`content/capstone.json` is one project in chapters:

```json
{
  "title": "...", "intro": "...", "outro": "...",
  "setup": ["git init"],
  "chapters": [
    { "id": "capstone-basics", "track": "basics", "title": "...", "minutes": 12,
      "intro": "...", "steps": [ ... ], "outro": "..." }
  ]
}
```

Steps are written exactly as lab steps are, decisions included. The
difference is that every chapter continues in the repository the one before
it left: `setup` runs once. The page saves that repository on the learner's
device after every action, and "Start here" on a chapter rebuilds it by
replaying the earlier chapters' `suggest` commands. Two tests guard this:
one replays the whole project in one run, the other saves and restores the
repository before every step. A chapter's `outro` is shown when its last
step is done, and the next chapter's `intro` above its first step.
