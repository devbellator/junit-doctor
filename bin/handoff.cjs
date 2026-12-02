const { spawnSync } = require("node:child_process");
const { accessSync, constants, mkdtempSync, realpathSync, statSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const launchers = [
  { label: "Cursor CLI", binaries: ["agent", "cursor-agent"], commands: prompt => [[prompt]] },
  { label: "Codex", binaries: ["codex"], commands: prompt => [["--", prompt]] },
  { label: "Claude Code", binaries: ["claude"], commands: prompt => [[prompt]] },
  { label: "VS Code Chat", binaries: ["code"], commands: prompt => [["chat", "--mode", "agent", prompt]] },
  { label: "Cursor IDE", binaries: ["cursor"], commands: cursorCommands },
  { label: "IntelliJ IDEA · paste into chat", binaries: ["idea"] },
];

function cursorCommands(prompt, project, reportPath) {
  const text = "Maven project: " + JSON.stringify(project) + "\n" + prompt;
  const prefix = "cursor://anysphere.cursor-deeplink/prompt?workspace=" + encodeURIComponent(path.basename(project)) + "&text=";
  let link = prefix + encodeURIComponent(text);
  if (link.length > 10000) {
    const folder = mkdtempSync(path.join(path.dirname(reportPath), "junit-doctor-fix-"));
    const file = path.join(folder, "fix-request.txt");
    writeFileSync(file, text, { mode: 0o600 });
    link = prefix + encodeURIComponent("Apply the JUnit Doctor fix request in " + JSON.stringify(file) + ".");
    if (link.length > 10000) throw new Error("The path to the saved fix request exceeds Cursor’s link length limit.");
  }
  return [[project], ["--open-url", link]];
}

function cursorEditorLauncher(executable) {
  if (process.platform === "darwin") {
    const real = realpathSync(executable);
    if (real.endsWith(".app/Contents/Resources/app/bin/cursor")) {
      const bundled = path.join(path.dirname(real), "code");
      try {
        accessSync(bundled, constants.X_OK);
        return bundled;
      } catch {
        return executable;
      }
    }
  }
  return executable;
}

function findExecutable(folders, binaries) {
  for (const folder of folders) {
    for (const command of binaries) {
      const executable = path.resolve(folder, command);
      try {
        accessSync(executable, constants.X_OK);
        if (!statSync(executable).isFile()) continue;
        if (command === "agent" && path.basename(realpathSync(executable)) !== "cursor-agent") continue;
      } catch {
        continue;
      }
      return executable;
    }
  }
}

function destinations() {
  const folders = process.env.PATH?.split(path.delimiter) ?? [];
  const choices = [];
  for (const { label, binaries, commands } of launchers) {
    const executable = findExecutable(folders, binaries);
    if (!executable) continue;
    const command = path.basename(executable);
    choices.push({ label, commands, command, executable: command === "cursor" ? cursorEditorLauncher(executable) : executable });
  }
  return [...choices, { label: "Show prompt for another tool" }];
}

function handoff(project, groups, destination) {
  const selection = groups.map(({ module, rule, reportPath, sites }) => ({ module, rule, reportPath, sites }));
  const total = selection.reduce((sum, group) => sum + group.sites.length, 0);
  const single = total === 1 ? JSON.stringify(selection[0]) : null;
  let diagnostics;
  if (single && Buffer.byteLength(single) <= 8192) {
    diagnostics = single;
  } else {
    const folder = mkdtempSync(path.join(path.dirname(selection[0].reportPath), "junit-doctor-fix-"));
    const manifest = path.join(folder, "selected-findings.json");
    writeFileSync(manifest, JSON.stringify(selection, null, 2), { mode: 0o600 });
    diagnostics = "Read the " + total + " selected " + (total === 1 ? "diagnostic" : "diagnostics") + " from " + JSON.stringify(manifest) + ".";
  }
  const prompt = "Fix only the selected JUnit Doctor findings in this Maven working tree. " +
    "Locate each test relative to its Maven module. Verify the diagnostic against the current source before editing. " +
    "Preserve the intended test behavior and existing user changes. If the intended assertion is unclear, ask me. " +
    "Run the affected tests and report the results. Leave your edits unstaged for review in Git.\n\n" + diagnostics;
  const showPrompt = () => console.log("Paste this into your agent or IDE chat in " + JSON.stringify(project) + ":\n\n" + prompt);
  if (!destination.commands) showPrompt();
  if (!destination.executable) return 0;
  console.log("Opening " + destination.label.split(" · ")[0] + "…");
  let commands;
  try {
    commands = destination.commands?.(prompt, project, selection[0].reportPath) ?? [[project]];
  } catch (error) {
    console.error(error.message);
    showPrompt();
    return 1;
  }
  for (const commandArgs of commands) {
    const child = spawnSync(destination.executable, commandArgs, { cwd: project, stdio: "inherit" });
    if (child.error || child.status !== 0) {
      console.error(destination.command + " exited: " + (child.error?.message ?? child.signal ?? child.status));
      if (destination.commands && !child.signal) showPrompt();
      return child.status ?? (child.signal === "SIGINT" ? 130 : 1);
    }
  }
  if (destination.command === "cursor") console.log("Review the prefilled request in Cursor chat and press Send.");
  console.log("Review local edits in Source Control or with git diff. Run junit-doctor again to refresh the findings.");
  return 0;
}

module.exports = { destinations, handoff };
