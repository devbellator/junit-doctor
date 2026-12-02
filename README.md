# JUnit Doctor

Find JUnit tests that Jupiter skips, AssertJ assertions that check nothing, and exception tests that pass when no exception is thrown.

## Quick start

Run this anywhere inside your Maven project:

```sh
npx devbellator/junit-doctor
```

JUnit Doctor finds the nearest `pom.xml`, compiles the test sources, and prints each finding with its file and line number. Each scanned module also gets a `target/junit-doctor.json` report. The first run downloads the scanner and any missing Maven dependencies.

To scan a project from another directory, pass its path:

```sh
npx devbellator/junit-doctor ./backend
```

### Install once

```sh
npm install -g devbellator/junit-doctor
```

Then run `junit-doctor` inside a Maven project, or `junit-doctor ./backend` from its parent directory.

Requires macOS or Linux, Git, Node.js 18+ with npm, a project-compatible JDK 17+, and Maven 3.9.9+ in the 3.9 series or a compatible Maven wrapper. npm fetches the CLI and its bundled scanner directly from this GitHub repo. The CLI installs the scanner in your local Maven repository.

### Run in CI

Use `--ci` to fail on any finding.

```sh
npx --yes devbellator/junit-doctor --ci
```

If engine selection is implicit and you know the project only runs Jupiter, declare it with `junit-doctor --engines junit-jupiter`. Use `--help` for the supported options.

### Maven-only invocation

From the plugin source directory, run `mvn install` once. From a consumer project, run:

```sh
mvn test-compile dev.junitdoctor:junit-doctor-maven-plugin:0.1.0:scan
```

Use `-DjunitDoctor.failOnFindings=true` to gate CI. Analysis errors fail either mode. Consume the report from a successful scan or an explicit findings-gate failure. An earlier report can still exist if Maven or PMD aborts.

## Checks

| Rule | Evidence required | Repair |
| --- | --- | --- |
| `JUnit4TestOnJupiter` | A method has `org.junit.Test`, lacks a direct or composed Jupiter test annotation, and the engine selection is known to be Jupiter alone. | Migrate the test to Jupiter, including any JUnit 4 expected-exception or lifecycle semantics, or run the intended Vintage engine. |
| `DiscardedAssertThat` | A standalone expression statement resolves to an AssertJ core `assertThat` call. Assigned results, chained assertions, unrelated helpers and the delegating `AssertProvider` overload are accepted. | Chain the assertion that expresses the expected result. |
| `MissingExceptionExpectation` | A Jupiter test ends with a single-operation try block and a single catch that directly asserts on the caught variable using JUnit or a recognized AssertJ assertion. The normal return path reaches the end of the test. | Use `assertThrows(Expected.class, operation)` and inspect the returned exception. |

The scanner reads Maven’s configured test compile roots, including nonstandard directories. It scans test helpers as well as discoverable test classes. The exception rule recognizes a deliberately narrow pattern. Multi-statement operations, arbitrary assertion wrappers, nested control flow and try-with-resources need separate analysis. PMD line suppression works with `// NOPMD` on the reported line.

The engine check reads the default Surefire test execution’s engine include list when a Jupiter engine is resolved. Mixed selections make this check inapplicable. Implicit engine discovery, exclusion filters and custom provider/execution configurations can leave it skipped. For builds where you know the effective engine IDs, pass `-DjunitDoctor.engines=junit-jupiter` or `-DjunitDoctor.engines=junit-jupiter,junit-vintage`. This declares the runner selection to the doctor without changing Surefire. The other rules always run.

## Reproduce the verification

From this directory, run the integration suite with Python 3 and Maven available. It installs the plugin, builds fresh consumer modules in a temporary directory, executes Surefire, invokes the published Maven goal coordinates locally, and checks diagnostics and exit codes.

```sh
python3 verify.py
```

The sample uses Java 17 source, Surefire 3.5.4, JUnit Jupiter/Vintage 5.12.2, JUnit 4.13.2 and AssertJ 3.27.3. The captured run used Maven 3.9.16 and JDK 26.0.2. The fixture uses a custom `spec/` test source root. The optional `--local-repo PATH` and `--offline` flags support an isolated, prewarmed Maven repository. New evidence is written to `target/verification/` by default.

[Recorded fixture results](verification/results.json) · [Jupiter findings with exact source locations](verification/jupiter.json) · [Original fixture](fixtures/sample/spec/example/BrokenTest.java) · [Repaired fixture](fixtures/repaired/BrokenTest.java)

This release performs a full test-source scan per Maven module. Git-baseline comparison and a numerical score remain outside this version.

The CLI bundles the released scanner in `lib/`. When changing the scanner, build it with `mvn package`, copy the versioned plugin JAR from `target/` to `lib/`, and keep `scannerVersion` in `package.json` aligned with the POM. Run `npm pack` to package the CLI.
