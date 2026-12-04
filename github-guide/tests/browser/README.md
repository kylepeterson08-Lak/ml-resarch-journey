# Browser checks

The unit tests in the folder above run in milliseconds and in CI. These
checks are slower and closer to a person: they open the built guide in a real
browser, on a desktop-sized and a phone-sized screen, and use it.

They are not part of CI yet. Run them before a change to the page code goes
out.

## Run them

```bash
python3 github-guide/tools/build.py --strict --offline
node github-guide/tests/browser/run.js
```

`run.js` serves `github-guide/dist/` on a spare local port, runs every suite
against it, and prints one line per suite and a total. It exits with 1 if
anything fails.

```bash
node github-guide/tests/browser/run.js lab notes   # only suites whose name contains a word
node github-guide/tests/browser/run.js --verbose   # also print the checks that pass
SHOTS=/some/folder node github-guide/tests/browser/run.js   # where screenshots go
```

A full run takes a few minutes: about three on the machine these were written on.

## What they need

[Playwright](https://playwright.dev) with Chromium, reachable as
`require('playwright')`:

```bash
npm install --no-save playwright
npx playwright install chromium
```

Nothing else is installed and nothing is added to the repository's
dependencies: the guide itself has none.

## The suites

| File | What it uses the guide for |
| --- | --- |
| `01-core.js` | Reading a lesson in every mode, every guided lab from first step to last, drills, flashcards, search, settings, the hosted extras against a stand-in host, the single-file build |
| `02-reading.js` | The rebase plan editor, ignore rules, adaptive defaults, Step view, the Workflow reader |
| `03-lab.js` | The living commit graph, narration, Undo, the timeline, decision steps, challenge mode, the tutor, reduced motion |
| `04-capstone.js` | The capstone page: saving, resuming, starting at a chapter, starting over |
| `05-reader-and-feedback.js` | The Workflow reader inside a lab step, the feedback button |
| `06-notes.js` | Notes, the notes page, the learning record, both downloads |
| `07-today.js` | The Today page for a new learner and a learner mid-track |
| `08-terms.js` | Tappable glossary terms in lessons |
| `routes.js` | Every route draws on both screen sizes with no error and no sideways scroll |

## How they are written

Each suite is a plain script that prints `PASS` or `FAIL` for every check and
ends with a line such as `44 of 44 checks passed`. A suite reads three
settings from the environment, which `run.js` sets: `BASE` (the address of
`index.html`), `DIST` (the built site on disk) and `SHOTS` (a folder for
screenshots).

Three conventions keep them honest:

- **The app is used as a person would use it.** A check clicks, types and
  reads the page. Where a check must set up state, it goes through the app
  (`GG.store`), not around it by editing storage.
- **Features that need a host are tested against a stand-in.** The tutor,
  read-aloud, account sync, comments and downloads appear only inside a host
  that offers them. A suite defines a small `window.claude` before the page
  loads and checks what the guide asks of it. That proves the guide's side of
  the conversation, not the host's.
- **Stand-in content is added in the browser, never to the repository.**
  Suites that need a lab with a decision, or a short capstone, add it to the
  content as the page loads it.
