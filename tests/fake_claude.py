#!/usr/bin/env python3
"""Stands in for `claude` in the tests: the few subcommands nightshift uses, with sessions kept in a file."""
import glob, json, os, sys, uuid

HOME = os.path.expanduser("~")
DB = HOME + "/fake.json"
args = sys.argv[1:]
db = json.load(open(DB)) if os.path.exists(DB) else {}


def write(sid, who, text):
    folder = HOME + "/.claude/projects/p"
    os.makedirs(folder, exist_ok=True)
    with open("%s/%s.jsonl" % (folder, sid), "a") as fh:
        fh.write(json.dumps({"type": who, "message": {"content": [{"type": "text", "text": text}]}, "timestamp": "2026-01-01T00:00:00Z"}) + "\n")


def save():
    json.dump(db, open(DB, "w"))


if args[0] == "-p":                 # asked for a name
    if "fish" not in args[-1]:
        sys.exit("Not signed in")
    print("daily-feed-the-fish" if "feed" in args[-1] else "I can't name this one, because it is not clear what it is about.")
elif args[0] == "--bg":
    if not os.path.exists(os.getcwd() + "/.trusted") and not os.path.exists(HOME + "/trust-all"):
        sys.exit("Workspace not trusted. Run `claude` in it once and accept the trust prompt")
    prompt = args[args.index("--") + 1]
    resumed = args[args.index("--resume") + 1] if "--resume" in args else None
    old = next((k for k, s in db.items() if s["sessionId"] == resumed), None) if resumed and "--fork-session" not in args else None
    rid = old or uuid.uuid4().hex[:8]
    db[rid] = {"id": rid, "sessionId": resumed if old else str(uuid.uuid4()), "state": "working", "pid": 1, "cwd": os.getcwd(), "args": args}
    if resumed and not old:         # a copy starts with the whole conversation
        with open(glob.glob("%s/.claude/projects/*/%s.jsonl" % (HOME, resumed))[0]) as fh:
            before = fh.read()
        os.makedirs(HOME + "/.claude/projects/p", exist_ok=True)
        with open("%s/.claude/projects/p/%s.jsonl" % (HOME, db[rid]["sessionId"]), "w") as fh:
            fh.write(before)
    write(db[rid]["sessionId"], "user", prompt)
    word = prompt.split()[0]
    if word in ("finish", "good"):
        write(db[rid]["sessionId"], "assistant", {"finish": "**Two** things changed.\n\nDetails.", "good": "All good: nothing new."}[word])
        db[rid]["state"] = "done"
    elif word in ("nothing", "news", "decide", "stuck"):
        level, choices = {"nothing": ("nothing", ""), "news": ("fyi", "")}.get(word, ("action", ' choices="Keep it | Drop it"'))
        write(db[rid]["sessionId"], "assistant", 'The report.\n\n<nightshift level="%s"%s>About `%s`</nightshift>' % (level, choices, word))
        db[rid]["state"] = "blocked" if word == "stuck" else "done"
    elif word == "linger":
        write(db[rid]["sessionId"], "assistant", "Done, though it does not show.")
        db[rid]["status"] = "idle"
    elif word == "ask":
        db[rid].update(state="blocked", waitingFor="input needed")
    elif word == "ghost":           # its process is gone, and it still counts as blocked
        write(db[rid]["sessionId"], "assistant", "Shall I go on?")
        db[rid].update(state="blocked", pid=None)
    save()
    print("backgrounded · %s · x" % rid)
elif args[0] == "agents":
    print(json.dumps([{k: v for k, v in s.items() if k != "args"} for s in db.values()]))
elif args[0] in ("stop", "rm"):
    if args[1] not in db:
        sys.exit("No session matching '%s'" % args[1])
    if args[0] == "rm":
        del db[args[1]]
    elif not db[args[1]]["pid"]:
        sys.exit("couldn't confirm %s was stopped" % args[1])
    elif db[args[1]]["state"] in ("working", "blocked"):
        db[args[1]].update(state="stopped", pid=None)
    save()
elif args[0] == "auth":
    print(json.dumps({"loggedIn": True, "loginExpiresAt": "2099-01-01T00:00:00Z"}))
