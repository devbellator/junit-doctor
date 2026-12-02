#!/usr/bin/env node
const { closeSync, existsSync, openSync, mkdirSync, writeFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { version, scannerVersion } = require("../package.json");

const usage = `Usage: junit-doctor [directory] [options]
Scan the nearest Maven project, starting at directory or the current folder.

  --scope files    Scan changed Java test files since the Git merge base
  --base <ref>     Compare against this branch or commit in Git file scope
  --include-untracked  Include untracked Java test files in Git file scope
  --ci             Fail the build if the scan finds any issue
  --engines <ids>  Declare the effective JUnit engine IDs (comma-separated)
  --version        Print the JUnit Doctor version
  --help           Show this help`;

const { selectedFiles } = require("./git-files.cjs");
const { destinations, handoff } = require("./handoff.cjs");
const { browse, count, interactive, renderReport, startProgress } = require("./terminal.cjs");

async function main(args) {
  const options = [];
  let directory;
  let ci = false, scope = "full", base, untracked = false;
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
      case "--scope":
        scope = args[++i];
        if (!["full", "files"].includes(scope)) throw new Error("--scope expects full or files");
        break;
      case "--base":
        base = args[++i];
        if (!base || base.startsWith("-")) throw new Error("--base requires a Git ref");
        break;
      case "--include-untracked":
        untracked = true;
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

  if ((base || untracked) && scope !== "files") throw new Error("--base and --include-untracked require --scope files");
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
  const scratch = mkdtempSync(path.join(tmpdir(), "junit-doctor-"));
  const snapshots = path.join(scratch, "reports");
  const log = path.join(scratch, "maven.log");
  const tty = !ci && interactive();
  if (tty) options.push("-DjunitDoctor.previewSource=true");
  const started = Date.now();
  async function runMaven(goals, label) {
    const fd = openSync(log, "w");
    const stop = startProgress(label, tty);
    try {
      const status = await new Promise((resolve, reject) => {
        const child = spawn(maven, goals, { cwd: project, stdio: ["ignore", fd, fd] });
        child.once("error", reject);
        child.once("close", (code, signal) => resolve(code ?? (signal === "SIGINT" ? 130 : 1)));
      });
      if (status) process.stderr.write(readFileSync(log));
      return status;
    } finally {
      stop();
      closeSync(fd);
    }
  }
  try {
    let description = "Java test files";
    if (scope === "files") {
      const selection = selectedFiles(project, base, untracked);
      description = "changed Java test files";
      const fileList = path.join(scratch, "files");
      writeFileSync(fileList, selection.files.join("\0"));
      options.push("-DjunitDoctor.selectedFiles=" + fileList);
      console.log("Comparing working tree with " + selection.base);
    }
    mkdirSync(snapshots);
    const installed = await runMaven(["-N", "-q", "org.apache.maven.plugins:maven-install-plugin:3.1.4:install-file",
      `-Dfile=${jar}`, `-DpomFile=${path.join(root, "pom.xml")}`], "Preparing JUnit Doctor");
    if (installed !== 0) return installed;
    const status = await runMaven(["-q", "test-compile", `dev.junitdoctor:${artifact}:${scannerVersion}:scan`,
      `-DjunitDoctor.consoleDirectory=${snapshots}`, ...options], "Checking " + description);
    if (status !== 0) return status;
    const reports = readdirSync(snapshots).map(name => JSON.parse(readFileSync(path.join(snapshots, name), "utf8")));
    if (!reports.length) throw new Error("Maven completed without producing a JUnit Doctor report.");
    reports.sort((a, b) => a.result.module.localeCompare(b.result.module));
    const total = reports.reduce((n, r) => n + r.result.filesScanned, 0);
    console.log("✔ Scanned " + count(total, scope === "files" ? "changed Java test file" : "Java test file") +
      " in " + ((Date.now() - started) / 1000).toFixed(1) + "s");
    const groups = reports.flatMap(report => renderReport(report, !tty));
    if (groups.length && tty) {
      const selected = await browse(groups, destinations());
      return typeof selected === "number" ? selected : handoff(project, selected.groups, selected.destination);
    }
    return ci && groups.length ? 1 : 0;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => {
  console.error("JUnit Doctor: " + error.message);
  process.exitCode = 1;
});
