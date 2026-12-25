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
        self.ok(op="run", prompt="good", name="hush", quiet=True)
        self.until(lambda: self.run_state("loud").get("summary") and self.run_state("hush").get("summary"))
        self.until(lambda: "Two" in self.notices())
        self.assertTrue(self.run_state("hush")["all_good"])
        self.assertNotIn("hush", self.notices())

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
