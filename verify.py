"""Install the plugin and verify its Maven contract against isolated consumer projects."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
SCANNER_VERSION = json.loads((ROOT / "package.json").read_text())["scannerVersion"]
GOAL = f"dev.junitdoctor:junit-doctor-maven-plugin:{SCANNER_VERSION}:scan"
BROKEN = "spec/example/BrokenTest.java"
EXPECTED = [
    ("JUnit4TestOnJupiter", 8),
    ("DiscardedAssertThat", 13),
    ("MissingExceptionExpectation", 18),
    ("MissingExceptionExpectation", 27),
]


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local-repo", type=Path, help="Override Maven's local repository")
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--evidence", type=Path, default=ROOT / "target/verification")
    args = parser.parse_args()
    evidence = args.evidence.resolve()
    evidence.mkdir(parents=True, exist_ok=True)
    mvn = ["mvn", "-B", "-ntp"]
    if args.local_repo:
        mvn += [f"-Dmaven.repo.local={args.local_repo.resolve()}"]
    if args.offline:
        mvn += ["-o"]

    def run(name, directory, goals, expected_exit=0):
        proc = subprocess.run(mvn + goals, cwd=directory, text=True, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, timeout=300)
        (evidence / f"{name}.log").write_text(proc.stdout, encoding="utf-8")
        require(proc.returncode == expected_exit, f"{name}: exit {proc.returncode}\n{proc.stdout[-5000:]}")
        return proc.stdout

    run("install", ROOT, ["install"])
    results = []
    with tempfile.TemporaryDirectory() as tmp:
        def fixture(name):
            path = Path(tmp) / name
            shutil.copytree(ROOT / "fixtures/sample", path, ignore=shutil.ignore_patterns("target"))
            return path

        def check(name, directory, options, expected, policy, *, gate=False, files=2):
            goals = ["test", GOAL] + options
            if gate:
                goals.append("-DjunitDoctor.failOnFindings=true")
            exit_code = int(gate and bool(expected))
            log = run(name, directory, goals, exit_code)
            report = json.loads((directory / "target/junit-doctor.json").read_text())
            require(report["schemaVersion"] == 1 and report["filesScanned"] == files, name)
            require(report["junit4TestOnJupiter"]["status"] == policy, f"{name}: {report}")
            actual = [(f["rule"], f["line"]) for f in report["findings"]]
            require(actual == expected, f"{name}: {actual} != {expected}")
            for f in report["findings"]:
                require(f["file"] == BROKEN and f["column"] > 0 and f["endLine"] >= f["line"], name)
                require(f"[{f['rule']}]" in log, f"{name}: missing terminal diagnostic")
            tests = [t.get("name") for xml in (directory / "target/surefire-reports").glob("TEST-*.xml")
                     for t in ET.parse(xml).iter("testcase")]
            if expected:
                require("passesOnNormalReturn" in tests and "discardedAssertion" in tests, name)
            require(("legacyOnly" in tests) == (name == "mixed"), f"{name}: {tests}")
            (evidence / f"{name}.json").write_text(json.dumps(report, indent=2) + "\n")
            results.append(dict(case=name, mavenExit=exit_code, findings=len(actual),
                                engineCheck=policy, surefireTests=sorted(tests)))
            print(f"{name}: {len(actual)} findings, engine check {policy}, Maven exit {exit_code}", flush=True)

        check("jupiter", fixture("jupiter"), [], EXPECTED, "enabled")
        check("mixed", fixture("mixed"), ["-Pmixed"], EXPECTED[1:], "not-applicable")
        check("unspecified", fixture("unspecified"), ["-Pimplicit"], EXPECTED[1:], "skipped")
        check("explicit", fixture("explicit"), ["-Pimplicit", "-DjunitDoctor.engines=junit-jupiter"],
              EXPECTED, "enabled")
        check("gated", fixture("gated"), [], EXPECTED, "enabled", gate=True)
        clean = fixture("clean")
        (clean / BROKEN).unlink()
        check("clean", clean, [], [], "enabled", gate=True, files=1)

        repaired = fixture("repaired")
        shutil.copyfile(ROOT / "fixtures/repaired/BrokenTest.java", repaired / BROKEN)
        run("repaired-scan", repaired, ["test-compile", GOAL, "-DjunitDoctor.failOnFindings=true"])
        cleaned = json.loads((repaired / "target/junit-doctor.json").read_text())
        require(cleaned["findings"] == [], "Repairs should clear all findings")
        run("repaired-test", repaired, ["test"], expected_exit=1)
        suite = ET.parse(repaired / "target/surefire-reports/TEST-example.BrokenTest.xml")
        failures = {case.get("name") for case in suite.iter("testcase") if case.find("failure") is not None}
        require(failures == {"passesOnNormalReturn", "passesOnNormalReturnWithAssertJ"}, str(failures))
        require("legacyOnly" in {case.get("name") for case in suite.iter("testcase")}, "Migrated test discovery")
        results.append(dict(case="repaired", scanExit=0, findings=0, surefireExit=1, failingTests=sorted(failures)))

        broader = fixture("broader")
        new_file = "spec/example/AssertionDiagnosticsTest.java"
        shutil.copyfile(ROOT / "fixtures/AssertionDiagnosticsTest.java", broader / new_file)
        manifest = broader / "selected"
        manifest.write_text(str(broader / new_file))
        run("changed-files", broader, ["test-compile", GOAL, f"-DjunitDoctor.selectedFiles={manifest}"])
        scoped = json.loads((broader / "target/junit-doctor-files.json").read_text())
        require(scoped["scope"] == "files" and scoped["filesScanned"] == 1, str(scoped))
        require([(f["file"], f["rule"], f["line"]) for f in scoped["findings"]] == [
            (new_file, "JUnitJupiterTestNoPrivateModifier", 8),
            (new_file, "SimplifiableTestAssertion", 9),
        ], str(scoped))
        require(not (broader / "target/junit-doctor.json").exists(), "Scoped scan replaced full report")
        results.append(dict(case="changed-files", findings=len(scoped["findings"]), files=1))

        reactor = Path(tmp) / "reactor"
        reactor.mkdir()
        snapshots = reactor / "console"
        snapshots.mkdir()
        (reactor / "pom.xml").write_text("""<project><modelVersion>4.0.0</modelVersion>
          <groupId>fixture</groupId><artifactId>parent</artifactId><version>1</version><packaging>pom</packaging>
          <modules><module>left</module><module>right</module></modules></project>""")
        for module in ("left", "right"):
            directory = fixture("reactor/" + module)
            pom = directory / "pom.xml"
            pom.write_text(pom.read_text().replace("<artifactId>sample", "<artifactId>" + module)
                           .replace(">UTF-8<", ">ISO-8859-1<")
                           .replace("<testSourceDirectory>", "<directory>../build/" + module + "</directory><testSourceDirectory>"))
            test = directory / BROKEN
            test.write_text(test.read_text().replace("assertThat(2 + 2);", f'assertThat("café {module}");'),
                            encoding="iso-8859-1")
        run("module-previews", reactor, ["test-compile", GOAL, "-DjunitDoctor.previewSource=true",
                                          f"-DjunitDoctor.consoleDirectory={snapshots}"])
        reports = [json.loads(path.read_text()) for path in snapshots.glob("*.json")]
        for module in ("left", "right"):
            console, = [r for r in reports if r["result"]["module"] == "dev.junitdoctor.fixtures:" + module]
            require(console["sourceLines"][BROKEN]["13"].strip() == f'assertThat("café {module}");', str(console))
            require(len(console["sourceLines"][BROKEN]) == 12, "Snapshot must contain just the reported lines")
            report = Path(console["reportPath"])
            require(report.resolve().parent == (reactor / "build" / module).resolve(), str(report))
            require(json.loads(report.read_text()) == console["result"], "Saved report changed with source previews")
        results.append(dict(case="module-previews", modules=2, encoding="ISO-8859-1"))

        implicit_clean = fixture("implicit-clean")
        (implicit_clean / BROKEN).unlink()
        valid = implicit_clean / "spec/example/ValidTest.java"
        valid.write_text(valid.read_text().replace("@org.junit.Test", ""))
        check("implicit-clean", implicit_clean, ["-Pimplicit"], [], "not-applicable", files=1)

        invalid = fixture("malformed")
        (invalid / BROKEN).write_text("package example; class {")
        log = run("malformed", invalid, [GOAL], expected_exit=1)
        require("JUnit Doctor scan failed" in log and not (invalid / "target/junit-doctor.json").exists(),
                "PMD parse failure should fail the scan")
        results.append(dict(case="malformed", mavenExit=1, scanError=True))
    (evidence / "results.json").write_text(json.dumps(results, indent=2) + "\n")
    print(f"Verified {len(results)} cases. Evidence in {evidence}")


if __name__ == "__main__":
    main()
