# JUnit Doctor

Scan a Maven project for missed JUnit tests, ineffective assertions and opportunities for clearer failure messages.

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

In a terminal, the scan shows progress, a score per module and findings grouped by rule. Press **Enter** to explore, **↑/↓** to select a rule, and **Enter** to inspect a finding. You'll see the Java source at that location, why it was flagged and a suggested fix. For example, a comparison such as `assertEquals(true, cart.isEmpty());` shows `assertTrue(cart.isEmpty());` as its suggested fix. When a check needs an expected value that only the test author knows, the preview explains how to choose it.

Use **↑/↓** to step through locations and **PgUp/PgDn** to scroll a long preview. **Esc** goes back and **q** quits. A clean run exits immediately. Pipes and CI print the locations directly.

Press **f** to review the fix request. From a finding this selects one location, from the rule list it selects that rule in the highlighted module, and from the summary it selects all findings. The preview shows the number you'll send. Use **←/→** to read each selected finding.

**Cursor CLI** is selected by default when installed. Press **Enter** to send the findings, source excerpts and guidance to it in your Maven project. **↑/↓** chooses another tool and **Esc** goes back without sending.

The chooser detects supported commands on your PATH. It recognizes Cursor CLI by its official `agent` link or the `cursor-agent` command. Codex (`codex`), Claude Code (`claude`) and VS Code Chat (`code`) also receive the fix request directly. Choose **Cursor IDE** (`cursor`) to open the Maven project with the fix request prefilled in Cursor chat. Review it and press **Send**. IntelliJ IDEA (`idea`) opens the project and prints the request to paste into chat. **Show prompt for another tool** is always available. Multi-finding requests save the selection beside the Maven report so your IDE can read it after JUnit Doctor exits.

Review the edits in your editor’s Source Control view or with `git diff`, then rerun `junit-doctor` to refresh the report.

File health is the percentage of scanned Java test files with zero findings, rounded down. Each affected file counts once. An empty scope has no score. If a JUnit 4-only test is present and the scanner cannot establish the runner configuration, the report shows a partial scan and withholds the score. Warnings about clearer assertions can occur in passing tests.

A normal run scans all configured test roots and saves each module's diagnostics to its build directory, normally `target/junit-doctor.json`. To review changed test files, use `junit-doctor --scope files --base main`. This checks the working-tree contents of files changed since the merge base with `main`, including staged and unstaged edits. It reports every finding in those files, including pre-existing ones. Add `--include-untracked` to include new, untracked files. A scoped run writes `target/junit-doctor-files.json` separately. Use `--ci` to return a failing exit code for findings.

## Checks

| Rule | Evidence required | Repair |
| --- | --- | --- |
| `JUnit4TestOnJupiter` | A method has `org.junit.Test`, lacks a direct or composed Jupiter test annotation, and the engine selection is known to be Jupiter alone. | Migrate the test to Jupiter, including any JUnit 4 expected-exception or lifecycle semantics, or run the intended Vintage engine. |
| `DiscardedAssertThat` | A standalone expression statement resolves to an AssertJ core `assertThat` call. Assigned results, chained assertions, unrelated helpers and the delegating `AssertProvider` overload are accepted. | Chain the assertion that expresses the expected result. |
| `MissingExceptionExpectation` | A Jupiter test ends with a single-operation try block and a single catch that directly asserts on the caught variable using JUnit or a recognized AssertJ assertion. The normal return path reaches the end of the test. | Use `assertThrows(Expected.class, operation)` and inspect the returned exception. |
| `JUnitJupiterTestNoPrivateModifier` | PMD identifies a private Jupiter test declaration. | Remove the private modifier so Jupiter can discover it. |
| `SimplifiableTestAssertion` | PMD recognizes a JUnit assertion with a more specific equivalent. | Use the suggested assertion to improve failure diagnostics. |

The scanner reads Maven’s configured test compile roots, including nonstandard directories. It scans test helpers as well as discoverable test classes. The exception rule recognizes a deliberately narrow pattern. Multi-statement operations, arbitrary assertion wrappers, nested control flow and try-with-resources need separate analysis. PMD line suppression works with `// NOPMD` on the reported line.

The engine check reads the default Surefire test execution’s engine include list when a Jupiter engine is resolved. Mixed selections make this check inapplicable. Implicit engine discovery, exclusion filters and custom provider/execution configurations can leave it skipped. For builds where you know the effective engine IDs, declare them with the CLI’s `--engines` flag. This declares the runner selection to the doctor without changing Surefire. With implicit discovery, the scanner first looks for JUnit 4-only test annotations. If it finds none, the engine check is inapplicable. The other rules always run.

## Reproduce the verification

From this directory, run the integration suite with Python 3 and Maven available. It installs the plugin, builds fresh consumer modules in a temporary directory, executes Surefire, invokes the published Maven goal coordinates locally, and checks diagnostics and exit codes.

```sh
python3 verify.py
node --test verification/terminal.test.cjs
python3 verification/handoff.py
```

The sample uses Java 17 source, Surefire 3.5.4, JUnit Jupiter/Vintage 5.12.2, JUnit 4.13.2 and AssertJ 3.27.3. The captured run used Maven 3.9.16 and JDK 26.0.2. The fixture uses a custom `spec/` test source root. The optional `--local-repo PATH` and `--offline` flags support an isolated, prewarmed Maven repository. New evidence is written to `target/verification/` by default.

[Recorded fixture results](verification/results.json) · [Jupiter findings with exact source locations](verification/jupiter.json) · [Original fixture](fixtures/sample/spec/example/BrokenTest.java) · [Repaired fixture](fixtures/repaired/BrokenTest.java)

The CLI bundles the released scanner in `lib/`. When changing the scanner, build it with `mvn clean package`, copy the versioned plugin JAR from `target/` to `lib/`, and keep `scannerVersion` in `package.json` aligned with the POM. Run `npm pack` to package the CLI.
