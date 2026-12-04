import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vitest";

// Every dollar amount becomes text in src/domain/money.ts and nowhere else, so the symbol
// and the number style are named once. This fails when a screen formats cents by hand.
//
// The guard parses each file and reads its syntax, so an expression split across lines or
// wrapped in brackets reads the same as one on a single line. It flags:
//   1. a "$" written right before an interpolation or a string joined with +;
//   2. any currency style (style: "currency", or a currency option), whatever the locale;
//   3. a money.ts result with its symbol stripped by hand (formatCents(...).replace(...));
//   4. a money value turned into text: by toFixed, toLocaleString or toPrecision, by String(),
//      by a NumberFormat's format(), inside an interpolation, or joined to a string with +.
// A money value is one that divides by 100 (cents to dollars), or a local variable set from
// one. A division whose operands are named only as a percent, a rate or basis points is not
// money. For toFixed, toLocaleString, toPrecision and format() only, a value named as money
// (dollars, cents, amount, ...) counts as money too.
//
// What syntax cannot tell apart from a plain number, so this does not cover: a dollar amount
// that arrives under a neutral name and was never divided by 100 in the same file (a
// parameter `n` holding dollars, then n.toFixed(2)); a division by something other than the
// literal 100 (a named constant, or * 0.01); a variable set in another file. Local variables
// are matched by name within the function that sets them (and functions inside it), so a value
// set in a nested function and read in the outer one is missed. A division whose operand is
// named as a length, weight or distance (heightCm / 100) is not money.
const ROOT = join(__dirname, "../..");
const FOLDERS = ["src", "server", "cli"];
const FUNNEL = "src/domain/money.ts";

const MONEY_NAME = /cents|dollars|amount|balance|price|cost|fee|salary|money/i;
const NOT_MONEY_NAME = /date|time|count|id$|text|label/i;
const PERCENT_NAME = /percent|pct|bps|basis|rate|ratio/i;
const UNIT_NAME = /^(?:cm|mm|km|kg|lbs?|inches|height|weight|width|length|distance)|(?:Cm|Mm|Km|Kg|Lbs?|Inches|Height|Weight|Width|Length|Distance)(?![a-z])/;
const NUMBER_TO_TEXT = new Set(["toFixed", "toLocaleString", "toPrecision"]);
const SYMBOL_LAST = /\$\s*$/;
const MONEY_FORMATTERS = new Set(
  [...readFileSync(join(ROOT, FUNNEL), "utf8").matchAll(/export function (format\w+)/g)].map((m) => m[1]),
);

/** Every identifier and property name in an expression. */
function namesIn(node: ts.Node): string[] {
  const names: string[] = [];
  const walk = (n: ts.Node): void => {
    if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) names.push(n.text);
    n.forEachChild(walk);
  };
  walk(node);
  return names;
}

const isMoneyName = (name: string) => MONEY_NAME.test(name) && !NOT_MONEY_NAME.test(name);

/** The name a value is stored under: the property or variable it is assigned to, through brackets. */
function storedUnder(n: ts.Node): string | null {
  let p = n.parent;
  while (p && (ts.isParenthesizedExpression(p) || ts.isAsExpression(p))) p = p.parent;
  if (p && (ts.isPropertyAssignment(p) || ts.isVariableDeclaration(p)) && ts.isIdentifier(p.name)) return p.name.text;
  if (p && ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(p.left)) return p.left.text;
  return null;
}

/** cents / 100, unless the divided value, or what it is stored as, is named only as a percent, a rate or basis points. */
function isCentsDivision(n: ts.Node): boolean {
  if (!ts.isBinaryExpression(n) || n.operatorToken.kind !== ts.SyntaxKind.SlashToken) return false;
  const right = skipBrackets(n.right);
  if (!ts.isNumericLiteral(right) || Number(right.text) !== 100) return false;
  const names = namesIn(n.left);
  if (names.some(isMoneyName)) return true;
  if (names.some((name) => UNIT_NAME.test(name))) return false;
  const stored = storedUnder(n);
  return ![...names, ...(stored ? [stored] : [])].some((name) => PERCENT_NAME.test(name));
}

/** Containers whose contents are not the value itself: an object, a list, a function. */
const isContainer = (n: ts.Node) =>
  ts.isObjectLiteralExpression(n) || ts.isArrayLiteralExpression(n) || ts.isFunctionLike(n) || ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n);

function skipBrackets(e: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
  return e;
}

/**
 * True when the expression holds a division of cents by 100, or a local variable set from one.
 * `valueOnly` stops at objects, lists and functions: a variable set to an object is not dollars.
 */
function holdsDollars(e: ts.Node, isTainted: (id: ts.Identifier) => boolean, valueOnly = false): boolean {
  let found = false;
  const walk = (n: ts.Node): void => {
    if (found || (valueOnly && isContainer(n))) return;
    if (isCentsDivision(n) || (ts.isIdentifier(n) && isTainted(n))) {
      found = true;
      return;
    }
    n.forEachChild(walk);
  };
  walk(e);
  return found;
}

/** The text of a string literal, or null. */
function literalText(e: ts.Expression): string | null {
  const s = skipBrackets(e);
  return ts.isStringLiteral(s) || ts.isNoSubstitutionTemplateLiteral(s) ? s.text : null;
}

/** The right-most operand of a chain of + (`a + "$"` gives `"$"`). */
function lastOfSum(e: ts.Expression): ts.Expression {
  const s = skipBrackets(e);
  return ts.isBinaryExpression(s) && s.operatorToken.kind === ts.SyntaxKind.PlusToken ? lastOfSum(s.right) : s;
}

/** The 1-based lines of `code` that turn a dollar amount into text. */
function findMoneyText(code: string, fileName = "code.tsx"): number[] {
  const file = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

  // Local variables set from dollars, and those set from a NumberFormat, by name within the
  // function (or the file) that sets them. A use sees the names set in its own function and
  // in the functions around it.
  const scopeIds = new Map<ts.Node, number>();
  const scopeKey = (scope: ts.Node, name: string) => {
    if (!scopeIds.has(scope)) scopeIds.set(scope, scopeIds.size);
    return `${scopeIds.get(scope)}:${name}`;
  };
  const scopeOf = (n: ts.Node): ts.Node => {
    let p = n.parent;
    while (!ts.isFunctionLike(p) && !ts.isSourceFile(p)) p = p.parent;
    return p;
  };
  const seenIn = (set: Set<string>, id: ts.Identifier): boolean => {
    for (let p: ts.Node | undefined = id.parent; p; p = p.parent) {
      if ((ts.isFunctionLike(p) || ts.isSourceFile(p)) && set.has(scopeKey(p, id.text))) return true;
    }
    return false;
  };
  const tainted = new Set<string>();
  const numberFormats = new Set<string>();
  const isTainted = (id: ts.Identifier) => seenIn(tainted, id);
  const sets: { node: ts.Node; name: ts.Identifier; value: ts.Expression }[] = [];
  const collect = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) sets.push({ node: n, name: n.name, value: n.initializer });
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left)) sets.push({ node: n, name: n.left, value: n.right });
    n.forEachChild(collect);
  };
  collect(file);
  for (let grew = true; grew; ) {
    grew = false;
    for (const d of sets) {
      const key = scopeKey(scopeOf(d.node), d.name.text);
      if (!tainted.has(key) && holdsDollars(d.value, isTainted, true)) {
        tainted.add(key);
        grew = true;
      }
      if (namesIn(d.value).includes("NumberFormat")) numberFormats.add(key);
    }
  }

  const lines = new Set<number>();
  const flag = (n: ts.Node) => lines.add(file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1);
  const moneyOrNamed = (e: ts.Expression) => holdsDollars(e, isTainted) || namesIn(e).some(isMoneyName);

  const visit = (n: ts.Node): void => {
    // 1. A "$" right before an interpolation.
    if (ts.isTemplateExpression(n)) {
      const before = [n.head.text, ...n.templateSpans.slice(0, -1).map((s) => s.literal.text)];
      if (before.some((t) => SYMBOL_LAST.test(t))) flag(n);
      // A value written just before "%" is a percent.
      if (n.templateSpans.some((s) => !s.literal.text.startsWith("%") && holdsDollars(s.expression, isTainted))) flag(n);
    }
    // 1. A "$" in JSX text right before an expression: <span>${x}</span>.
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
      n.children.forEach((c, i) => {
        const next = n.children[i + 1];
        if (ts.isJsxText(c) && SYMBOL_LAST.test(c.text) && next && ts.isJsxExpression(next)) flag(next);
      });
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      // 1. A "$" joined before a value with +.
      const left = literalText(lastOfSum(n.left));
      if (left !== null && SYMBOL_LAST.test(left)) flag(n);
      // 4. Dollars joined to a string with +.
      const leftText = literalText(n.left) !== null, rightText = literalText(n.right) !== null;
      if ((leftText && holdsDollars(n.right, isTainted)) || (rightText && holdsDollars(n.left, isTainted))) flag(n);
    }
    // 2. Any currency style. A currency option counts only in the options given to a formatter;
    // elsewhere `currency` is a stored field (an account's currency code).
    if (ts.isObjectLiteralExpression(n)) {
      const formatterOptions = (ts.isCallExpression(n.parent) || ts.isNewExpression(n.parent)) &&
        namesIn(n.parent.expression).some((name) => name === "NumberFormat" || NUMBER_TO_TEXT.has(name));
      for (const p of n.properties) {
        if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) continue;
        const key = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null;
        if (formatterOptions && (key === "currency" || key === "currencyDisplay")) flag(p);
        if (key === "style" && ts.isPropertyAssignment(p) && literalText(p.initializer) === "currency") flag(p);
      }
    }
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      if (ts.isPropertyAccessExpression(callee)) {
        const method = callee.name.text;
        const receiver = skipBrackets(callee.expression);
        // 3. A money.ts result with its symbol stripped by hand.
        if (method === "replace" && ts.isCallExpression(receiver) && ts.isIdentifier(receiver.expression) && MONEY_FORMATTERS.has(receiver.expression.text)) flag(n);
        // 4. A money value through a number-to-text method.
        if (NUMBER_TO_TEXT.has(method) && moneyOrNamed(callee.expression)) flag(n);
        // 4. A money value through toString (the name alone is not enough: ids and codes have one too).
        if (method === "toString" && holdsDollars(callee.expression, isTainted)) flag(n);
        // 4. A money value through a NumberFormat.
        const isNumberFormat = namesIn(receiver).includes("NumberFormat") || (ts.isIdentifier(receiver) && seenIn(numberFormats, receiver));
        if (method === "format" && isNumberFormat && n.arguments.some(moneyOrNamed)) flag(n);
      }
      // 4. String(dollars).
      if (ts.isIdentifier(callee) && callee.text === "String" && n.arguments.some((a) => holdsDollars(a, isTainted))) flag(n);
    }
    n.forEachChild(visit);
  };
  visit(file);
  return [...lines].sort((a, b) => a - b);
}

function offenders(): string[] {
  const found: string[] = [];
  for (const folder of FOLDERS) {
    const dir = join(ROOT, folder);
    const files = readdirSync(dir, { recursive: true })
      .map((f) => String(f).replace(/\\/g, "/"))
      .filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))
      .sort();
    for (const file of files) {
      const path = `${folder}/${file}`;
      if (path === FUNNEL) continue;
      for (const line of findMoneyText(readFileSync(join(dir, file), "utf8"), path)) found.push(`${path}:${line}`);
    }
  }
  return found;
}

test("dollar amounts become text only in src/domain/money.ts", () => {
  expect(offenders()).toEqual([]);
});

describe("the guard reads code, not single lines", () => {
  const flagged = [
    "const s = String(Math.abs(x.cents) / 100);",
    "const s = ((a.b ?? 0) / 100).toFixed(2);",
    'const s = formatCents(f(x)).replace("$", "");',
    'const s = Math.round(c / 100).toLocaleString("en-US");',
    "const s = `$${wholeDollarsText(x)}`;",
    // Missed by the line-based guard.
    "const s = `$ ${dollars}`;",
    "const s = '$' + dollars.toFixed(2);",
    'const s = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(dollars);',
    'const s = new Intl.NumberFormat("en-US").format(c / 100);',
    'const s = amount.toLocaleString("de-DE", { style: "currency", currency: "EUR" });',
    "const s = ((c / 100) + fee).toFixed(2);",
    "const dollars = c / 100;\nconst s = dollars.toFixed(2);",
    "const v = c / 100;\nconst s = v.toFixed(2);",
    "const s = (\n  c\n  / 100\n).toFixed(2);",
    'const s = Math.round(c /\n  100).toLocaleString(\n  "en-US");',
    // The narrower rules still see money.
    'const s = x.toLocaleString("en-US", { currency: "USD" });',
    "const s = `${c / 100} dollars`;",
    'const s = "Total: " + c / 100;',
    // A variable set after it is declared, toString, JSX text, and a use inside a nested function.
    "let v;\nv = cents / 100;\nconst s = v.toFixed(2);",
    "const s = (cents / 100).toString();",
    "const Price = ({ cents }) => <span>${cents / 100}</span>;",
    "const v = c / 100;\nfunction f() { return v.toFixed(2); }",
  ];
  for (const code of flagged) {
    test(`flags ${JSON.stringify(code)}`, () => {
      expect(findMoneyText(code).length).toBeGreaterThan(0);
    });
  }

  const notMoney = [
    'const s = count.toLocaleString("en-US");',
    "const s = (basisPoints / 100).toFixed(2);",
    "const s = String(percentage / 100);",
    // Shapes in the app that are not money.
    "const row = { id: a.id, currency: a.currency };",
    "const s = `${Math.floor(p * 10000) / 100}%`;",
    "const loan = { annualRate: r / 100 };\nconst s = String(loan.years);",
    // A length is not money, and a name set from dollars in one function is not tainted in another.
    "const s = (heightCm / 100).toFixed(2);",
    "function a(cents) { const v = cents / 100; return v; }\nfunction b(n) { const v = n; return v.toFixed(0); }",
  ];
  for (const code of notMoney) {
    test(`leaves alone ${JSON.stringify(code)}`, () => {
      expect(findMoneyText(code)).toEqual([]);
    });
  }
});
