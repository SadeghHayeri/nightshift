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
    level = {"working": None, "blocked": "action", "stopped": "nothing"}.get(state, "fyi")
    return {"id": id, "name": name, "prompt": more.pop("prompt", ""), "dir": "/home/me/" + dir, "model": "", "kind": "once", "task": None, "state": state,
            "started": now - started, "ended": None if ended is None else now - ended, "since": now - (started if ended is None else ended), "session": id,
            "level": level, "choices": [], "closed": None, "limits": {}, **more}


RUNS = [
    run("a1", "upgrade-postgres", "infra", "done", 41 * M, 26 * M, level="action", summary="Keep the old cluster for a week, or drop it now?",
        choices=["Keep it a week", "Drop it now"], prompt="Upgrade the database from 16 to 17."),
    run("a2", "nightly-tests", "api", "done", 5 * H, 4 * H, task="nightly-tests", model="sonnet", prompt="Run the whole test suite and explain what is new.",
        summary="2 of 1,840 tests fail since yesterday, both in the date parser"),
    run("a3", "refactor-billing", "api", "working", 48 * M, kind="moved", activity="Bash(pytest tests/billing -x)", prompt="Go on with the refactoring."),
    run("a4", "index-the-docs", "docs", "working", 2 * H, activity="Read(guides/webhooks.md)", prompt="Write a summary for each guide."),
    run("a5", "release-notes", "api", "done", 2 * D, 2 * D - 9 * M, summary="Draft for 4.2 is in CHANGELOG.md, 31 changes in 5 groups"),
    run("a7", "check-the-backups", "nightshift", "done", 19 * H, 19 * H - 4 * M, task="check-the-backups", level="nothing", summary="All 14 backups are complete"),
    run("a6", "try-the-new-parser", "api", "stopped", 3 * D, 3 * D - H, summary="Stopped by you"),
]


def task(name, when, next, dir="api", past="", every=D, **more):
    return {"name": name, "prompt": more.pop("prompt", "Look."), "dir": "/home/me/" + dir, "model": "", "quiet": False, "when": when, "tz": "UTC",
            "once": False, "enabled": True, "next": now + next, "error": None, "mode": "auto", "limits": {}, "send_report": False, "archived": False,
            "recent": [{"at": now + next - (len(past) - i) * every, **PAST[x]} for i, x in enumerate(past)], **more}


# How a run went, by letter: routine, news, skipped, failed.
PAST = {"r": {"result": "done", "level": "nothing"}, "n": {"result": "done", "level": "fyi"}, "f": {"result": "failed", "level": "fyi"},
        "s": {"result": "skipped", "why": "its previous run was still working"}}


TASKS = [
    task("check-the-backups", "every day at 18:00", 5 * H, "nightshift", past="rrrrrrrr", quiet=True),
    task("nightly-tests", "every day at 2:00", 13 * H, past="rrfrrrn", model="sonnet"),
    task("dependency-review", "sundays 9:00", 3 * D, past="nr", every=7 * D),
    task("sync-the-mirror", "every 6 hours", 2 * H, past="rrrrrss", every=6 * H, limits={"minutes": 30}),
    task("weekly-digest", "fridays 16:00", 4 * D, past="nn", every=7 * D, enabled=False),
    task("renew-the-certificate", "tomorrow 9:00", 20 * H, once=True),
    task("old-metrics-export", "every day at 1:00", 9 * H, past="r", archived=True),
]
REPORT = """**2 of 1,840 tests fail**, and both passed yesterday.

| Test | Since |
| --- | --- |
| `test_parse_week_53` | `9f3c1ab` |
| `test_new_year_utc` | `9f3c1ab` |

That commit changed `parse_week` to count from Monday. 2026 has a week 53, so the last days of December now land in week 1.

The fix is one line in `dates.py:88`. I have not changed anything."""

UPGRADE = """The database runs on version 17, and all 212 tables have the same row counts as before.

- **Downtime:** 4 minutes, between 13:02 and 13:06.
- **Old cluster:** still on disk, 38 GB. The disk is 81% full."""

if ask["op"] == "state":
    answer = {"now": now, "rev": "demo"}
    answer.update({"same": True} if ask.get("rev") == "demo" else
                  {"host": "homelab", "work": "/home/me/nightshift", "login": {"ok": True}, "runs": RUNS, "tasks": TASKS})
elif ask["op"] == "log":
    one = next(r for r in RUNS if ask["id"] in (r["id"], r["name"]))
    said = {"a1": UPGRADE, "a2": REPORT}.get(one["id"], one.get("summary", ""))
    answer = {"run": one, "events": [{"who": "you", "text": one["prompt"]}] + ([{"who": "claude", "text": said}] if said else [{"who": "tool", "text": one["activity"]}])}
elif ask["op"] == "preview":
    answer = {"next": [now + 3 * D, now + 10 * D]}
else:
    print(json.dumps({"error": "This is a pretend host: it only shows things.", "kind": "problem"}))
    sys.exit()
print(json.dumps({"ok": answer}))
