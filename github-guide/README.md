# GitHub Inside Out

An interactive field guide to Git and GitHub. It is unofficial and is not
affiliated with GitHub.

- **Four tracks.** Basics, Intermediate, Advanced, Expert. 34 lessons, about
  ten hours of material.
- **Four lenses.** Every core idea is explained four ways: everyday, legal
  and tax, ML research, and technical.
- **Four tools.** Every task has steps for the browser, a phone, the command
  line, and an editor with AI tools.
- **Four reading modes.** Skim, Learn, Do, Test.
- **A practice lab.** Real Git commands against a simulated repository.
  Thirteen guided labs and a free-play sandbox. The simulator covers
  three-way merges, interactive rebase with a plan editor, `.gitignore`,
  GitHub's large-file limit and push protection.
- **A living commit graph.** Every command plays out on the graph and is
  told in a sentence: what was created, which label moved, what became
  unreachable. A rebase is played one commit at a time. Any action can be
  undone, and a timeline goes back to any earlier moment.
- **Challenge mode.** Any lab can be run with the commands hidden: the goal,
  a picture of the graph to aim for, and hints when asked.
- **Incidents.** Three labs where something has already gone wrong: a leaked
  key, a force push over a teammate's commit, a merge that broke `main`.
  Recover, then decide what to tell the team.
- **A capstone project.** One small research project carried through four
  chapters, one per track, in a repository that is saved between visits:
  first commit, a pull request, a CI workflow the Workflow reader has to
  accept, a tagged release.
- **A workflow reader.** Paste a GitHub Actions workflow. It explains the
  file, flags risks with a link to the lesson that covers each one, and
  shows which jobs would run for a push, a pull request or a fork.
- **Review tools.** Sixteen drills, spaced-repetition flashcards, a
  searchable cheat sheet with risk ratings, a glossary, and progress tracking.
- **Today.** Say whether you have 10, 20 or 40 minutes and get one session:
  cards to review, practice that is owed, the next thing to read.
- **Tap a term.** Glossary terms inside a lesson open their definition in
  place.
- **Notes and a learning record.** Your own notes on any lesson, and a dated
  record of what you finished, both downloadable.
- **Adaptive defaults.** The lens rotates from lesson to lesson, steps follow
  your screen, and a finished lesson reopens in Skim. Each can be pinned.
- **Step view.** One part of a lesson per screen, with Back and Next.

## Run it

You need Python 3.9 or newer. Nothing to install.

```bash
python3 github-guide/tools/serve.py
```

Open <http://127.0.0.1:8000>. The server rebuilds when you edit a file, so a
browser refresh shows the change.

To build without serving:

```bash
python3 github-guide/tools/build.py             # writes github-guide/dist/
python3 github-guide/tools/build.py --offline   # also writes dist/offline.html, one self-contained file
```

`dist/offline.html` opens straight from disk with no server, which is handy
on a plane or for sending to someone.

## How it fits together

```
github-guide/
├── content/                 the guide itself, as data
│   ├── tracks.json          the curriculum: tracks, order, titles
│   ├── lessons/<track>/     one JSON file per lesson
│   ├── drills/<track>.json  decision drills
│   ├── labs.json            practice-lab scenarios, incidents included
│   ├── capstone.json        the capstone project, in chapters
│   └── placement.json       the "where should I start" check
├── src/                     the site that renders the data
│   ├── index.html           one page shell
│   ├── css/                 design tokens, themes, components
│   └── js/                  renderer, Git simulator, graph drawing, progress
├── tools/                   Python, standard library only
│   ├── validate.py          checks every content file against the rules
│   ├── build.py             validates, merges content, writes dist/
│   └── serve.py             local preview with rebuild on change
├── tests/                   Python and JavaScript tests
│   └── browser/             checks that drive the built site in a real browser
├── examples/                runnable code the lessons refer to
└── docs/AUTHORING.md        how to write or fix a lesson
```

Each language has one job:

| Language | Job |
|---|---|
| JSON | Holds every lesson, lab, drill and question. |
| Python | Validates the content, builds the site, serves a preview, tests contrast. |
| JavaScript | Renders lessons from the data and runs the practice lab. No framework. |
| CSS | Design tokens, light and dark themes, layout. |
| HTML | One page shell with landmarks and dialogs. |
| YAML | The GitHub Actions workflow that tests and publishes. |
| Markdown | This file and the authoring guide. |

The glossary, the cheat sheet and the flashcard deck are not written by hand.
They are assembled from the `terms` and `commands` each lesson declares, so
they cannot drift out of date.

## Change a lesson

Lessons are plain JSON. Fixing a typo is a one-line edit.

1. Create a branch.
2. Edit a file under `content/`. The rules are in
   [`docs/AUTHORING.md`](docs/AUTHORING.md).
3. Check it: `python3 github-guide/tools/validate.py`
4. Open a pull request. The workflow validates, builds and tests your change.
5. Merge. The site redeploys.

That loop is the one the guide teaches, which is the point.

## Tests

```bash
python3 -m unittest discover -s github-guide/tests -v
node --test github-guide/tests/*.test.js
```

- **Content.** Every lesson must pass the validator in strict mode.
- **Contrast.** Every text and control color pair in `tokens.css` is checked
  against WCAG 2.2 AA in all four themes.
- **Simulator.** The Git simulator's merge, rebase, interactive rebase,
  reset, stash, ignore rules and remote behavior are tested command by command.
- **Workflow reader.** The YAML parser and the workflow analyzer are tested
  rule by rule, and against every workflow example in the lessons.
- **Labs.** Each lab is replayed with its own suggested commands. A lab whose
  steps cannot be completed fails the build. The capstone is replayed twice:
  once straight through, and once with the repository saved and reopened
  before every step.
- **Planning, records, terms.** The Today planner, the learning record's
  exports and the term matcher are pure functions with their own tests.

A second set of checks opens the built site in a real browser, on a
desktop-sized and a phone-sized screen, and uses it: every lab from first
step to last, the capstone, notes, the Today page. They need Playwright with
a browser and take a few minutes, so they are run by hand and are not in CI yet. See
[`tests/browser/README.md`](tests/browser/README.md).

```bash
python3 github-guide/tools/build.py --strict --offline
node github-guide/tests/browser/run.js
```

## Publish it

The workflow in [`.github/workflows/guide.yml`](../.github/workflows/guide.yml)
runs on every push that touches the guide. It validates, builds and tests.
On `main` it also deploys to GitHub Pages.

One-time setup: in the repository, open **Settings**, then **Pages**, and
under **Build and deployment** set **Source** to **GitHub Actions**.

A Pages site for a public repository is public on the internet.

## Extras inside a Claude viewer

Opened as a Claude artifact, the guide asks its host for a few things and
shows each control only when the host really offers it. On GitHub Pages, a
local preview or the offline file, none of this exists and nothing is missing
from the lessons.

- **A tutor.** "Ask about this lesson" on every lesson, and "Why did that
  happen?" in the practice lab, which sends the last command, its output and
  the state of the simulated repository.
- **A feedback button.** "This part is unclear" on each part of a lesson
  opens the host's comment box on that part.
- **Read aloud** in a clearer voice than the browser's own.
- **Sync** of progress, notes and the learning record between your devices.
- **Downloads** that go through the host's save dialog.

The page "How this guide is built" says what each of these sends, and when.

## Accessibility

The guide is built to WCAG 2.2 AA targets:

- contrast is enforced by a test, in light, dark and high-contrast themes
- every control works from the keyboard and has a visible focus ring
- nothing depends on color alone: tracks have letters, statuses have words
- diagrams carry a text version, and what moves on the commit graph is also
  said in words; with reduced motion the graph changes without moving
- text size, spacing, contrast, motion and typeface are adjustable
- touch targets are at least 24 by 24 CSS pixels

If something gets in your way, that is a defect. Please open an issue.

## Limits

GitHub changes often. Where the interface disagrees with a lesson, trust the
interface and the linked official documentation. Legal and tax notes are
general information and are not advice for your situation.

No license has been chosen for this repository yet. Until one is added, the
default applies: others may read the code and may not reuse it. The lesson
"The non-code layer" explains how to choose.
