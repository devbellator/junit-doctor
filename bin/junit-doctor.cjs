#!/usr/bin/env node
const { existsSync, statSync } = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { version, scannerVersion } = require("../package.json");

const usage = `Usage: junit-doctor [directory] [--ci] [--engines <ids>]
Scan the nearest Maven project, starting at directory or the current folder.

  --ci             Fail the build if the scan finds any issue
  --engines <ids>  Declare the effective JUnit engine IDs (comma-separated)
  --version        Print the JUnit Doctor version
  --help           Show this help`;

function main(args) {
  const options = [];
  let directory;
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--help":
        console.log(usage);
        return 0;
      case "--version":
        console.log(version);
        return 0;
      case "--ci":
        options.push("-DjunitDoctor.failOnFindings=true");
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
  const installed = runMaven(["-N", "-q", "org.apache.maven.plugins:maven-install-plugin:3.1.4:install-file",
    `-Dfile=${jar}`, `-DpomFile=${path.join(root, "pom.xml")}`]);
  if (installed !== 0) return installed;

  return runMaven(["test-compile", `dev.junitdoctor:${artifact}:${scannerVersion}:scan`, ...options]);
}

process.exitCode = main(process.argv.slice(2));
