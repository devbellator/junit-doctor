const { emitKeypressEvents } = require("node:readline");
const { stripVTControlCharacters } = require("node:util");
const { reviewFinding } = require("./preview.cjs");

const rules = {
  JUnit4TestOnJupiter: ["JUnit 4 test missed by Jupiter", "Test discovery", "error"],
  JUnitJupiterTestNoPrivateModifier: ["Private Jupiter test", "Test discovery", "error"],
  DiscardedAssertThat: ["AssertJ assertion checks nothing", "Assertions", "error"],
  MissingExceptionExpectation: ["Exception test can pass without throwing", "Assertions", "error"],
  SimplifiableTestAssertion: ["Use a more specific assertion", "Assertions", "warning"],
};
const clean = value => stripVTControlCharacters(String(value)).replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
const count = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");
const color = (code, value) => process.stdout.isTTY && !("NO_COLOR" in process.env) && process.env.TERM !== "dumb"
  ? "\x1b[" + code + "m" + value + "\x1b[0m" : value;
const interactive = () => process.stdin.isTTY && process.stdout.isTTY && !process.env.CI && process.env.TERM !== "dumb";

function startProgress(label, animate) {
  if (!animate) return () => {};
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let i = 0;
  const draw = () => process.stdout.write("\r\x1b[2K" + color(36, frames[i++ % frames.length]) + " " + label);
  draw();
  const timer = setInterval(draw, 100);
  return () => { clearInterval(timer); process.stdout.write("\r\x1b[2K"); };
}

function groupFindings(findings) {
  const groups = new Map();
  for (const f of findings) {
    if (!groups.has(f.rule)) {
      const [title, category, severity] = rules[f.rule] ?? [clean(f.rule), "Tests", "warning"];
      groups.set(f.rule, { rule: f.rule, title, category, severity, sites: [] });
    }
    groups.get(f.rule).sites.push(f);
  }
  return [...groups.values()].sort((a, b) => a.severity.localeCompare(b.severity)
    || b.sites.length - a.sites.length || a.title.localeCompare(b.title));
}
const location = f => clean(f.file) + ":" + f.line + ":" + f.column;

function renderReport({ result, reportPath, sourceLines }, detailed) {
  const { module, findings, filesScanned, junit4TestOnJupiter: engine } = result;
  const partial = engine.status === "skipped";
  const groups = groupFindings(detailed ? findings : findings.map(site => reviewFinding(site, sourceLines?.[site.file])));
  const scope = result.scope === "files" ? " · changed files" : "";
  console.log("\n" + color(1, "JUnit Doctor") + " — " + clean(module) + scope);
  if (!filesScanned) {
    console.log("  " + (scope ? "No changed Java test files." : "No Java test files."));
  } else {
    if (partial) {
      console.log(color(33, "  ◐ Partial scan · score unavailable"));
      console.log("    JUnit 4 discovery skipped. " + clean(engine.reason.split(". Set junitDoctor.engines")[0]) + ".");
    } else {
      const affected = new Set(findings.map(f => f.file)).size;
      const score = Math.floor(100 * (filesScanned - affected) / filesScanned);
      const ink = score >= 75 ? 32 : score >= 50 ? 33 : 31;
      const width = Math.min(34, Math.max(6, (process.stdout.columns || 80) - 13));
      const filled = Math.round(width * score / 100);
      console.log(color(ink, "  ┌─────┐") + "   " + color(ink, score + " / 100") + "  ·  File health");
      console.log(color(ink, "  │ " + (score >= 75 ? "^ ^" : "• •") + " │   " + "█".repeat(filled)) + color(2, "░".repeat(width - filled)));
      console.log(color(ink, "  │ " + (score >= 75 ? " ◡ " : score >= 50 ? " ─ " : " ⌢ ") + " │"));
      console.log(color(ink, "  └─────┘"));
    }
    if (!groups.length) {
      console.log(partial ? "  No issues found by the completed checks." : color(32, "  ✔ No issues found!"));
    } else {
      const errors = groups.filter(g => g.severity === "error").reduce((n, g) => n + g.sites.length, 0);
      const fileCount = new Set(findings.map(f => f.file)).size;
      console.log("  " + color(1, count(findings.length, "issue")) + " in " + count(fileCount, "file") + " · " +
        [errors && count(errors, "error"), findings.length > errors && count(findings.length - errors, "warning")].filter(Boolean).join(" · "));
      for (const g of groups) {
        console.log("  " + color(g.severity === "error" ? 31 : 33, g.severity === "error" ? "✖" : "⚠") +
          " " + g.title + " × " + g.sites.length + color(2, "  ·  " + g.category));
        if (detailed) for (const f of g.sites) console.log("    " + location(f) + "  " + clean(f.message));
      }
    }
  }
  console.log(color(2, "  Full diagnostics: " + clean(reportPath)));
  return groups.map(g => ({ ...g, module: clean(module), reportPath }));
}

function previewRows(group, finding) {
  const code = finding.source?.split("\n");
  const width = String(finding.endLine).length;
  const frame = code ? code.map((line, i) => String((finding.sourceStartLine ?? finding.line) + i).padStart(width) + " │ " + clean(line))
    : ["Source unavailable for this scan."];
  return [group.title, group.module + " · " + clean(group.rule), location(finding), "",
    "Flagged code", ...frame, "", "Why", clean(finding.why), "", "Suggested fix",
    ...finding.suggestedFix.split("\n").map(line => clean(line))];
}

function wrapLine(line, width) {
  if (line.length <= width) return [line];
  const chars = Array.from(line);
  const rows = [];
  for (let start = 0; start < chars.length;) {
    let end = Math.min(start + width, chars.length);
    if (end < chars.length) {
      const gap = chars.slice(start, end + 1).lastIndexOf(" ");
      if (gap > 0) end = start + gap;
    }
    rows.push(chars.slice(start, end).join(""));
    start = end + (chars[end] === " " ? 1 : 0);
  }
  return rows;
}

async function browse(groups, destinations) {
  const input = process.stdin, out = process.stdout;
  let index = 0, site = null, inBrowser = false;
  let request = null, offset = 0, pageSize = 1;
  const summaryKeys = "Enter to explore findings · f to fix all findings · q to quit";
  function showPreview(group, finding, footer) {
    const width = out.columns || 80;
    const body = previewRows(group, finding).flatMap(line => wrapLine(line, width));
    const keys = footer.flatMap(line => wrapLine(line, width));
    pageSize = Math.max(1, (out.rows || 24) - keys.length - 1);
    if (body.length > pageSize) {
      keys.unshift("PgUp/PgDn scroll");
      pageSize = Math.max(1, pageSize - 1);
    }
    offset = Math.max(0, Math.min(offset, body.length - pageSize));
    out.write("\x1b[H\x1b[2J" + [...body.slice(offset, offset + pageSize), "", ...keys.map(line => color(36, line))].join("\n"));
  }
  function paint() {
    if (request) {
      const { group, finding } = request.sites[request.index];
      const total = request.sites.length;
      const scope = "Send " + count(total, "finding") + (total > 1 ? " · Preview " + (request.index + 1) + " of " + total + " · ←/→ review" : "");
      return showPreview(group, finding, [scope, "Fix with  ❯ " + destinations[request.destination].label,
        "↑/↓ tool   Enter send   Esc back"]);
    }
    if (!inBrowser) return;
    const g = groups[index];
    const rows = [color(1, "JUnit Doctor · Findings"), ""];
    if (site === null) {
      const span = Math.max(1, (out.rows || 24) - 5);
      const first = Math.max(0, index - span + 1);
      groups.slice(first, first + span).forEach((item, i) => rows.push(
        (first + i === index ? color(36, "❯ ") : "  ") + item.title + " × " + item.sites.length + " · " + item.module));
      rows.push("", "↑/↓ select   Enter details   f fix selected rule   q quit");
    } else {
      return showPreview(g, g.sites[site], [(site + 1) + " of " + g.sites.length,
        "↑/↓ location   f fix this finding   Esc back   q quit"]);
    }
    out.write("\x1b[H\x1b[2J" + rows.join("\n"));
  }
  const wasRaw = input.isRaw;
  return new Promise(resolve => {
    function finish(code) {
      input.off("keypress", keypress);
      input.off("end", end);
      out.off("resize", paint);
      process.off("SIGTERM", term);
      process.off("SIGHUP", hup);
      input.setRawMode(Boolean(wasRaw));
      input.pause();
      if (inBrowser || request) out.write("\x1b[?25h\x1b[?1049l");
      resolve(code);
    }
    const end = () => finish(0), term = () => finish(143), hup = () => finish(129);
    function keypress(_, key = {}) {
      if (key.ctrl && key.name === "c") return finish(130);
      if (key.name === "q" || (key.ctrl && key.name === "d")) return finish(0);
      if ((request || site !== null) && (key.name === "pageup" || key.name === "pagedown")) {
        offset += key.name === "pageup" ? -pageSize : pageSize;
        return paint();
      }
      if (request) {
        if (key.name === "return") {
          return finish({ groups: request.groups, destination: destinations[request.destination] });
        }
        if (key.name === "escape") {
          request = null;
          offset = 0;
          if (!inBrowser) out.write("\x1b[?25h\x1b[?1049l");
        } else if (key.name === "down") {
          request.destination = Math.min(destinations.length - 1, request.destination + 1);
        } else if (key.name === "up") {
          request.destination = Math.max(0, request.destination - 1);
        } else if (key.name === "left" || key.name === "right") {
          request.index = Math.max(0, Math.min(request.sites.length - 1, request.index + (key.name === "right" ? 1 : -1)));
          offset = 0;
        }
        return paint();
      }
      if (key.name === "f" && !key.ctrl && !key.meta) {
        if (!inBrowser) out.write("\x1b[?1049h\x1b[?25l");
        const group = groups[index];
        const selected = !inBrowser ? groups : site === null ? [group] : [{ ...group, sites: [group.sites[site]] }];
        const sites = selected.flatMap(group => group.sites.map(finding => ({ group, finding })));
        request = { groups: selected, sites, index: 0, destination: 0 };
        offset = 0;
        return paint();
      }
      if (!inBrowser) {
        if (key.name === "escape") return finish(0);
        if (key.name !== "return") return;
        inBrowser = true;
        out.write("\x1b[?1049h\x1b[?25l");
      } else if (key.name === "escape") {
        if (site === null) return finish(0);
        site = null;
        offset = 0;
      } else if (key.name === "return" && site === null) {
        site = 0;
      } else {
        const step = key.name === "down" ? 1 : key.name === "up" ? -1 : 0;
        if (site === null) index = Math.max(0, Math.min(groups.length - 1, index + step));
        else if (step) {
          site = Math.max(0, Math.min(groups[index].sites.length - 1, site + step));
          offset = 0;
        }
      }
      paint();
    }
    emitKeypressEvents(input);
    input.setRawMode(true);
    input.on("keypress", keypress).once("end", end).resume();
    out.on("resize", paint);
    process.once("SIGTERM", term);
    process.once("SIGHUP", hup);
    console.log("\n" + summaryKeys);
  });
}
module.exports = { count, interactive, renderReport, startProgress, browse };
