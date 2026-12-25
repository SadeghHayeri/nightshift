#!/usr/bin/env python3
"""A pretend host, to look at the plugin without a machine:

    NIGHTSHIFT_HOST=homelab NIGHTSHIFT_SSH=$PWD/tests/demo_ssh.py claude --plugin-dir .
"""
import json, sys, time

if not sys.argv[-1].endswith("nightshift.py call'") and "nightshift.py call" not in sys.argv[-1]:
    sys.exit("This is a pretend host: it only shows things.")
ask, now = json.load(sys.stdin), time.time()
M, H, D = 60, 3600, 86400


def run(id, name, dir, state, started, ended=None, **more):
    return {"id": id, "name": name, "prompt": more.pop("prompt", ""), "dir": "/home/me/" + dir, "model": "", "kind": "once", "task": None, "state": state,
            "started": now - started, "ended": None if ended is None else now - ended, "session": id, **more}


RUNS = [
    run("a1", "upgrade-postgres", "infra", "blocked", 26 * M, summary="Keep the old cluster for a week, or drop it now?", prompt="Upgrade the database from 16 to 17."),
    run("a2", "nightly-tests", "api", "done", 5 * H, 4 * H, task="nightly-tests", model="sonnet", prompt="Run the whole test suite and explain what is new.",
        summary="2 of 1,840 tests fail since yesterday, both in the date parser"),
    run("a3", "refactor-billing", "api", "working", 48 * M, kind="moved", activity="Bash(pytest tests/billing -x)", prompt="Go on with the refactoring."),
    run("a4", "index-the-docs", "docs", "working", 2 * H, activity="Read(guides/webhooks.md)", prompt="Write a summary for each guide."),
    run("a5", "release-notes", "api", "done", 2 * D, 2 * D - 9 * M, summary="Draft for 4.2 is in CHANGELOG.md, 31 changes in 5 groups"),
    run("a6", "try-the-new-parser", "api", "stopped", 3 * D, 3 * D - H, summary="Stopped by you"),
]


def task(name, when, next, dir="api", **more):
    return {"name": name, "prompt": more.pop("prompt", "Look."), "dir": "/home/me/" + dir, "model": "", "quiet": False, "when": when, "tz": "UTC",
            "once": False, "enabled": True, "next": now + next, "error": None, **more}


TASKS = [
    task("check-the-backups", "every day at 18:00", 5 * H, "nightshift", quiet=True),
    task("nightly-tests", "every day at 2:00", 13 * H, model="sonnet"),
    task("dependency-review", "sundays 9:00", 3 * D),
]
REPORT = """**2 of 1,840 tests fail**, and both passed yesterday.

| Test | Since |
| --- | --- |
| `test_parse_week_53` | `9f3c1ab` |
| `test_new_year_utc` | `9f3c1ab` |

That commit changed `parse_week` to count from Monday. 2026 has a week 53, so the last days of December now land in week 1.

The fix is one line in `dates.py:88`. I have not changed anything."""

if ask["op"] == "state":
    answer = {"now": now, "rev": "demo"}
    answer.update({"same": True} if ask.get("rev") == "demo" else
                  {"host": "homelab", "work": "/home/me/nightshift", "login": {"ok": True}, "runs": RUNS, "tasks": TASKS})
elif ask["op"] == "log":
    one = next(r for r in RUNS if ask["id"] in (r["id"], r["name"]))
    said = REPORT if one["id"] == "a2" else one.get("summary", "")
    answer = {"run": one, "events": [{"who": "you", "text": one["prompt"]}] + ([{"who": "claude", "text": said}] if said else [{"who": "tool", "text": one["activity"]}])}
elif ask["op"] == "preview":
    answer = {"next": [now + 3 * D, now + 10 * D]}
else:
    print(json.dumps({"error": "This is a pretend host: it only shows things.", "kind": "problem"}))
    sys.exit()
print(json.dumps({"ok": answer}))
