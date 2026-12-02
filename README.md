# JUnit Doctor 0.1.0

A Maven plugin that scans a module’s Java test sources for three ways a test can appear green without checking the intended behavior. The scan uses PMD 7.30.0 and the module’s resolved test classpath. It writes compiler-style diagnostics to the terminal and a JSON report to the module’s build directory.

## Quick start

From the directory containing your project's `pom.xml`, download and run JUnit Doctor with one command.

```sh
npx --yes https://github.com/devbellator/junit-doctor/releases/download/v0.1.0/junit-doctor-0.1.0.tgz
```

Requires macOS or Linux, Node.js 18+ with npm, Maven 3.9.9+ in the 3.9 series (or a compatible project wrapper), and a project-compatible JDK 17+.

### Install the short command

Install the same release once, then use `junit-doctor` in your Maven projects.

```sh
npm install --global https://github.com/devbellator/junit-doctor/releases/download/v0.1.0/junit-doctor-0.1.0.tgz
junit-doctor
```

To try it on the included fixture, run `(cd fixtures/sample && junit-doctor)` from the clone. The Jupiter-only fixture produces four findings across three rules.

The CLI installs the bundled scanner into your configured local Maven repository, compiles the project's test sources and scans them. It uses the project's `./mvnw` when present, otherwise `mvn` on your PATH. Use a JDK compatible with the project. The first run may download Maven dependencies. Findings appear in the terminal and in each scanned module's `target/junit-doctor.json`.

### Run in CI

Use `--ci` to fail on any finding.

```sh
junit-doctor --ci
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

To build the distributable CLI from source, run `npm pack` from this directory. It packages the launcher, Maven plugin JAR and POM into `junit-doctor-0.1.0.tgz`.
