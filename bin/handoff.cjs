const { spawnSync } = require("node:child_process");
const { accessSync, constants, mkdtempSync, statSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const launchers = [
  { label: "Codex", command: "codex", args: prompt => ["--", prompt] },
  { label: "Claude Code", command: "claude", args: prompt => [prompt] },
  { label: "Cursor Agent", command: "cursor-agent", args: prompt => [prompt] },
  { label: "VS Code Chat", command: "code", args: prompt => ["chat", "--mode", "agent", prompt] },
  { label: "Cursor IDE · paste into chat", command: "cursor" },
  { label: "IntelliJ IDEA · paste into chat", command: "idea" },
];

function destinations() {
  const folders = process.env.PATH?.split(path.delimiter) ?? [];
  const choices = [];
  for (const launcher of launchers) {
    for (const folder of folders) {
      const executable = path.resolve(folder, launcher.command);
      try {
        accessSync(executable, constants.X_OK);
        if (!statSync(executable).isFile()) continue;
      } catch {
        continue;
      }
      choices.push({ ...launcher, executable });
      break;
    }
  }
  return [...choices, { label: "Show prompt for another tool" }];
}

function handoff(project, groups, destination) {
  const selection = groups.map(({ module, rule, reportPath, sites }) => ({ module, rule, reportPath, sites }));
  const total = selection.reduce((sum, group) => sum + group.sites.length, 0);
  let diagnostics;
  if (total === 1) {
    diagnostics = JSON.stringify(selection[0]);
  } else {
    const folder = mkdtempSync(path.join(path.dirname(selection[0].reportPath), "junit-doctor-fix-"));
    const manifest = path.join(folder, "selected-findings.json");
    writeFileSync(manifest, JSON.stringify(selection, null, 2), { mode: 0o600 });
    diagnostics = "Read the " + total + " selected diagnostics from " + JSON.stringify(manifest) + ".";
  }
  const prompt = "Fix only the selected JUnit Doctor findings in this Maven working tree. " +
    "Locate each test relative to its Maven module. Verify the diagnostic against the current source before editing. " +
    "Preserve the intended test behavior and existing user changes. If the intended assertion is unclear, ask me. " +
    "Run the affected tests and report the results. Leave your edits unstaged for review in Git.\n\n" + diagnostics;
  const showPrompt = () => console.log("Paste this into your agent or IDE chat in " + JSON.stringify(project) + ":\n\n" + prompt);
  if (!destination.args) showPrompt();
  if (!destination.executable) return 0;
  console.log("Opening " + destination.label.split(" · ")[0] + "…");
  const args = destination.args ? destination.args(prompt) : [project];
  const child = spawnSync(destination.executable, args, { cwd: project, stdio: "inherit" });
  if (child.error || child.status !== 0) {
    console.error(destination.command + " exited: " + (child.error?.message ?? child.signal ?? child.status));
    if (destination.args && !child.signal) showPrompt();
    return child.status ?? (child.signal === "SIGINT" ? 130 : 1);
  }
  console.log("Review local edits in Source Control or with git diff. Run junit-doctor again to refresh the findings.");
  return 0;
}

module.exports = { destinations, handoff };
