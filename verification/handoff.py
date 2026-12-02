"""Exercise the installed CLI in a terminal against a Maven project and a local stand-in for Codex."""
import json
import os
from pathlib import Path
import pty
import select
import shutil
import subprocess
import sys
import tempfile
import time

repository = Path(__file__).resolve().parents[1]
doctor = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else repository / "bin/junit-doctor.cjs"
source = """package example;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class ExampleTest {
    @Test void first() {
        assertEquals(true, "first".length() > 0);
    }
    @Test void second() {
        assertEquals(true, "second".length() > 0);
    }
    @Test private void invisible() {}
}
"""


def interact(project, env, steps):
    master, slave = pty.openpty()
    with subprocess.Popen([doctor], cwd=project, env=env, stdin=slave, stdout=slave, stderr=slave) as proc:
        os.close(slave)
        pending = b""
        try:
            for marker, key in steps:
                deadline = time.monotonic() + 60
                while marker not in pending:
                    if time.monotonic() >= deadline or not select.select([master], [], [], 1)[0]:
                        if proc.poll() is not None or time.monotonic() >= deadline:
                            raise AssertionError((marker, pending[-2000:]))
                        continue
                    chunk = os.read(master, 8192)
                    assert chunk, (marker, pending[-2000:])
                    pending += chunk
                pending = pending.split(marker, 1)[1]
                os.write(master, key)
            assert proc.wait(timeout=15) == 0
        finally:
            if proc.poll() is None:
                proc.kill()
            os.close(master)


with tempfile.TemporaryDirectory() as folder:
    temp = Path(folder)
    project = temp / "Maven fixture"
    test = project / "spec/example/ExampleTest.java"
    test.parent.mkdir(parents=True)
    test.write_text(source)
    (project / ".gitignore").write_text("target/\n")
    shutil.copyfile(repository / "fixtures/sample/pom.xml", project / "pom.xml")
    agent = temp / "codex"
    agent.write_text("""#!/usr/bin/env python3
import json, os, sys, termios
from pathlib import Path
assert sys.argv[1] == "--" and len(sys.argv) == 3
assert termios.tcgetattr(0)[3] & termios.ICANON
assert Path.cwd() == Path(os.environ["PROJECT"]).resolve()
data = sys.argv[2].split("\\n\\n", 1)[1]
if data.startswith("{"):
    groups = [json.loads(data)]
    finding, = groups[0]["sites"]
    assert finding["file"] == "spec/example/ExampleTest.java" and finding["line"] == 9
    path = Path(finding["file"])
    path.write_text(path.read_text().replace('assertEquals(true, "second"', 'assertTrue("second"'))
else:
    manifest = json.loads(data[data.index('"'):-1])
    groups = json.loads(Path(manifest).read_text())
Path(os.environ["CAPTURE"]).write_text(json.dumps(groups))
""")
    agent.chmod(0o755)
    capture = temp / "capture.json"
    env = {**os.environ, "PATH": str(temp) + os.pathsep + os.environ["PATH"], "TERM": "xterm",
           "CAPTURE": str(capture), "PROJECT": str(project)}
    env.pop("CI", None)

    def run(*args):
        return subprocess.check_output(args, cwd=project, env=env, text=True)

    def git(*args):
        return run("git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", *args)

    git("init", "-q")
    git("add", ".")
    git("commit", "-qm", "Fixture")
    summary = b"f to fix all findings"
    rules = b"f fix selected rule"
    detail = b"f fix this finding"
    interact(project, env, [(summary, b"f")])
    assert sorted(len(g["sites"]) for g in json.loads(capture.read_text())) == [1, 2]
    interact(project, env, [(summary, b"\r"), (rules, b"\x1b[B"), (rules, b"f")])
    group, = json.loads(capture.read_text())
    assert group["rule"] == "SimplifiableTestAssertion" and len(group["sites"]) == 2
    interact(project, env, [(summary, b"\r"), (rules, b"\x1b[B"), (rules, b"\r"),
                            (detail, b"\x1b[B"), (b"2 of 2", b"f")])
    assert git("diff", "--name-only").strip() == "spec/example/ExampleTest.java"
    assert not git("diff", "--cached", "--name-only")
    assert test.read_text() == source.replace('assertEquals(true, "second"', 'assertTrue("second"')
    run("mvn", "-q", "-Dtest=ExampleTest", "test")
    output = run(doctor)
    assert "2 issues in 1 file" in output and "ExampleTest.java:6:" in output
    assert "ExampleTest.java:9:" not in output
    print("Report, rule and single-finding handoffs passed. The fixture has one unstaged edit, passing tests and one fewer finding.")
