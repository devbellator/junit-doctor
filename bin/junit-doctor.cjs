#!/usr/bin/env node
const { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { version, scannerVersion } = require("../package.json");

const usage = `Usage: junit-doctor [directory] [--ci] [--engines <ids>]
Scan the nearest Maven project, starting at directory or the current folder.

  --ci             Fail the build if the scan finds any issue
  --engines <ids>  Declare the effective JUnit engine IDs (comma-separated)
  --version        Print the JUnit Doctor version
  --help           Show this help`;

const checks = [
  ["JUnit4TestOnJupiter", "JUnit 4 tests skipped by Jupiter"],
  ["DiscardedAssertThat", "AssertJ assertions with no check"],
  ["MissingExceptionExpectation", "Exception tests that can pass without throwing"],
];

function printReport({ result, reportPath }) {
  const { module, filesScanned, findings, junit4TestOnJupiter: engine } = result;
  const affected = new Set(findings.map(f => f.file)).size;
  const scope = engine.status === "enabled" ? "3/3 checks ran" : "2/3 checks ran";
  const score = filesScanned ? `${Math.floor(100 * (filesScanned - affected) / filesScanned)}/100` : "N/A";
  console.log(`\nJUnit Doctor · ${module}`);
  console.log(`Score ${score}   |   ${scope}   |   Files scanned: ${filesScanned}   |   Findings: ${findings.length}`);
  if (!filesScanned) {
    console.log("No Java test files to score.");
  }
  for (const [rule, label] of checks) {
    if (rule === "JUnit4TestOnJupiter" && engine.status !== "enabled") {
      console.log(`  ${label}: ${engine.status.replace("-", " ")} — ${engine.reason}`);
      continue;
    }
    const matches = findings.filter(f => f.rule === rule);
    console.log(`  ${label}: ${matches.length}`);
    for (const f of matches) {
      console.log(`    ${f.file}:${f.line}:${f.column}  ${f.message}`);
    }
  }
  console.log(`Report: ${reportPath}`);
}

function main(args) {
  const options = [];
  let directory;
  let ci = false;
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--help":
        console.log(usage);
        return 0;
      case "--version":
        console.log(version);
        return 0;
      case "--ci":
        ci = true;
        break;
      case "--engines": {
        const ids = args[++i];
        if (!ids || !/^[\w.][\w.-]*(,[\w.][\w.-]*)*$/.test(ids)) {
          console.error("--engines requires a comma-separated list such as junit-jupiter,junit-vintage");
          return 2;
        }
        options.push(`-DjunitDoctor.engines=${ids}`);
        break;
      }
      default:
        if (!args[i].startsWith("-") && directory === undefined) {
          directory = args[i];
          break;
        }
        console.error(`Unknown option: ${args[i]}\n${usage}`);
        return 2;
    }
  }

  const start = path.resolve(directory ?? ".");
  if (!statSync(start, { throwIfNoEntry: false })?.isDirectory()) {
    console.error(`Directory does not exist or is not a folder: ${start}`);
    return 2;
  }
  let project = start;
  while (!statSync(path.join(project, "pom.xml"), { throwIfNoEntry: false })?.isFile()) {
    const parent = path.dirname(project);
    if (parent === project) {
      console.error(`No pom.xml found in ${start} or its parents. Pass the Maven project folder: junit-doctor <directory>`);
      return 2;
    }
    project = parent;
  }
  const root = path.resolve(__dirname, "..");
  const artifact = "junit-doctor-maven-plugin";
  const jar = path.join(root, "lib", `${artifact}-${scannerVersion}.jar`);
  if (!existsSync(jar)) {
    console.error("The installed package is missing its scanner JAR. Reinstall JUnit Doctor.");
    return 1;
  }
  const wrapper = path.join(project, "mvnw");
  const maven = existsSync(wrapper) ? wrapper : "mvn";
  function runMaven(goals) {
    const child = spawnSync(maven, goals, { cwd: project, stdio: "inherit" });
    if (child.error) {
      console.error(`Could not start ${maven}: ${child.error.message}`);
    }
    return child.status ?? 1;
  }
  console.log(`Scanning Maven project in ${project}…`);
  const installed = runMaven(["-N", "-q", "org.apache.maven.plugins:maven-install-plugin:3.1.4:install-file",
    `-Dfile=${jar}`, `-DpomFile=${path.join(root, "pom.xml")}`]);
  if (installed !== 0) return installed;

  const scratch = mkdtempSync(path.join(tmpdir(), "junit-doctor-"));
  try {
    const status = runMaven(["-q", "test-compile", `dev.junitdoctor:${artifact}:${scannerVersion}:scan`,
      `-DjunitDoctor.consoleDirectory=${scratch}`, ...options]);
    if (status !== 0) return status;
    const reports = readdirSync(scratch).map(name => JSON.parse(readFileSync(path.join(scratch, name), "utf8")));
    if (!reports.length) {
      console.error("Maven completed without producing a JUnit Doctor report.");
      return 1;
    }
    reports.sort((a, b) => a.result.module.localeCompare(b.result.module));
    reports.forEach(printReport);
    return ci && reports.some(report => report.result.findings.length > 0) ? 1 : 0;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

process.exitCode = main(process.argv.slice(2));
