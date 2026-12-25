"""The command-line tool, moving projects and sessions between two homes. Needs Linux with user namespaces."""
import json, os, shutil, signal, subprocess, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.join(HERE, "../bin/nightshift")
SID = "11111111-2222-3333-4444-555555555555"


def namespaces():
    return shutil.which("unshare") and not subprocess.run(["unshare", "-Urm", "true"], capture_output=True).returncode


@unittest.skipUnless(namespaces(), "needs unprivileged user namespaces")
class Move(unittest.TestCase):
    def setUp(self):
        self.root = os.path.realpath(tempfile.mkdtemp())
        self.home, self.remote = self.root + "/home", self.root + "/remote"
        self.project = self.home + "/code/api"
        for d in (self.project, self.home + "/.config/nightshift", self.home + "/.ssh", self.remote + "/.nightshift", self.remote + "/nightshift"):
            os.makedirs(d)
        shutil.copy(HERE + "/../server/nightshift.py", self.remote + "/.nightshift/")
        self.write(self.remote + "/.nightshift/config.json", json.dumps({"claude": HERE + "/fake_claude.py"}))
        self.write(self.remote + "/trust-all", "")
        self.write(self.home + "/.config/nightshift/config.json", '{"default": "box", "hosts": {"box": {"ssh": "box"}}}')
        self.env = {"HOME": self.home, "REMOTE": self.remote, "PATH": os.environ["PATH"], "LANG": "C.UTF-8", "NIGHTSHIFT_SSH": HERE + "/fake_ssh.sh",
                    "GIT_CONFIG_GLOBAL": self.home + "/.gitconfig", "GIT_SSH_VARIANT": "ssh"}
        self.write(self.home + "/.gitconfig", "[user]\nname = Test\nemail = test@example.com\n[init]\ndefaultBranch = main\n")
        shutil.copy(self.home + "/.gitconfig", self.remote + "/.gitconfig")
        self.service = subprocess.Popen([HERE + "/fake_ssh.sh", "box", "exec python3 ~/.nightshift/nightshift.py serve"], env=self.env,
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        for _ in range(100):
            if os.path.exists(self.remote + "/.nightshift/sock"):
                break
            time.sleep(0.1)
        self.git("init", "-q")
        self.write(self.project + "/kept.txt", "one\n")
        self.write(self.project + "/gone.txt", "x\n")
        self.write(self.project + "/.gitignore", ".env\n")
        self.git("add", "-A")
        self.git("commit", "-qm", "first")
        self.git("remote", "add", "origin", "https://user:secret@example.com/api.git")
        self.write(self.project + "/kept.txt", "one\ntwo\n")
        os.unlink(self.project + "/gone.txt")
        self.write(self.project + "/new.txt", "new\n")
        self.write(self.project + "/.env", "KEY=1\n")
        self.transcript = "%s/.claude/projects/%s/%s.jsonl" % (self.home, self.project.replace("/", "-").replace("_", "-"), SID)
        os.makedirs(os.path.dirname(self.transcript))
        self.write(self.transcript, json.dumps({"type": "user", "cwd": self.project, "message": {"content": "remember plum"}}) + "\n")

    def tearDown(self):
        os.killpg(self.service.pid, signal.SIGKILL)
        self.service.wait()
        shutil.rmtree(self.root)

    @staticmethod
    def write(path, text):
        with open(path, "w") as fh:
            fh.write(text)

    @staticmethod
    def read(path):
        with open(path) as fh:
            return fh.read()

    def git(self, *args, where=None):
        return subprocess.run(["git", "-C", where or self.project, *args], env=self.env, check=True, capture_output=True, text=True).stdout.strip()

    def tool(self, *args, fails=False, stdin=""):
        p = subprocess.run([sys.executable, TOOL, "--json", *args], env=self.env, cwd=self.project, input=stdin, capture_output=True, text=True)
        self.assertEqual(p.stderr, "")
        lines = [json.loads(x) for x in p.stdout.splitlines()]
        self.assertEqual("error" in lines[-1], fails, lines)
        return lines[-1].get("done") or lines[-1].get("error") or lines[-1], "\n".join(x["say"] for x in lines if "say" in x)

    def there(self, script):
        return subprocess.run([HERE + "/fake_ssh.sh", "box", script], env=self.env, check=True, capture_output=True, text=True).stdout.strip()

    def test_there_and_back(self):
        before = self.git("status", "--porcelain"), self.git("rev-parse", "HEAD")
        done, said = self.tool("move", SID, "--message=finish the job")
        run = done["run"]
        self.assertEqual((run["kind"], run["dir"], run["state"]), ("moved", self.project, "working"))
        # The project arrived as it was, and stayed as it was here.
        copy = self.remote + "/code/api"
        self.assertEqual(self.read(copy + "/kept.txt"), "one\ntwo\n")
        self.assertEqual(self.read(copy + "/new.txt"), "new\n")
        self.assertFalse(os.path.exists(copy + "/gone.txt") or os.path.exists(copy + "/.env"))
        self.assertIn(".env", said)
        self.assertEqual(self.there("cd %s && git status --porcelain && git log --format=%%s && git branch --show-current" % self.project).split("\n")[-2:], ["first", "main"])
        self.assertEqual((self.git("status", "--porcelain"), self.git("rev-parse", "HEAD")), before)
        self.assertNotIn("secret", self.there("cat %s/.git/config" % self.project))
        # The copy knows the conversation and what to do next.
        text = self.read("%s/.claude/projects/p/%s.jsonl" % (self.remote, self.session(run)))
        self.assertIn("remember plum", text)
        self.assertIn("finish the job", text)
        self.assertIn("still working", self.tool("back", run["name"], fails=True)[0])
        # It works there, and comes back as a branch.
        self.there("cd %s && echo three >> kept.txt && git commit -qam third && echo loose > loose.txt" % self.project)
        self.tool("stop", run["name"])
        done, _ = self.tool("back", run["name"])
        self.assertEqual(self.git("show", done["branch"] + ":kept.txt"), "one\ntwo\nthree")
        self.assertEqual(self.git("show", done["branch"] + ":loose.txt"), "loose")
        self.assertEqual((self.git("status", "--porcelain"), self.git("rev-parse", "HEAD")), before)
        self.assertIn("remember plum", self.read("%s/%s.jsonl" % (os.path.dirname(self.transcript), done["session"])))
        self.assertEqual(self.tool("back", run["name"])[0]["branch"], done["branch"] + "-2")
        # A second move keeps what the copy there had.
        _, said = self.tool("move", SID)
        self.assertIn("refs/nightshift/backup/", said)
        ref = self.there("cd %s && git for-each-ref --format='%%(refname)' refs/nightshift/backup" % self.project)
        self.assertEqual(self.there("cd %s && git show %s:loose.txt" % (self.project, ref)), "loose")
        self.assertFalse(os.path.exists(copy + "/loose.txt"))

    def test_a_moved_session_is_named_after_its_conversation(self):
        with open(self.transcript, "a") as fh:
            fh.write(json.dumps({"type": "ai-title", "aiTitle": "Feed the fish", "sessionId": SID}) + "\n")
        self.assertEqual(self.tool("move", SID)[0]["run"]["name"], "feed-the-fish")
        self.tool("stop", "feed-the-fish")
        with open(self.transcript, "a") as fh:
            fh.write(json.dumps({"type": "custom-title", "customTitle": "Billing refactor", "sessionId": SID}) + "\n")
        run = self.tool("move", SID, "--message=nothing")[0]["run"]
        self.assertEqual(run["name"], "billing-refactor")           # the user's own title counts more
        self.assertIn("rename-me", self.tool("rename", run["name"], "Rename me")[0]["text"])

    def session(self, run):
        for _ in range(50):
            r = json.loads(self.there("echo '{\"op\":\"log\",\"id\":\"%s\"}' | python3 ~/.nightshift/nightshift.py call" % run["id"]))["ok"]["run"]
            if r.get("session"):
                return r["session"]
            time.sleep(0.2)

    def test_a_repository_nightshift_did_not_make_is_left_alone(self):
        self.there("mkdir -p %s && cd %s && git init -q && echo mine > mine.txt && git add . && git commit -qm mine" % (self.project, self.project))
        self.assertIn("did not put it there", self.tool("move", SID, fails=True)[0])
        self.assertEqual(self.read(self.remote + "/code/api/mine.txt"), "mine\n")
        _, said = self.tool("move", SID, "--replace")
        self.assertIn("refs/nightshift/backup/", said)

    def test_run_here_and_ignored_files(self):
        done, _ = self.tool("run", "--here", "--name", "tests", "--", "-v finish the tests")
        self.assertEqual((done["run"]["dir"], done["run"]["prompt"]), (self.project, "-v finish the tests"))
        self.assertEqual(self.read(self.remote + "/code/api/new.txt"), "new\n")
        self.tool("stop", "tests")
        _, said = self.tool("move", SID, "--with", self.project + "/.env")
        self.assertNotIn("changes of its own", said)        # nothing happened there since
        self.assertEqual(self.read(self.remote + "/code/api/.env"), "KEY=1\n")
        self.assertEqual(os.listdir(self.home + "/.ssh"), [])

    def test_the_list(self):
        self.tool("run", "--name", "one", "--", "decide it")
        self.tool("run", "--name", "every", "--when", "daily", "--limit", "30", "--", "nothing")
        for _ in range(50):
            p = subprocess.run([sys.executable, TOOL], env=self.env, capture_output=True, text=True, stdin=subprocess.DEVNULL)
            if "Needs you" in p.stdout:
                break
            time.sleep(0.2)
        self.assertRegex(p.stdout, r"(?s)Needs you\n  ✻ one .*About decide.*Schedules on .*  every .*Tasks\n  ✻ one ")
        self.assertEqual(self.tool("dismiss", "one")[0]["text"], "Dismissed one.")
        self.assertIn("no longer runs", self.tool("archive", "every")[0]["text"])

    def test_problems_are_told_apart(self):
        ask = '{"op": "state"}'
        self.assertIn("ok", self.tool("api", stdin=ask)[0])
        for host, kind in (("unreachable", "offline"), ("", "setup")):
            env = {**self.env, "NIGHTSHIFT_HOST": host, "XDG_CONFIG_HOME": "/nonexistent"}
            p = subprocess.run([sys.executable, TOOL, "--json", "api"], env=env, input=ask, capture_output=True, text=True)
            self.assertEqual(json.loads(p.stdout)["kind"], kind)


if __name__ == "__main__":
    unittest.main()
