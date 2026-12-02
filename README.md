# JUnit Doctor

Find JUnit tests that Jupiter skips, AssertJ assertions that check nothing, and exception tests that pass when no exception is thrown.

## Quick start

Install once:

```sh
npm install -g devbellator/junit-doctor
```

In your Maven project directory, run:

```sh
junit-doctor
```

JUnit Doctor finds the nearest `pom.xml` and scans the Java test sources. The first run may download Maven dependencies. Requires macOS or Linux, Git, Node.js 18+ with npm, a project-compatible JDK 17+, and Maven 3.9.9+ or a compatible Maven wrapper.

## Reading the report

Each Maven module gets a score and a count for each check. Findings include the file, line, and suggested fix. The score is the percentage of scanned files with zero findings from the checks that ran, rounded down. Multiple findings in one file count as one affected file. A module with no Java test files shows `N/A`.

When the scanner cannot determine whether Jupiter is the only engine, it marks the engine check as skipped and shows why. Read the number of checks alongside the score. The full machine-readable diagnostics are in each module's build directory, normally `target/junit-doctor.json`.

## Checks

| Rule | Evidence required | Repair |
| --- | --- | --- |
| `JUnit4TestOnJupiter` | A method has `org.junit.Test`, lacks a direct or composed Jupiter test annotation, and the engine selection is known to be Jupiter alone. | Migrate the test to Jupiter, including any JUnit 4 expected-exception or lifecycle semantics, or run the intended Vintage engine. |
| `DiscardedAssertThat` | A standalone expression statement resolves to an AssertJ core `assertThat` call. Assigned results, chained assertions, unrelated helpers and the delegating `AssertProvider` overload are accepted. | Chain the assertion that expresses the expected result. |
| `MissingExceptionExpectation` | A Jupiter test ends with a single-operation try block and a single catch that directly asserts on the caught variable using JUnit or a recognized AssertJ assertion. The normal return path reaches the end of the test. | Use `assertThrows(Expected.class, operation)` and inspect the returned exception. |

The scanner reads Maven’s configured test compile roots, including nonstandard directories. It scans test helpers as well as discoverable test classes. The exception rule recognizes a deliberately narrow pattern. Multi-statement operations, arbitrary assertion wrappers, nested control flow and try-with-resources need separate analysis. PMD line suppression works with `// NOPMD` on the reported line.

The engine check reads the default Surefire test execution’s engine include list when a Jupiter engine is resolved. Mixed selections make this check inapplicable. Implicit engine discovery, exclusion filters and custom provider/execution configurations can leave it skipped. For builds where you know the effective engine IDs, declare them with the CLI’s `--engines` flag. This declares the runner selection to the doctor without changing Surefire. The other rules always run.

## Reproduce the verification

From this directory, run the integration suite with Python 3 and Maven available. It installs the plugin, builds fresh consumer modules in a temporary directory, executes Surefire, invokes the published Maven goal coordinates locally, and checks diagnostics and exit codes.

```sh
python3 verify.py
```

The sample uses Java 17 source, Surefire 3.5.4, JUnit Jupiter/Vintage 5.12.2, JUnit 4.13.2 and AssertJ 3.27.3. The captured run used Maven 3.9.16 and JDK 26.0.2. The fixture uses a custom `spec/` test source root. The optional `--local-repo PATH` and `--offline` flags support an isolated, prewarmed Maven repository. New evidence is written to `target/verification/` by default.

[Recorded fixture results](verification/results.json) · [Jupiter findings with exact source locations](verification/jupiter.json) · [Original fixture](fixtures/sample/spec/example/BrokenTest.java) · [Repaired fixture](fixtures/repaired/BrokenTest.java)

The CLI bundles the released scanner in `lib/`. When changing the scanner, build it with `mvn package`, copy the versioned plugin JAR from `target/` to `lib/`, and keep `scannerVersion` in `package.json` aligned with the POM. Run `npm pack` to package the CLI.
