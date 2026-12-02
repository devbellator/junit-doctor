const { execFileSync } = require("node:child_process");
const path = require("node:path");

function selectedFiles(project, base, untracked) {
  const git = (...args) => execFileSync("git", ["-C", project, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024,
  });
  git("rev-parse", "--show-toplevel");
  function revision(ref) {
    return git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").trim();
  }
  if (!base) {
    for (const ref of ["refs/remotes/origin/HEAD", "refs/heads/main", "refs/heads/master", "HEAD"]) {
      try { revision(ref); base = ref; break; } catch {}
    }
  }
  if (!base) throw new Error("Commit a Git baseline before scanning changed files.");
  const mergeBase = git("merge-base", revision(base), "HEAD").trim();
  const names = git("diff", "--relative", "--name-only", "--diff-filter=ACMRT", "--no-renames", "-z", mergeBase, "--", ".");
  const extra = untracked ? git("ls-files", "--others", "--exclude-standard", "-z", "--", ".") : "";
  const files = [...new Set((names + extra).split("\0").filter(name => name.endsWith(".java"))
    .map(name => path.resolve(project, name)))];
  return { files, base: base.replace(/^refs\/heads\//, "") };
}
module.exports = { selectedFiles };
