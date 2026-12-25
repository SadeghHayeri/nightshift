# 🌙 Nightshift

### Close your laptop. Claude keeps working.

Move your current Claude Code session to your own server with one command. Keep the conversation, the branch and the uncommitted changes. Pick it up tomorrow.

**Self-hosted · Open source · Works over SSH** &nbsp; [![tests](https://github.com/SadeghHayeri/nightshift/actions/workflows/ci.yml/badge.svg)](https://github.com/SadeghHayeri/nightshift/actions/workflows/ci.yml)

![A session is moved to a Raspberry Pi with /ns move, the laptop is closed, a message says that the work is finished, and /ns back brings it home on a new branch](docs/demo.gif)

## Three commands to remember

```
/ns move finish the refactor and run the tests
```

Moves this conversation and your uncommitted changes to your server, and Claude goes on there. Now you can close the lid.

```
/ns
```

Shows what is running, what has finished and what needs you. You can also follow the session in the Claude app on your phone, or get a [message](#when-claude-code-is-closed) when it is done.

```
/ns back api-1a2b
```

Brings the session and its work back, on a new branch. Your own files stay as you left them.

## Install

```
/plugin install nightshift --marketplace SadeghHayeri/nightshift
```

Then type `/ns` and enter your server, as you would for `ssh`. Nightshift checks it, tells you what is missing, and installs one small service in your home folder there. It needs no root. If Claude is not signed in there yet, type `/ns login`.

Already have a Raspberry Pi, a home server or a Linux VPS? You are most of the way there:

| On your computer | On the server |
| --- | --- |
| macOS or Linux | Linux with systemd |
| Claude Code with plugin support for panes (built and tested with 2.1.358) | [Claude Code](https://claude.com/claude-code), which needs 4 GB of memory and a 64-bit system |
| Python 3.9 or newer, and git | Python 3.9 or newer, and git |
| `ssh` that reaches the server without asking for a password | |

Before you start: sessions run there unattended, as your user. If that user can run `sudo` without a password, so can Claude. See [Security](#security).

The first session in a folder waits until you trust that folder on the server, just like Claude Code asks on your own computer. `/ns` shows it under "Needs you". Open it there and press `t` to answer the question.

## What moves, and what stays

| Goes along | Stays on your computer |
| --- | --- |
| the whole conversation | your own copy of the project, untouched |
| the project with its commits and its current branch | files that git ignores, such as `.env` or `node_modules` |
| your uncommitted changes, new files included | MCP servers, plugins and settings |
| what you want done next | background commands that are still running |

- The project gets the same path on the server, so that the paths in the conversation stay right. If that path cannot be created there, Nightshift prints the one command that allows it.
- Ignored files that look like secrets are named after the move. `nightshift move --with .env` brings one along.
- A move makes a copy. If you type on in the old session, the two drift apart.
- `/ns back` works once the session has finished or you have stopped it.

## Why not just use SSH and tmux?

If you start every session on the server, tmux may be all you need. Nightshift is for the session that is already running on your laptop, with an hour of context and changes you have not committed.

| | SSH and tmux | Nightshift |
| --- | --- | --- |
| Start on the server, and disconnect | yes | yes |
| Take over a session from your laptop | copy the conversation, the commits and the changes yourself | `/ns move` |
| Bring the work home | commit and push there, pull here | `/ns back`, on a new branch |
| Know that it finished, or has a question | look | a message, and a line above your prompt |
| Repeat a job | write a cron job | say when, in plain words |

Underneath, it is as plain as tmux: SSH, git, a systemd user unit, and Claude Code's own background sessions.

## And what Claude Code has itself?

Remote Control lets you leave your desk. Nightshift lets you turn off your laptop.

| | [Remote Control](https://code.claude.com/docs/en/remote-control) | [Cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web) and [`/schedule`](https://code.claude.com/docs/en/routines) | [Claude Desktop over SSH](https://code.claude.com/docs/en/desktop-ssh) | Nightshift |
| --- | --- | --- | --- | --- |
| Claude runs on | the computer where you started it | Anthropic's cloud, or your organization's | your server | your server |
| Goes on while your laptop sleeps | no, unless it runs on another computer | yes | yes, but can stop when its sign-in expires | yes |
| Takes over a session from your terminal | it stays where it is | no | no | yes |
| Runs on a schedule | no | yes, once an hour at most | no | yes, as often as you like |

If you have no server, use the cloud: Claude Desktop can also continue a session there, with a summary of the conversation. If your laptop stays awake, use Remote Control. Nightshift uses it too: its sessions have it switched on, which is how they reach your phone.

<sub>From the Claude Code documentation, December 2026.</sub>

## Give it the night shift

A server that is always on can do more than finish what you started. Tell Claude what you want, with "on the server":

> On the server, every day at 8:00: go through the new Sentry issues of this project. Skip those that are fixed or have a pull request. For each of the others, find the cause, write a test that fails, fix it, and open a pull request.

> On the server, every Monday at 6:00: check everything we run against new CVEs, from the packages on our servers to the Docker images and lockfiles. Report only what reaches us, worst first, with the command that fixes it.

> On the server: write a collector that saves the BTC and ETH order books every minute, and keep it running. Then every hour, compare what came in with the past 30 days, and tell me when something is out of the ordinary.

A job that repeats is shown its previous report, and finds the files the last run left. So it can tell you what changed, and when nothing did, you hear nothing.

![The inbox: what needs you, what is new, what is working, what is next](docs/list.png)

<details>
<summary><b>More jobs to give it</b></summary>

> Every weekday at 5:00, update one outdated dependency. Read its changelog, adapt our code, and open a pull request if the tests pass.

> Every Sunday at 3:00, read the week's slow query log. Reproduce the five worst queries on the replica, try indexes there, and open a pull request with those that help, with the timings before and after.

> Tonight at 23:00, run the test suite 50 times, and fix every test that does not pass each time.

> Every hour, read the errors in the production log since your last report. Tell me about any kind you have not seen before, and the commit that most likely caused it.

> On the first of every month, compare our AWS bill with last month's, and explain every service that grew by more than 10%.

> Every weekday at 7:00, read the changelogs of the APIs we depend on. Tell me what is going to break us, and when.

> Download five years of hourly prices for the symbols in `symbols.txt`, backtest the strategies in `strategies/`, and write up which of them still hold after fees.

</details>

### What a job needs

A job uses what is on the server, not what is on your computer. Set it up there once. For the Sentry job:

```
ssh raspberrypi
gh auth login                       # to pull, and to open pull requests
claude mcp add --scope user --transport http sentry https://mcp.sentry.dev/mcp
claude mcp login sentry
```

- **You merge.** In the permission mode `auto`, Claude can push a branch and open a pull request. Merging one that nobody approved and deploying to production are [blocked by default](https://code.claude.com/docs/en/permission-modes).
- **Let it read, not write,** where reading is enough: a replica instead of the database, a read-only key for the cloud.
- **Write down the house rules.** `nightshift notes` edits what every session is told about the server, for example "this is also the home router: never restart the network".
- **Mind your plan.** Every run is a session and counts towards its usage. For a job that runs every hour, name a small model, and leave the steady work to a script, like the collector above.

## All commands

| Type | To |
| --- | --- |
| `/ns` | open the inbox: what needs you, what is new, what is running |
| `/ns move` | move this session there, with its project |
| `/ns move get the tests green` | the same, and say what comes next |
| `/ns back api-1a2b` | bring a session and its work back |
| `/ns fix the new Sentry issues` | fill in a new task: its name, when, in which project, with which model |
| `/ns run audit this machine` | start it right away, without a project |
| `/ns api-1a2b` | read one session, reply to it, stop it |
| `/ns open api-1a2b` | open the live session in this terminal (Ctrl+Z returns) |
| `/ns schedules` | see how every schedule is doing; run, change, pause or archive it |
| `/ns tasks` | see what ran once |

When you just ask Claude, it has tools to start, schedule, read and steer tasks, and to move the session. They go through Claude Code's normal permission questions.

The form suggests a short name for what you wrote, such as `sentry-fixes`, and you can change it before you start the task. A task you don't name gets one the same way, and a session you move is named after its conversation. `nightshift rename` gives a session another name later.

### Schedule a task

![The schedules, with how their latest runs went](docs/schedules.png)

Say when in plain words: `in 2 hours`, `tomorrow 9:00`, `every day at 9:00`, `sundays 11:17`, `weekdays 18:00`, `every 6 hours`, `monthly`, `2027-01-15 09:00`, or a systemd calendar expression. The form shows the next two dates while you type. Times are in your computer's time zone.

- A run that was missed because the machine was off starts when it is back.
- A recurring task is shown its previous report, so it can say what changed.
- The marks are the latest runs, the newest at the right: ✔ finished, ✻ needs you, ✘ failed, – skipped. A run is skipped when the one before it is still working.
- Pausing keeps a schedule in the list. Archiving takes it out, with its history, until you restore it; from there you can also delete it.

### What you hear about

![A question above the prompt, with its answers](docs/band.png)

Most runs need nothing from you, so each one ends by saying what its report means:

| | You see | It goes away |
| --- | --- | --- |
| **Nothing** | only a ✔ in its history | at once |
| **News** | one message, and a line above the prompt | when you have looked, or after a day |
| **Needs you** | a question above the prompt, with its answers | when you answer or dismiss it, or when a newer run has finished. After you have seen it, only a number stays |

In an empty prompt, press the number of an answer, then press it again to send it. A schedule never waits for you: if its last run still has a question open, the next one starts anyway, and is told if you dismissed that question. A session that fails or runs into its time limit is always news. If you don't want a task's news either, choose "only when it needs me".

![A report that ends with a question](docs/report.png)

### When Claude Code is closed

While Claude Code is open, you get a toast and a notification from your terminal. To hear about it when it is closed, let the machine tell you:

```
nightshift notify ntfy https://ntfy.sh/a-long-secret-name
nightshift notify telegram 123456789        # your chat; it asks for the bot's token
nightshift notify command /path/to/script
nightshift notify test
```

You get one for news and one when something needs you. They carry the task's name and state. Claude's report and its question are left out, because they may quote your code. `nightshift run --send-report` includes them.

### From a shell

The plugin is a face for a command-line tool, which does the same things from your shell without the plugin:

```
git clone https://github.com/SadeghHayeri/nightshift
ln -s "$PWD/nightshift/bin/nightshift" ~/.local/bin/
nightshift --help
```

### Settings

In `/config`, or while installing:

- **Line above the prompt**: `auto` (only when something runs, finished or needs you), `always`, `off`
- **Desktop notifications**: on or off

On the server:

- `nightshift notes` edits what every session is told about it.
- `"remote_control": false` in `~/.nightshift/config.json` turns Remote Control off for its sessions.

## Security

- The service listens on a Unix socket that only your user can open. No port is opened. Whoever can `ssh` in as you can use it, and nobody else.
- **Tasks run unattended, as your user on that machine.** They use the permission mode `auto` unless you choose another one with `--mode`; `bypassPermissions` is not offered. If your user can run `sudo` without a password, so can a task. For a machine that does other important work, make a separate user for Nightshift.
- Nightshift never accepts the folder trust question for you.
- Your Claude credentials are not copied. You sign in on the machine yourself, and tasks count towards your plan's usage.
- A password or token inside a git remote's address is removed before the address is copied.
- A copy of a project that Nightshift did not make is never overwritten without `--replace`, and even then the old state is kept under `refs/nightshift/backup/`.

## Limits

- One machine at a time.
- The machine must run Linux with systemd. Your computer can run macOS or Linux; Windows is untested.
- Only projects inside your home folder can move.
- A folder that is not a git repository is copied only up to 300 MB, and does not come back by itself.

## How it works

```
your computer                                   the machine that stays on
Claude Code ── plugin ── bin/nightshift ──ssh── nightshift.py ── claude --bg
```

The service is one Python file without dependencies. It starts sessions with Claude Code's own `claude --bg`, watches `claude agents`, keeps the schedules and sends the notifications. Sessions live in Claude Code's supervisor, so updating or restarting Nightshift does not end them. However many Claude Code windows you have open, one of them asks the machine and the others share its answer.

## Remove it

`nightshift uninstall` stops the service and deletes its schedules and settings. The folder `~/nightshift` and the conversations stay. Then `/plugin uninstall nightshift`.

## Work on it

```
claude --plugin-dir .              # with your own machine
NIGHTSHIFT_HOST=homelab NIGHTSHIFT_SSH=$PWD/tests/demo_ssh.py claude --plugin-dir .     # with a pretend one

claude plugin validate .
claude plugin test .               # the plugin
tests/run.sh                       # the service and the command-line tool; needs Linux
```

| Where | What |
| --- | --- |
| `hooks/` | the plugin: `band.tsx` (the line), `pane.tsx`, `register.tsx` (command and tools), `desk.ts` (keeping up with the machine) |
| `bin/nightshift` | the command-line tool, and everything that goes over ssh |
| `server/` | the service |

[MIT license](LICENSE)
