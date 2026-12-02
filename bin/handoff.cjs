const { spawnSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const path = require("node:path");

function fixWithCodex(project, scratch, groups) {
  const selection = groups.map(({ module, rule, reportPath, sites }) => ({ module, rule, reportPath, sites }));
  const total = selection.reduce((sum, group) => sum + group.sites.length, 0);
  let diagnostics;
  if (total === 1) {
    diagnostics = JSON.stringify(selection[0]);
  } else {
    const manifest = path.join(scratch, "selected-findings.json");
    writeFileSync(manifest, JSON.stringify(selection, null, 2), { mode: 0o600 });
    diagnostics = "Read the " + total + " selected diagnostics from " + JSON.stringify(manifest) + ".";
  }
  const instructions = "Fix only the selected JUnit Doctor findings in this Maven working tree. " +
    "Locate each test relative to its Maven module. Verify the diagnostic against the current source before editing. " +
    "Preserve the intended test behavior and existing user changes. If the intended assertion is unclear, ask me. " +
    "Run the affected tests and report the results. Leave your edits unstaged for review in Git.";
  console.log("Opening Codex for " + total + (total === 1 ? " finding…" : " findings…"));
  const child = spawnSync("codex", ["--", instructions + "\n\n" + diagnostics], { cwd: project, stdio: "inherit" });
  if (child.error?.code === "ENOENT") {
    console.error("The fix action needs the Codex CLI on PATH. You can also paste this into Codex in the project directory:\n");
    console.error(instructions);
    if (total === 1) console.error(diagnostics);
    else for (const g of selection) console.error("Fix " + JSON.stringify(g.rule) + " in " + JSON.stringify(g.reportPath) + ".");
    return 1;
  }
  if (child.error) throw child.error;
  console.log("Review local edits in Source Control or with git diff. Run junit-doctor again to refresh the findings.");
  return child.status ?? (child.signal === "SIGINT" ? 130 : 1);
}

module.exports = { fixWithCodex };
