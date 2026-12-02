function excerpt(site, fileLines) {
  const { line, column, endLine, endColumn } = site;
  if (!fileLines || !(line > 0 && endLine >= line && column > 0 && endColumn > 0)) return;
  const lines = [];
  for (let n = line; n <= endLine; n++) {
    if (typeof fileLines[n] !== "string") return;
    lines.push(fileLines[n]);
  }
  const last = lines.length - 1;
  if (column > lines[0].length + 1 || endColumn > lines[last].length + 1) return;
  if (site.rule === "JUnitJupiterTestNoPrivateModifier") {
    let first = line;
    if (!/\bprivate\b/.test(lines[0].slice(0, column - 1))) {
      while (first > line - 2 && typeof fileLines[first - 1] === "string") {
        lines.unshift(fileLines[--first]);
        if (/\bprivate\b/.test(lines[0])) break;
      }
    }
    return { source: lines.join("\n"), sourceStartLine: first };
  }

  const end = endColumn - 1;
  const semicolon = lines[last][end] === ";" ? 1 : 0;
  lines[last] = lines[last].slice(0, end + semicolon);
  lines[0] = lines[0].slice(column - 1);
  const source = lines.join("\n");
  if (source) return { source };
}

const guidance = {
  JUnit4TestOnJupiter: [
    "This test uses a JUnit 4 annotation. The selected Jupiter engine skips it.",
    "Migrate to org.junit.jupiter.api.Test and preserve any expected exception, timeout and lifecycle behavior. If this test must run under JUnit 4, enable Vintage.",
  ],
  JUnitJupiterTestNoPrivateModifier: [
    "Jupiter requires test declarations to be visible outside their declaring class.",
    "Remove the private modifier from the highlighted declaration. Package-private visibility is sufficient.",
  ],
  DiscardedAssertThat: [
    "assertThat(...) creates an AssertJ assertion object. This statement discards it before checking a result.",
    "Chain a check for the behavior this test promises. For a known expected value, use .isEqualTo(expected) with that value.",
  ],
  MissingExceptionExpectation: [
    "The catch block checks the exception, but the test also passes when the operation returns normally.",
    "Wrap the operation in assertThrows with the caught exception type. Apply the existing exception checks to its return value.",
  ],
};

const simplifications = {
  assertTrue: ["The test expresses a boolean condition indirectly.", "Use assertTrue(condition) with the condition that should hold."],
  assertFalse: ["The test expresses a boolean condition indirectly.", "Use assertFalse(condition) with the condition that should be false."],
  assertEquals: ["The boolean check hides the values being compared on failure.", "Use assertEquals(expected, actual) so JUnit can report both values."],
  assertNotEquals: ["The boolean check hides the values that should differ.", "Use assertNotEquals(unexpected, actual) so JUnit can report the values."],
  assertNull: ["The test expresses a null check indirectly.", "Use assertNull(actual) on the value being checked."],
  assertNotNull: ["The test expresses a null check indirectly.", "Use assertNotNull(actual) on the value being checked."],
  assertSame: ["The boolean check hides the two references being compared.", "Use assertSame(expected, actual) to check that both refer to the same object."],
  assertNotSame: ["The boolean check hides the two references that should differ.", "Use assertNotSame(unexpected, actual) to check that the objects are distinct."],
  assertInstanceOf: ["The boolean check hides the actual type on failure.", "Use assertInstanceOf(ExpectedType.class, actual) with the type used in the test."],
  fail: ["The two constants differ, so this assertion always fails.", "Check whether one operand should come from the code under test. For an intentional failure, use fail(...) with a reason."],
};

function reviewFinding(site, fileLines) {
  const frame = excerpt(site, fileLines);
  const source = frame?.source ?? "";
  let advice = guidance[site.rule];
  if (site.rule === "SimplifiableTestAssertion") {
    const target = /^Assertion may be simplified using (\w+)$/.exec(site.message)?.[1];
    advice = simplifications[target];
    const call = /^((?:[\w$]+\.)*)(assertEquals|assertNotEquals)\s*\(\s*(true|false)\s*,\s*/.exec(source);
    if (call) {
      const expected = (call[2] === "assertEquals") === (call[3] === "true");
      if (target === (expected ? "assertTrue" : "assertFalse")) {
        advice = ["The condition already returns a boolean. Comparing it with " + call[3] + " adds an extra step.",
          call[1] + target + "(" + source.slice(call[0].length)];
      }
    }
    const negated = /^((?:[\w$]+\.)*)(assertTrue|assertFalse)\s*\(\s*!\s*/.exec(source);
    if (negated && target === (negated[2] === "assertTrue" ? "assertFalse" : "assertTrue")) {
      advice = ["The assertion negates its condition. Switching the assertion lets you test the condition directly.",
        negated[1] + target + "(" + source.slice(negated[0].length)];
    }
  }
  const [why, suggestedFix] = advice ?? [site.message, "Review the highlighted code against the diagnostic and preserve the behavior this test is meant to check."];
  return { ...site, ...frame, why, suggestedFix };
}

module.exports = { reviewFinding };
