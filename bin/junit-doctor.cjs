#!/usr/bin/env node
const { existsSync } = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { version } = require("../package.json");

const usage = `Usage: junit-doctor [--ci] [--engines <ids>]
Run from the Maven project directory containing pom.xml.

  --ci             Fail the build if the scan finds any issue
  --engines <ids>  Declare the effective JUnit engine IDs (comma-separated)
  --version        Print the JUnit Doctor version
  --help           Show this help`;

function main(args) {
  const options = [];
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
        console.error(`Unknown option: ${args[i]}\n${usage}`);
        return 2;
    }
  }

  if (!existsSync("pom.xml")) {
    console.error("Run junit-doctor from the Maven project directory containing pom.xml.");
    return 2;
  }
  const root = path.resolve(__dirname, "..");
  const artifact = "junit-doctor-maven-plugin";
  const jar = path.join(root, "target", `${artifact}-${version}.jar`);
  if (!existsSync(jar)) {
    console.error("The scanner JAR is missing. From the source checkout, run mvn package first.");
    return 1;
  }
  const wrapper = path.resolve("mvnw");
  const maven = existsSync(wrapper) ? wrapper : "mvn";
  function runMaven(goals) {
    const child = spawnSync(maven, goals, { stdio: "inherit" });
    if (child.error) {
      console.error(`Could not start ${maven}: ${child.error.message}`);
    }
    return child.status ?? 1;
  }
  const installed = runMaven(["-N", "-q", "org.apache.maven.plugins:maven-install-plugin:3.1.4:install-file",
    `-Dfile=${jar}`, `-DpomFile=${path.join(root, "pom.xml")}`]);
  if (installed !== 0) return installed;

  return runMaven(["test-compile", `dev.junitdoctor:${artifact}:${version}:scan`, ...options]);
}

process.exitCode = main(process.argv.slice(2));
