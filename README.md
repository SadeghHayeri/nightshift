# nightshift

[![tests](https://github.com/SadeghHayeri/nightshift/actions/workflows/ci.yml/badge.svg)](https://github.com/SadeghHayeri/nightshift/actions/workflows/ci.yml)

**Move the Claude Code session you are in to a machine that stays on. Then close your laptop.**

You have spent two hours on a bug with Claude. There is a long conversation, a few decisions, and changes you have not committed. Now you have to go:

```
/ns move finish the refactoring and run the tests
```

Claude carries on where it was, on your own Raspberry Pi, home server or VPS, with the conversation, the commits and the uncommitted changes. When it is done, bring the work back:

```
/ns back api-1a2b
```

It arrives on a new git branch, and you can go on with the conversation. Your own files stay as you left them. A move makes a copy: what you do in the old session afterwards does not reach the new one.

nightshift also runs tasks on that machine, now or on a schedule, and shows above your prompt when one needs you. It is a Claude Code plugin with one small service on the other side, which has to be a Linux machine with systemd that you reach with `ssh`.

![The inbox: what needs you, what is new, what is working, what is next](docs/list.png)

## Install

| On your computer | On the machine that stays on |
| --- | --- |
| macOS or Linux | Linux with systemd |
| Claude Code with plugin support for panes (built and tested with 2.1.358) | [Claude Code](https://claude.com/claude-code) |
| Python 3.9 or newer, and git | Python 3.9 or newer, and git |
| `ssh` that reaches the other machine without asking for a password | |

Before you start: tasks run unattended, as your user on that machine. If that user can run `sudo` without a password, so can a task. See [Security](#security).

1. In Claude Code, install the plugin:

   ```
   /plugin install nightshift --marketplace SadeghHayeri/nightshift
   ```

2. Type `/ns` and enter the machine, as you would for `ssh`. nightshift checks it, tells you what is missing, and installs one small service in your home folder there. It needs no root.

3. If Claude is not signed in there yet, type `/ns login`.

Then try it:

```
/ns run tell me how much disk space is left on this machine
```

The first task in a folder waits until you trust that folder on the machine, just like Claude Code asks on your own computer. `/ns` shows it under "Needs you". Open it there and press `t` to answer the question.

## How it compares

Remote Control lets you leave your desk. nightshift lets you turn off your laptop.

Claude Code has several ways to work while you are away. Often one of them is all you need:

- **You have no machine that stays on.** [`/schedule`](https://code.claude.com/docs/en/routines) runs tasks in the cloud, and [`claude --cloud`](https://code.claude.com/docs/en/claude-code-on-the-web) starts a session there. Neither takes along the conversation you are in. Claude Desktop has "Continue in cloud", which takes a summary of it.
- **Your computer stays awake.** [`/rc`](https://code.claude.com/docs/en/remote-control) opens the session on your phone or in a browser.
- **The code is already on the other machine.** Claude Desktop can start [sessions over SSH](https://code.claude.com/docs/en/desktop-ssh).

nightshift is for work that began on your laptop and has to go on without it, on a machine of your own.

| | `/schedule` | `/rc` | Desktop over SSH | nightshift |
| --- | --- | --- | --- | --- |
| Claude runs on | Anthropic's cloud, or your organization's | the computer where you started it | your machine | your machine |
| Goes on while your laptop sleeps | yes | no, unless it runs on another computer | yes, but can stop when its sign-in expires | yes |
| Brings the conversation you are in | no, starts a new one | it stays where it is | no, starts a new one | yes, all of it |
| Brings your uncommitted changes | no, clones the repository | they stay where they are | no, works on what is there | yes |
| Runs on a schedule | yes, once an hour at most | no | no | yes |

They also go together: nightshift's sessions have Remote Control switched on, so you can open them in the Claude app on your phone.

<sub>From the Claude Code documentation, December 2026.</sub>

## Use

| Type | To |
| --- | --- |
| `/ns` | open the inbox: what needs you, what is new, what is running |
| `/ns move` | move this session there, with its project |
| `/ns move finish the tests` | the same, and say what comes next |
| `/ns back api-1a2b` | bring a session and its work back |
| `/ns check the backups` | fill in a new task: when, in which project, with which model |
| `/ns run check the backups` | start it right away |
| `/ns api-1a2b` | read one session, reply to it, stop it |
| `/ns open api-1a2b` | open the live session in this terminal (Ctrl+Z returns) |
| `/ns schedules` | see how every schedule is doing; run, change, pause or archive it |
| `/ns tasks` | see what ran once |

You can also just ask Claude: "check our dependencies every Sunday on the server, and only tell me if something is wrong". It has tools to start, schedule, read and steer tasks, and to move the session. They go through Claude Code's normal permission questions.

### Move a session

`/ns move` copies the conversation and the project: its commits, its current branch and your uncommitted changes. Your own copy is not touched. The project gets the same path on the other machine, so that the paths in the conversation stay right. If that path cannot be created there, nightshift prints the one command that allows it.

These do not come along:

- files that git ignores, such as `.env` or `node_modules` (nightshift names the ones that look like secrets; `nightshift move --with .env` brings one)
- MCP servers, plugins and settings of your computer
- running background commands

`/ns back` puts the work on a new branch and leaves your files as they are. It works once the session has finished or you have stopped it. If you type on in the old session after a move, the two drift apart: they are separate copies.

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

On the machine:

- `nightshift notes` edits what every session is told about it, for example "this is also the home router: never restart the network".
- `"remote_control": false` in `~/.nightshift/config.json` turns Remote Control off for its sessions.

## Security

- The service listens on a Unix socket that only your user can open. No port is opened. Whoever can `ssh` in as you can use it, and nobody else.
- **Tasks run unattended, as your user on that machine.** They use the permission mode `auto` unless you choose another one with `--mode`; `bypassPermissions` is not offered. If your user can run `sudo` without a password, so can a task. For a machine that does other important work, make a separate user for nightshift.
- nightshift never accepts the folder trust question for you.
- Your Claude credentials are not copied. You sign in on the machine yourself, and tasks count towards your plan's usage.
- A password or token inside a git remote's address is removed before the address is copied.
- A copy of a project that nightshift did not make is never overwritten without `--replace`, and even then the old state is kept under `refs/nightshift/backup/`.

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

The service is one Python file without dependencies. It starts sessions with Claude Code's own `claude --bg`, watches `claude agents`, keeps the schedules and sends the notifications. Sessions live in Claude Code's supervisor, so updating or restarting nightshift does not end them. However many Claude Code windows you have open, one of them asks the machine and the others share its answer.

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
