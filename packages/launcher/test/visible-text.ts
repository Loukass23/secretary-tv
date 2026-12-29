// Tells the words a source file has for the viewer from its other strings (french.test.ts, docs/language.md), reading the
// file as the compiler does. It goes by the look of a string and by where it stands: a word with a capital, or several
// words, that is no key, class, error, comparison or call of code. What it takes for a text and is none goes on a list there.
import ts from "typescript";

export interface Found {
  /** `{}` stands for what a template fills in. */
  text: string;
  line: number;
  /** Handed to `tr` or `trn`. */
  spoken: boolean;
  /** In a table of the module, which may not call `tr`: the screen that draws it does. */
  table: boolean;
}

/** Properties and attributes that never reach the viewer. */
const SILENT = new Set(["class", "key", "id", "src", "style", "type", "kind", "icon", "href", "area", "phase", "status", "fill", "d", "viewBox", "axis", "mode", "accept", "headers", "method", "transform", "deviceName", "cause", "tab", "category", "css", "preserveAspectRatio"]);
/** Those that do: there one small word counts too ("films"). */
const SHOWN = new Set(["label", "title", "sub", "meta", "kicker", "hint", "value", "about", "blurb", "unit", "heading", "text", "reply", "note", "greeting", "badge", "left"]);
/** Calls whose words are for the console, for code, or for the phone, which has its own (tv-kit typing.ts). */
const SILENT_CALL = /^(?:console\.\w+|fetch|\w*Error|RegExp|URL|Worker|Blob|useTyping)$|\.(?:getItem|setItem|removeItem|startsWith|endsWith|includes|indexOf|split|join|replace|test|match|get|set|has|append|createElement|addEventListener|removeEventListener|getPropertyValue|setProperty|setAttribute|getAttribute|matches|closest|querySelector|querySelectorAll|open)$/;
/** An error whose words are shown as they are (launcher brain.ts). */
const SHOWN_ERROR = "NestError";

const WORDS = /\p{L}{2,}/u;
const KEY_NAME = /^(?:Up|Down|Left|Right|Enter|Escape|Arrow\w+)$/;
const looksSpoken = (t: string): boolean =>
  WORDS.test(t) &&
  !/[<=]|\w-\w+: |^\(|\w\/\w+[.;]/.test(t) &&
  !KEY_NAME.test(t) &&
  // A class or several, and what is written without a space as an address, an id or a path is.
  !/^(?:[a-z]+(?:-[a-z0-9]+)+\s*)+$/.test(t) &&
  !/^[\w-]+(?:[/:.#][\w/:.#-]*)+$/.test(t) &&
  (/^[^\p{L}]*\p{Lu}\p{Ll}/u.test(t) || /\p{L}{2,}[,.:;?!…]? +(?:\{\}|\p{L})/u.test(t) || /\{\} +\p{L}{2,}/u.test(t));

const nameOf = (n: ts.Node): string =>
  ts.isIdentifier(n) || ts.isStringLiteral(n) ? n.text : ts.isPropertyAccessExpression(n) ? `${nameOf(n.expression)}.${n.name.text}` : ts.isCallExpression(n) ? nameOf(n.expression) : "";

function textOf(n: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(n)) return n.text;
  if (ts.isTemplateExpression(n)) return n.head.text + n.templateSpans.map((s) => `{}${s.literal.text}`).join("");
  if (ts.isJsxText(n)) return n.text.replace(/\s+/g, " ").trim();
  return undefined;
}

const COMPARES = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.InKeyword]);

/** Where a string stands: undefined where no words for the viewer are. */
function place(n: ts.Node): { spoken: boolean; table: boolean; shown: boolean } | undefined {
  let [spoken, table, shown] = [false, true, false];
  for (let at: ts.Node = n; at.parent; at = at.parent) {
    const p = at.parent;
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isTypeNode(p)) return undefined;
    if (ts.isPropertyAssignment(p) && p.name === at) return undefined;
    if (ts.isElementAccessExpression(p) && p.argumentExpression === at) return undefined;
    if (ts.isCaseClause(p) && p.expression === at) return undefined;
    if (ts.isBinaryExpression(p) && COMPARES.has(p.operatorToken.kind)) return undefined;
    if (ts.isPropertyAssignment(p) || ts.isJsxAttribute(p)) {
      const name = nameOf(p.name);
      if (!spoken && !shown && SILENT.has(name)) return undefined;
      shown ||= SHOWN.has(name);
    }
    if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
      const i = p.arguments?.indexOf(at as ts.Expression) ?? -1;
      const called = nameOf(p.expression);
      if ((called === "tr" && i === 0) || (called === "trn" && (i === 1 || i === 2))) spoken = true;
      else if (i >= 0 && !spoken && called !== SHOWN_ERROR && SILENT_CALL.test(called)) return undefined;
    }
    if (ts.isFunctionLike(p)) table = false;
  }
  return { spoken, table, shown };
}

export function visibleText(name: string, code: string): Found[] {
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: Found[] = [];
  const visit = (n: ts.Node): void => {
    const text = textOf(n);
    const at = text?.trim() ? place(n) : undefined;
    if (text && at && (at.spoken || (ts.isJsxText(n) ? WORDS.test(text) : looksSpoken(text) || (at.shown && /^\p{L}{2,}$/u.test(text))))) {
      out.push({ text, line: file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1, spoken: at.spoken, table: at.table });
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return out;
}
