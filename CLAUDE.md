# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

nightshift is a Claude Code plugin (a "mod" with a hooks module) plus a command-line tool and a small service. Together they run Claude Code sessions on an always-on Linux machine, now or on a schedule, and move sessions there and back. `README.md` documents what users see.

## Commands

```
claude plugin validate .          # manifest, hooks module, and $.state keys against types/index.d.ts (a missing-icon warning is expected)
claude plugin test .              # tests/mod.test.tsx; takes a few seconds and has no filter for a single test
tests/run.sh                      # all Python tests in parallel (JOBS=4); Linux only
python3 -m unittest tests.test_server.Service.test_stop     # one Python test, from the repository root

claude --plugin-dir .             # try the plugin with your own machine
NIGHTSHIFT_HOST=homelab NIGHTSHIFT_SSH=$PWD/tests/demo_ssh.py claude --plugin-dir .     # with a pretend, read-only host
```

- On macOS `tests/run.sh` stops with `xargs: command line cannot be assembled, too long`. `python3 -m unittest tests.test_server tests.test_move` works there, but skips all but the `Phrases` tests: `Service` needs `systemd-analyze`, and `Move` needs unprivileged user namespaces (`unshare -Urm`). Say so when a change to `server/` or `bin/` could not be tested.
- `tests/run.sh` finds tests by regex in the two modules it names. A new test file has to be added there.
- `tsconfig.json` extends `.claude-plugin/types/tsconfig.json`, which is git-ignored and written by Claude Code when it loads the plugin through `--plugin-dir`. `tsc --noEmit -p .` works only after that, and reports two errors about `tool.run` in `register.tsx` that come from the generated MCP tool types.
- The service on a real host is a copy. Changes to `server/` take effect after `bin/nightshift setup HOST` (or `/ns setup HOST`), which also restarts it.

## Architecture

```
your computer                                   the machine that stays on
Claude Code ── hooks/ ── bin/nightshift ──ssh── server/nightshift.py ── claude --bg
```

There are three programs in two languages, joined by JSON:

- **`server/nightshift.py`** (service): `serve` runs a loop of `watch` → `schedule` → `housekeeping` and answers requests on a Unix socket; `call` forwards one JSON line from stdin to that socket. `OPS` lists the requests. State is `~/.nightshift/state.json` (`tasks` are schedules, `runs` are sessions). Claude Code's supervisor hosts the sessions, so the service can restart without ending them (`KillMode=process`).
- **`bin/nightshift`** (command-line tool): everything that goes over ssh. Simple requests go through `api()`. `move`, `back`, `setup` and `run --here` also run bash scripts on the host, kept as strings in the file (`SNAPSHOT`, `PREPARE`, `RECEIVE`, `CHECK`, `INSTALL`).
- **`hooks/`** (plugin): never talks to the host itself. `desk.ts` calls the tool in three ways: `ask()` for one request (`--json api`, body on stdin), `work()` for long jobs that stream progress, `takeOver()` to hand over the terminal.

### Contracts between the parts

- Service replies are `{"ok": …}` or `{"error": text, "kind"?: …}`. With `--json`, the tool prints one object per line: `{"say"}` for steps, then `{"done"}` or `{"error", "kind"}`. The plugin acts on `kind`: `setup` shows the first-run screen, `empty` means there is no conversation to move, anything else while polling counts as offline.
- `Run` and `Task` in `types/index.d.ts` mirror the dictionaries the service builds. Nothing checks that they agree.
- What the user gives no name is named by `name_for()` in the service: a short `claude -p` with Haiku, or the first words if that fails. The form asks for the same name while the person writes (`suggestName()`, request `name`) and stops once they write one themselves. A move passes the conversation's title as `about`, because its prompt says nothing. A name must be there before the start, since it goes into the briefing and, for a schedule, is its key.
- `op_state` sends a selection (`worth_showing()`): everything active or waiting, the last 8 runs of each schedule, and the last 40 others.
- `receipt()` in `hooks/pane.tsx` picks lines of the tool's output by how they begin (`Not copied`, `No files`, `The copy there`, `The remote's`). Rewording those messages in `bin/nightshift` drops them from what the user sees after a move.
- The time phrases are parsed only by `expression()` in the service, but are described in `HELP` there, in the tool's docstring, in `TOOLS` in `register.tsx` and in the README.
- The service depends on the wording of Claude Code's output (`backgrounded · <8 hex digits>`, `not trusted`, `No job` or `No session`) and on `claude agents --json --all`. `tests/fake_claude.py` imitates these, so change both together.

### What a report means: `state` and `level`

`state` is what Claude Code says about a session. `level` is what it means for the user (`nothing`, `fyi`, `action`), and is what the band, the inbox and the notifications go by. A session chooses its level with a `<nightshift level=…>` tag at the very end of its report. `LEVELS` in the service asks for it, `outcome()` reads and hides it, and `meaning()` decides when there is none: a report without a tag is `fyi`, a real question is `action`.

- Claude Code also reports `blocked` for a finished session whose report leaves something open. If there is a tag, the service counts it as `done`; otherwise such a session would look like it waits forever.
- A session whose process is gone can stay `blocked` in `claude agents` for good, and `claude stop` fails for it. `is_alive()` tells these apart by their missing `pid`.
- An `action` is open until `closed` is set, by the user (`dismiss`) or by a newer finished run of the same schedule. A schedule stops a waiting run and starts the next (`in_the_way()`); only a working one makes it skip. Skips and failed starts are kept in the task's `misses` and shown through `history()`.
- When the wording of `LEVELS` changes, try it on real reports with `claude -p`, also with a small model: they tend to turn finished results into questions.
- "Seen" is known per computer, not on the host: `seenAt` in `$.store`.

### Made to grow

- **More hosts:** the tool's config is `{"default", "hosts": {name: {"ssh"}}}`, though only the default is used. In the pane the host's name stands beside the tabs, where a choice between hosts would go.
- **Models:** `model` is any provider's id, not one of a list. The form offers `MODELS` and whatever the task has.
- **Limits:** `limits` is an object. A new kind goes into `LIMITS` in the service, `Limits` in the types and a flag of the tool. The service refuses kinds it does not know, so that a limit is never silently dropped by an older host.
- **Stored state:** `upgrade()` brings an older `state.json` up to date when the service starts.

### In the pane

An `Input` keeps what was typed until it is drawn with another `value`. That is how a suggested name gets into its field (`first` in `Draft`) without a new key, which would lose the cursor.

Claude Code keeps the cursor where the person moved it, by the element's key. So `go()` takes the key to start on, and a row that can be in several lists has the tab in its key (`rowKey()`). A key that nothing in the pane listens to goes to the prompt and takes the cursor along.

### How the plugin keeps up

`tick()` runs every 5 seconds in every open Claude Code window. Windows compete for a versioned `polled` key in `$.store`; the winner asks the host, stores the answer under `desk-2` (`KEPT`; raise the number when `Desk` changes), and the others `adopt()` it. Only the winner sends the desktop notification. The service hashes its state into `rev` and answers `same: true` when nothing changed, so a field that changes on every request would defeat this: keep such fields out of `op_state`'s body.

Times in `Run` and `Task` are seconds on the host's clock; `$.clock.now()` is milliseconds on this computer's. Compare them through `hostNow()` or `desk.skew`.

`$.state` is reached only through the getters and setters in `hooks/state.ts`, because Claude Code attributes reads and writes to the file that declares the atom. A new key also goes into `PluginState` in `types/index.d.ts`. When the type of a stored value changes, raise its `shape` (`'draft-2'`), or a reload meets the old value.

### Moving projects

`snapshot()` commits the working tree with a temporary index, so the user's branch, index and files are never touched. The host's copy keeps nightshift's bookkeeping in `refs/nightshift/` (`in/`, `last/`, `out/<run>`, `backup/<date>`) and is marked with `git config nightshift.copy true`. `RECEIVE` compares the copy with `last/` to see whether work was done there, and backs it up before overwriting. Projects keep the same absolute path on both machines, because the conversation refers to it.

## Rules to keep

- `bin/nightshift` and `server/nightshift.py` are single files that use only the standard library and run on Python 3.9 (CI tests 3.9 and 3.14). The tool also has to run on macOS.
- These are promises in the README: `bypassPermissions` is refused, the folder trust question is never answered for the user, credentials are not copied, secrets in a git remote's address are stripped, a repository nightshift did not make is not overwritten without `--replace`, and notifications leave out Claude's report unless `send_report` is set.
- Errors meant for the user are raised as `Problem` (Python service and `desk.ts`) or through `die()` (tool), in plain sentences that say what to do next.
