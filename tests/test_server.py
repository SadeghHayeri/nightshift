"""The service against a fake `claude`. Needs Linux with systemd-analyze: python3 -m unittest discover tests"""
import importlib.util, json, os, shutil, subprocess, sys, tempfile, time, unittest
from datetime import datetime
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.join(HERE, "../server/nightshift.py")
spec = importlib.util.spec_from_file_location("nightshift", SERVER)
ns = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ns)

TZ = "Asia/Tehran"
NOON = datetime(2026, 3, 4, 12, 0, 30, tzinfo=ZoneInfo(TZ)).timestamp()     # a Wednesday


def read(path):
    with open(path) as fh:
        return fh.read()


class Phrases(unittest.TestCase):
    def test_phrases(self):
        for text, want in {
            "in 2 hours": "2026-03-04 14:01:00", "in 30 min": "2026-03-04 12:31:00", "in an hour": "2026-03-04 13:01:00", "in 3 days": "2026-03-07 12:01:00",
            "today 18:00": "2026-03-04 18:00:00", "tomorrow at 9am": "2026-03-05 09:00:00", "Tomorrow 21:30": "2026-03-05 21:30:00",
            "every day at 9": "*-*-* 09:00", "daily 9:30": "*-*-* 09:30", "every day": "daily", "every week": "weekly", "every hour": "hourly",
            "sundays 11:17": "Sun 11:17", "every sunday at 11:17": "Sun 11:17", "every sunday": "Sun 00:00", "on fridays at 5pm": "Fri 17:00",
            "every mon and thu at 8:05": "Mon,Thu 08:05", "mondays, wednesdays & fridays 7am": "Mon,Wed,Fri 07:00",
            "weekdays 18:00": "Mon..Fri 18:00", "every weekend at 10": "Sat,Sun 10:00", "every 6 hours": "0/6:00", "every 15 minutes": "*:0/15",
            "9am": "*-*-* 09:00", "12am": "*-*-* 00:00", "12:30 pm": "*-*-* 12:30",
            "Mon..Fri 09:00": "Mon..Fri 09:00", "monthly": "monthly", "2027-01-15 09:00": "2027-01-15 09:00", "Sun 11:17": "Sun 11:17",
        }.items():
            with self.subTest(text):
                self.assertEqual(ns.expression(text, TZ, NOON), want)

    def test_refused(self):
        for text in ("every 7 hours", "every 45 minutes", "tomorrow at 25:00", "daily 9:99"):
            with self.subTest(text), self.assertRaises(ns.Problem):
                ns.expression(text, TZ, NOON)
        with self.assertRaises(ns.Problem):
            ns.expression("daily", "Nowhere/Town; rm", NOON)

    def test_outcome(self):
        text, said = ns.outcome('Report.\n\n<nightshift level="action" choices="Keep it a week | Drop it">Keep the *old* `db_1`\n or drop it?</nightshift>\n')
        self.assertEqual((text, said), ("Report.", {"level": "action", "line": "Keep the old db_1 or drop it?", "choices": ["Keep it a week", "Drop it"]}))
        self.assertEqual(ns.outcome('```\n<nightshift level="nothing">Same as before</nightshift>\n```')[0], "Same as before")
        self.assertEqual(ns.outcome('<nightshift level="fyi" choices="a | b">x y</nightshift>')[1]["choices"], [])
        for plain in ("Just a report", 'I wrote <nightshift level="fyi">x</nightshift> into the file.', '<nightshift level="urgent">x</nightshift>'):
            self.assertEqual(ns.outcome(plain), (plain, None))
        # Only the tag at the end counts, not one that is quoted before it.
        self.assertEqual(ns.outcome('See <nightshift level="action">a</nightshift>.\n<nightshift level="nothing">b</nightshift>')[1]["line"], "b")

    def test_state_of_an_earlier_version(self):
        old = {"tasks": {"t": {"name": "t", "limit": 5, "quiet": True}, "new": {"name": "new", "limits": {}, "quiet": True}}, "runs": {"a": {"state": "done", "started": 1, "ended": 2, "limit": 0, "all_good": True},
               "b": {"state": "blocked", "started": 3, "ended": None, "limit": 9}, "c": {"state": "done", "started": 1, "ended": 4}}}
        new = ns.upgrade(old)
        self.assertEqual([new["runs"][k]["level"] for k in "abc"], ["nothing", "action", "fyi"])
        self.assertEqual((new["tasks"]["t"]["limits"], new["runs"]["a"]["limits"], new["runs"]["b"]["since"]), ({"minutes": 5}, {}, 3))
        self.assertEqual((new["tasks"]["t"]["quiet"], new["tasks"]["new"]["quiet"]), (False, True))
        self.assertEqual(ns.upgrade({}), {})

    def test_headline(self):
        self.assertEqual(ns.headline("---\n## **Two** things `changed`\nmore"), "Two things changed")


@unittest.skipUnless(shutil.which("systemd-analyze"), "needs systemd-analyze")
class Service(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.home = tempfile.mkdtemp()
        cls.env = {"HOME": cls.home, "PATH": os.environ["PATH"], "LANG": "C.UTF-8", "NIGHTSHIFT_SETTLE": "2"}
        for d in (".nightshift", "nightshift", "strange", "gone"):
            os.mkdir("%s/%s" % (cls.home, d))
        open(cls.home + "/nightshift/.trusted", "w").close()
        cls.sent = cls.home + "/sent"
        with open(cls.home + "/.nightshift/config.json", "w") as fh:
            json.dump({"claude": HERE + "/fake_claude.py", "notify": {"command": ["sh", "-c", 'printf "%s\\n==\\n" "$1" >> "$0"', cls.sent, "{text}"]}}, fh)
        os.chmod(HERE + "/fake_claude.py", 0o755)
        cls.boot()

    @classmethod
    def boot(cls):
        cls.server = subprocess.Popen([sys.executable, SERVER, "serve"], env=cls.env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        cls.until(lambda: "ok" in cls.raw(op="state"))

    @classmethod
    def tearDownClass(cls):
        cls.server.terminate()
        errors = cls.server.communicate()[1]
        shutil.rmtree(cls.home)
        assert "Traceback" not in errors, errors

    @classmethod
    def raw(cls, **body):
        p = subprocess.run([sys.executable, SERVER, "call"], input=json.dumps(body), env=cls.env, capture_output=True, text=True)
        return json.loads(p.stdout)

    def ok(self, **body):
        r = self.raw(**body)
        self.assertIn("ok", r, r)
        return r["ok"]

    def refused(self, words, **body):
        self.assertIn(words, self.raw(**body).get("error", "nothing"))

    @staticmethod
    def until(check, seconds=20):
        end = time.time() + seconds
        while time.time() < end:
            if check():
                return
            time.sleep(0.2)
        raise AssertionError("waited too long")

    def run_state(self, name):
        return next((r for r in self.ok(op="state")["runs"] if r["name"] == name), {})

    def notices(self):
        return read(self.sent) if os.path.exists(self.sent) else ""

    def test_finished_session(self):
        self.ok(op="run", prompt="finish it", name="Fin One")
        self.until(lambda: self.run_state("fin-one").get("summary"))
        r = self.run_state("fin-one")
        self.assertEqual((r["state"], r["summary"]), ("done", "Two things changed."))
        self.until(lambda: "fin-one finished" in self.notices())
        self.assertNotIn("Two", self.notices().split("fin-one finished")[1].split("==")[0])   # reports stay private by default
        log = self.ok(op="log", id="fin-one")
        self.assertEqual([e["who"] for e in log["events"]], ["you", "claude"])

    def test_report_is_sent_on_request_and_quiet_stays_quiet(self):
        self.ok(op="run", prompt="finish it", name="loud", send_report=True)
        self.ok(op="run", prompt="news", name="hush", quiet=True)
        self.until(lambda: self.run_state("loud").get("summary") and self.run_state("hush").get("summary"))
        self.until(lambda: "Two" in self.notices())
        self.assertEqual((self.run_state("hush")["level"], self.run_state("hush")["summary"]), ("nothing", "About news"))
        self.assertNotIn("hush", self.notices())

    def test_levels(self):
        for word in ("nothing", "news", "decide", "stuck"):
            self.ok(op="run", prompt=word + " x", name="is-" + word)
        self.until(lambda: all(self.run_state("is-" + w).get("state") == "done" for w in ("nothing", "news", "decide", "stuck")))      # stuck: Claude Code calls it blocked
        self.assertEqual([self.run_state("is-" + w)["level"] for w in ("nothing", "news", "decide", "stuck")], ["nothing", "fyi", "action", "action"])
        self.assertEqual(self.run_state("is-decide")["choices"], ["Keep it", "Drop it"])
        self.until(lambda: "is-news finished" in self.notices() and "is-decide needs you" in self.notices())
        self.assertNotIn("is-nothing", self.notices())
        self.assertNotIn("About", self.notices().split("is-decide needs you")[1].split("==")[0])
        self.assertEqual(self.ok(op="log", id="is-decide")["events"][-1]["text"], "The report.")
        # The user closes one, and answers the other.
        self.ok(op="session", id="is-decide", action="dismiss")
        self.assertEqual(self.run_state("is-decide")["closed"], "you")
        self.refused("not waiting", op="session", id="is-decide", action="dismiss")
        self.ok(op="session", id="is-stuck", action="reply", text="nothing then")
        self.until(lambda: self.run_state("is-stuck").get("level") == "nothing")

    def test_question_and_reply(self):
        self.ok(op="run", prompt="ask me", name="asker")
        self.until(lambda: self.run_state("asker").get("state") == "blocked" and "asker needs you" in self.notices())
        before = self.run_state("asker")
        self.ok(op="session", id="asker", action="reply", text="finish now")
        self.until(lambda: self.run_state("asker").get("state") == "done")
        self.assertEqual(self.run_state("asker")["id"], before["id"])
        self.refused("Write a message", op="session", id="asker", action="reply", text=" ")
        self.ok(op="session", id="asker", action="remove")
        self.refused("no session", op="log", id="asker")

    def test_idle_session_that_calls_itself_working(self):
        self.ok(op="run", prompt="linger", name="lingers")
        self.assertEqual(self.run_state("lingers")["state"], "working")
        self.until(lambda: self.run_state("lingers").get("state") == "done" and "lingers finished" in self.notices())
        time.sleep(1)
        self.assertEqual(self.notices().count("lingers finished"), 1)

    def test_stop(self):
        self.ok(op="run", prompt="work long", name="long")
        self.refused("still working", op="session", id="long", action="reply", text="x")
        self.refused("Stop it first", op="session", id="long", action="remove")
        self.ok(op="session", id="long", action="stop")
        self.assertEqual(self.run_state("long")["state"], "stopped")
        self.refused("not running", op="session", id="long", action="stop")
        time.sleep(1)
        self.assertNotIn("long stopped", self.notices())        # the user did it, so they know

    def test_untrusted_folder_waits(self):
        self.ok(op="run", prompt="finish", name="new-folder", dir=self.home + "/strange")
        self.assertEqual(self.run_state("new-folder")["state"], "untrusted")
        self.until(lambda: "new-folder is waiting" in self.notices())
        open(self.home + "/strange/.trusted", "w").close()
        self.ok(op="session", id="new-folder", action="retry")
        self.until(lambda: self.run_state("new-folder").get("state") == "done")
        self.assertEqual(sum(r["name"] == "new-folder" for r in self.ok(op="state")["runs"]), 1)

    def test_a_session_that_never_started_can_be_removed(self):
        self.ok(op="run", prompt="finish", name="unwanted", dir=self.home + "/strange")
        self.ok(op="session", id="unwanted", action="stop")
        self.assertEqual(self.run_state("unwanted")["state"], "stopped")
        self.ok(op="session", id="unwanted", action="remove")
        self.assertEqual(self.ok(op="state")["runs"], [])

    def test_folder_that_disappears_while_a_session_waits_for_it(self):
        for name in ("lost", "patient"):
            self.ok(op="run", prompt="finish", name=name, dir=self.home + ("/strange" if name == "patient" else "/gone"))
        os.rmdir(self.home + "/gone")
        self.ok(op="session", id="lost", action="retry")
        self.until(lambda: self.run_state("lost").get("state") == "failed" and "lost could not start" in self.notices())
        self.assertIn("not there any more", self.run_state("lost")["summary"])
        open(self.home + "/strange/.trusted", "w").close()      # the others go on
        self.ok(op="session", id="patient", action="retry")
        self.until(lambda: self.run_state("patient").get("state") == "done")

    def test_tasks(self):
        t = dict(op="run", prompt="finish the review", name="weekly", tz=TZ)
        made = self.ok(**t, when="sundays 11:17")["task"]
        self.assertEqual(time.strftime("%a %H:%M", time.gmtime(made["next"])), "Sun 07:47")
        self.refused("already a task", **t, when="daily")
        self.assertEqual(self.ok(**t, when="every 6 hours", replace=True)["task"]["schedule"], "0/6:00")
        self.ok(op="task", name="weekly", action="run")
        self.until(lambda: self.run_state("weekly").get("state") == "done")
        self.ok(op="task", name="weekly", action="run")         # the second run is shown the first one's report
        db = json.loads(read(self.home + "/fake.json"))
        prompts = sorted((s["args"][-1] for s in db.values() if "weekly" in s["args"]), key=len)
        self.assertNotIn("previous-report", prompts[0])
        self.assertIn("<previous-report", prompts[1])
        self.assertIn("Two** things", prompts[1])
        self.assertFalse(self.ok(op="task", name="weekly", action="pause")["task"]["enabled"])
        self.assertTrue(self.ok(op="task", name="weekly", action="resume")["task"]["enabled"])
        self.ok(op="task", name="weekly", action="delete")
        self.refused("no scheduled task", op="task", name="weekly", action="run")

    def test_a_waiting_run_makes_way_for_the_next(self):
        self.ok(op="run", prompt="ask me", name="hourly", when="every hour", tz=TZ)
        self.ok(op="task", name="hourly", action="run")
        self.until(lambda: self.run_state("hourly").get("state") == "blocked")
        first = self.run_state("hourly")["id"]
        self.ok(op="run", prompt="nothing new", name="hourly", when="every hour", tz=TZ, replace=True)
        self.ok(op="task", name="hourly", action="run")
        mine = lambda: {r["id"]: r for r in self.ok(op="state")["runs"] if r["task"] == "hourly"}
        self.assertEqual((mine()[first]["state"], mine()[first]["level"]), ("stopped", "action"))        # its question stands until the new run has an answer
        self.until(lambda: mine()[first]["closed"] == "a newer run")
        self.assertEqual(self.notices().count("hourly needs you"), 1)
        # Closing what a run asked for is told to the next one.
        self.ok(op="run", prompt="decide it", name="hourly", when="every hour", tz=TZ, replace=True)
        last = self.ok(op="task", name="hourly", action="run")["run"]["id"]
        self.until(lambda: mine()[last]["level"] == "action")
        self.ok(op="session", id=last, action="dismiss")
        self.ok(op="task", name="hourly", action="run")
        prompts = [s["args"][-1] for s in json.loads(read(self.home + "/fake.json")).values() if "hourly" in s["args"]]
        self.assertEqual(sum("closed it" in p for p in prompts), 1)
        self.ok(op="task", name="hourly", action="delete")

    def test_names(self):
        name = lambda prompt, **more: next(iter(self.ok(op="run", prompt=prompt, **more).values()))["name"]
        self.assertEqual(name("nothing: please feed all of my fish"), "feed-the-fish")
        self.assertEqual(name("nothing: feed the fish", when="every hour", tz=TZ), "feed-the-fish-2")
        self.assertEqual(name("nothing to say about fish"), "nothing-to-say-about-fish")        # what came back was no name
        self.assertEqual(name("nothing", about="look at the logs of today"), "look-at-the-logs-of")
        self.assertEqual(name("nothing", about="ماهی"), "task")
        self.assertEqual(self.ok(op="name", prompt="feed my fish"), {"name": "feed-the-fish-3"})        # only offered: nothing has it yet
        self.assertEqual(self.ok(op="name", prompt="feed my fish"), {"name": "feed-the-fish-3"})
        self.refused("Say what", op="name", prompt=" ")
        self.refused("letters or numbers", op="run", prompt="nothing", name="!?")
        self.assertEqual(self.ok(op="session", id="task", action="rename", text="Persian Fish")["run"]["name"], "persian-fish")
        self.refused("no session called", op="session", id="task", action="rename", text="x")
        self.refused("letters or numbers", op="session", id="persian-fish", action="rename", text=" ")
        self.ok(op="task", name="feed-the-fish-2", action="delete")

    def test_a_waiting_run_whose_process_is_gone(self):
        self.ok(op="run", prompt="ghost", name="haunted", when="every hour", tz=TZ)
        first = self.ok(op="task", name="haunted", action="run")["run"]["id"]
        mine = lambda: {r["id"]: r for r in self.ok(op="state")["runs"] if r["task"] == "haunted"}
        self.until(lambda: mine()[first]["state"] == "blocked")
        self.assertEqual(mine()[first]["summary"], "Shall I go on?")
        second = self.ok(op="task", name="haunted", action="run")["run"]["id"]
        self.until(lambda: mine()[second]["state"] == "blocked")
        self.assertEqual(mine()[first]["state"], "stopped")      # and it stays so, whatever Claude Code calls it
        self.ok(op="session", id=second, action="dismiss")
        time.sleep(2)
        self.assertEqual([(r["state"], r["level"]) for r in mine().values()], [("stopped", "nothing"), ("stopped", "action")])
        self.ok(op="task", name="haunted", action="delete")

    def test_skipped_runs_are_on_record(self):
        self.ok(op="run", prompt="work long", name="slow", when="*:*:0/3", tz=TZ)
        slow = lambda: next(t for t in self.ok(op="state")["tasks"] if t["name"] == "slow")
        self.until(lambda: [x["result"] for x in slow()["recent"]][:3] == ["working", "skipped", "skipped"])
        self.assertIn("still working", slow()["recent"][1]["why"])
        self.assertEqual(self.notices().count("slow was skipped"), 1)
        self.ok(op="task", name="slow", action="archive")
        self.assertTrue(slow()["archived"])
        self.ok(op="session", id="slow", action="stop")
        before = slow()["recent"]
        time.sleep(4)
        self.assertEqual(slow()["recent"], before)
        self.refused("an archived task", op="run", prompt="x", name="slow", when="daily")
        self.ok(op="task", name="slow", action="pause")
        self.assertFalse(self.ok(op="task", name="slow", action="restore")["task"]["enabled"])
        self.assertFalse(slow()["archived"])
        self.ok(op="task", name="slow", action="delete")

    def test_a_busy_schedule_does_not_push_others_out(self):
        ns.state["runs"] = {str(i): {"id": str(i), "started": i, "task": "often" if i > 5 else None, "state": "done", "level": "action" if i == 9 else "fyi", "closed": None} for i in range(200)}
        shown = [int(r["id"]) for r in ns.worth_showing()]
        self.assertEqual(shown, [*range(199, 191, -1), 9, 5, 4, 3, 2, 1, 0])

    def test_timer_fires_once(self):
        soon = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(time.time() + 3))
        self.ok(op="run", prompt="finish on time", name="timer", when=soon, tz="UTC")
        self.assertTrue(next(t for t in self.ok(op="state")["tasks"] if t["name"] == "timer")["once"])
        self.until(lambda: self.run_state("timer").get("state") == "done")
        self.assertFalse(any(t["name"] == "timer" for t in self.ok(op="state")["tasks"]))

    def test_refusals(self):
        t = dict(op="run", prompt="x", name="bad")
        self.refused("Say what", op="run", prompt=" ")
        self.refused("I can't read", **t, when="whenever")
        self.refused("I can't read", **t, when="--help")
        self.refused("already passed", **t, when="2020-01-01 00:00")
        self.refused("time zone", **t, when="daily", tz="x; rm")
        self.refused("permission mode", **t, mode="bypassPermissions")
        self.refused("model name", **t, model="--x")
        self.refused("limit called dollars", **t, limits={"dollars": 5})
        self.refused("number of minutes", **t, limits={"minutes": "ten"})
        self.refused("no folder", **t, dir="/nope")
        self.refused("session id", **t, resume="../x")
        self.refused("does not know", op="nope")

    def test_state_is_small_when_nothing_changed(self):
        s = self.ok(op="state")
        self.assertTrue(self.ok(op="state", rev=s["rev"]).get("same") or self.ok(op="state")["rev"] != s["rev"])

    def test_socket_is_private(self):
        self.assertEqual(os.stat(self.home + "/.nightshift").st_mode & 0o777, 0o700)
        self.assertEqual(os.stat(self.home + "/.nightshift/sock").st_mode & 0o077, 0)


if __name__ == "__main__":
    unittest.main()
