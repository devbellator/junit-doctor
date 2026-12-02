const assert = require("node:assert/strict");
const test = require("node:test");
const { execFileSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { destinations } = require("../bin/handoff.cjs");

const terminal = path.resolve(__dirname, "../bin/terminal.cjs");
function render(status, filesScanned, findings = []) {
  const snapshot = { reportPath: "target/junit-doctor.json", result: {
    module: "test:example", filesScanned, findings, junit4TestOnJupiter: { status, reason: "Unknown engine" },
  } };
  return execFileSync(process.execPath, ["-e",
    'require(process.argv[1]).renderReport(JSON.parse(process.argv[2]), true)',
    terminal, JSON.stringify(snapshot)], { encoding: "utf8" });
}

test("unresolved and empty scans withhold the score", () => {
  const partial = render("skipped", 321);
  assert.match(partial, /Partial scan · score unavailable/);
  assert.match(partial, /No issues found by the completed checks/);
  assert.doesNotMatch(partial, /100/);
  assert.match(render("enabled", 0), /No Java test files/);
  assert.doesNotMatch(render("enabled", 0), /100/);
});

test("inapplicable engine check allows a complete clean score", () => {
  assert.match(render("not-applicable", 321), /100 \/ 100/);
});

test("distinct files determine the score and detailed output names every site", () => {
  const finding = { rule: "DiscardedAssertThat", file: "Test.java", line: 12, column: 8, message: "Chain an assertion." };
  const output = render("enabled", 4, [finding, { ...finding, line: 14 }]);
  assert.match(output, /75 \/ 100/);
  assert.match(output, /2 issues in 1 file · 2 errors/);
  assert.match(output, /Test.java:12:8/);
  assert.match(output, /Test.java:14:8/);
  assert.doesNotMatch(output, /\x1b|Enter to explore/);
});

test("the chooser recognizes both Cursor CLI names and ignores unrelated agent commands", t => {
  const root = mkdtempSync(path.join(tmpdir(), "junit-doctor-path-"));
  const bin = path.join(root, "bin");
  const originalPath = process.env.PATH;
  t.after(() => {
    process.env.PATH = originalPath;
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(bin);
  process.env.PATH = bin;
  const cursor = path.join(root, "cursor-agent");
  const primary = path.join(bin, "agent");
  const alias = path.join(bin, "cursor-agent");
  const codex = path.join(bin, "codex");
  const executables = () => destinations().map(choice => choice.executable);
  writeFileSync(cursor, "", { mode: 0o755 });
  writeFileSync(codex, "", { mode: 0o755 });
  symlinkSync(cursor, primary);
  assert.deepEqual(executables(), [primary, codex, undefined]);
  symlinkSync(cursor, alias);
  assert.deepEqual(executables(), [primary, codex, undefined]);
  unlinkSync(primary);
  assert.deepEqual(executables(), [alias, codex, undefined]);
  writeFileSync(primary, "", { mode: 0o755 });
  assert.deepEqual(executables(), [alias, codex, undefined]);
  unlinkSync(alias);
  assert.deepEqual(executables(), [codex, undefined]);
  unlinkSync(codex);
  assert.deepEqual(destinations(), [{ label: "Show prompt for another tool" }]);
});
