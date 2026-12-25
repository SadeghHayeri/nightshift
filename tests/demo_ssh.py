#!/usr/bin/env python3
"""A pretend host, to look at the plugin without a machine:

    NIGHTSHIFT_HOST=homelab NIGHTSHIFT_SSH=$PWD/tests/demo_ssh.py claude --plugin-dir .
"""
import json, re, sys, time

if not sys.argv[-1].endswith("nightshift.py call'") and "nightshift.py call" not in sys.argv[-1]:
    sys.exit("This is a pretend host: it only shows things.")
ask, now = json.load(sys.stdin), time.time()
M, H, D = 60, 3600, 86400


def run(id, name, dir, state, started, ended=None, **more):
    level = {"working": None, "blocked": "action", "stopped": "nothing"}.get(state, "fyi")
    return {"id": id, "name": name, "prompt": more.pop("prompt", ""), "dir": "/home/me/" + dir, "model": "", "kind": "once", "task": None, "state": state,
            "started": now - started, "ended": None if ended is None else now - ended, "since": now - (started if ended is None else ended), "session": id,
            "level": level, "choices": [], "closed": None, "limits": {}, **more}


# It is Monday, 9:05. The README tells the same story, and its pictures show it.
SENTRY = ("Pull main and go through the new Sentry issues. Skip those that are fixed or have a pull request. For each of the others: find the cause, "
          "write a test that fails, fix it, and open a pull request. Ask me only if the right behaviour is unclear.")
CVE = ("Check everything we run against new CVEs, from the packages on our servers to the Docker images and lockfiles. "
       "Report only what reaches us, worst first, with the command that fixes it.")
MARKET = "Check that the collector still runs. Compare the last hour with the past 30 days, and tell me when price, volume or spread is out of the ordinary."

RUNS = [
    run("a4", "jest-to-vitest", "web", "working", 9 * H, activity="Bash(npx vitest run packages/checkout)", prompt="Migrate the test suite, one package at a time."),
    run("a9", "market-watch", "nightshift", "done", 5 * M, 3 * M, task="market-watch", model="haiku", level="nothing", prompt=MARKET,
        summary="Nothing out of the ordinary, and 60 of 60 minutes were collected"),
    run("a1", "sentry-fixes", "api", "done", 65 * M, 26 * M, task="sentry-fixes", level="action", prompt=SENTRY,
        summary="Refund rounding is fixed. Correct the 14 invoices we already sent?", choices=["Correct them", "Leave them"]),
    run("a3", "api-1a2b", "api", "done", 3 * H, 47 * M, kind="moved", prompt="Finish the refactor and run the tests.",
        summary="Billing is split into 6 files, and all 48 tests pass"),
    run("a2", "cve-watch", "infra", "done", 3 * H + 5 * M, 3 * H - 14 * M, task="cve-watch", prompt=CVE, summary="2 of 31 new CVEs reach us, one of them on 3 servers"),
    run("a5", "dependency-updates", "web", "done", 4 * H + 5 * M, 4 * H - 20 * M, task="dependency-updates", summary="The router update is ready in #1840, 6 calls adapted"),
    run("a6", "slow-queries", "api", "done", 30 * H, 29 * H, task="slow-queries", summary="An index makes the order search 40 times faster on the replica: #1836"),
    run("a7", "try-the-new-parser", "api", "stopped", 3 * D, 3 * D - H, summary="Stopped by you"),
]

def task(name, when, next, dir="api", past="", every=D, **more):
    return {"name": name, "prompt": more.pop("prompt", "Look."), "dir": "/home/me/" + dir, "model": "", "quiet": False, "when": when, "tz": "UTC",
            "once": False, "enabled": True, "next": now + next, "error": None, "mode": "auto", "limits": {}, "send_report": False, "archived": False,
            "recent": [{"at": now + next - (len(past) - i) * every, **PAST[x]} for i, x in enumerate(past)], **more}


# How a run went, by letter: routine, news, a question, failed, skipped.
PAST = {"r": {"result": "done", "level": "nothing"}, "n": {"result": "done", "level": "fyi"}, "a": {"result": "done", "level": "action"}, "f": {"result": "failed", "level": "fyi"},
        "s": {"result": "skipped", "why": "its previous run was still working"}}


TASKS = [
    task("market-watch", "every hour", 55 * M + 30, "nightshift", past="rrrnrrrr", every=H, model="haiku", limits={"minutes": 10}, prompt=MARKET),
    task("dependency-updates", "weekdays 5:00", 20 * H, "web", past="nrnfnrn"),
    task("sentry-fixes", "every day at 8:00", 23 * H, past="nrnnrnna", prompt=SENTRY),
    task("release-4.2", "tomorrow 9:00", 24 * H, once=True),
    task("slow-queries", "sundays 3:00", 6 * D, past="nrsn", every=7 * D),
    task("cve-watch", "mondays 6:00", 7 * D - 3 * H, "infra", past="rrnrrrn", every=7 * D, prompt=CVE),
    task("load-test", "fridays 22:00", 5 * D, past="nn", every=7 * D, enabled=False),
    task("old-metrics-export", "every day at 1:00", 9 * H, past="r", archived=True),
]
FIXES = """**3 new issues since yesterday.** Each has a pull request now, with a test that failed before the fix.

| Issue | Users | Cause | Fix |
| --- | --- | --- | --- |
| `API-4K2` | 212 | dates in week 53 are not parsed | #1841 |
| `API-4K5` | 38 | a retry charges the card twice | #1842 |
| `API-4K6` | 9 | refunds are rounded twice | #1843 |

`API-4JX` came back as well, but #1829 already fixes it and waits for your review."""

REACH = """**2 of 31 new CVEs reach us.** Neither is known to be exploited.

| What | Where | Fix |
| --- | --- | --- |
| OpenSSL | web-1, web-2, db-1 | `apt install --only-upgrade openssl` |
| libwebp | the image service | #1844 updates its base image |

The other 29 are in packages we don't run, or in parts we don't use."""

if ask["op"] == "state":
    answer = {"now": now, "rev": "demo"}
    answer.update({"same": True} if ask.get("rev") == "demo" else
                  {"host": "raspberrypi", "work": "/home/me/nightshift", "login": {"ok": True}, "runs": RUNS, "tasks": TASKS})
elif ask["op"] == "log":
    one = next(r for r in RUNS if ask["id"] in (r["id"], r["name"]))
    said = {"a1": FIXES, "a2": REACH}.get(one["id"], one.get("summary", ""))
    answer = {"run": one, "events": [{"who": "you", "text": one["prompt"]}] + ([{"who": "claude", "text": said}] if said else [{"who": "tool", "text": one["activity"]}])}
elif ask["op"] == "preview":
    answer = {"next": [now + 3 * D, now + 10 * D]}
elif ask["op"] == "name":
    time.sleep(1.5)
    answer = {"name": "-".join(re.findall("[a-z0-9]+", ask["prompt"].lower())[:3]) or "task"}
else:
    print(json.dumps({"error": "This is a pretend host: it only shows things.", "kind": "problem"}))
    sys.exit()
print(json.dumps({"ok": answer}))
