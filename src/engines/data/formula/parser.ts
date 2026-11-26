/**
 * ATELIER — FORMULA PARSER
 *
 * Recursive descent over the token stream, with Tableau-shaped precedence:
 *
 *   or                     lowest
 *   and
 *   not
 *   =  !=  <  <=  >  >=    comparisons
 *   +  -                   additive
 *   *  /  %                multiplicative
 *   ^                      power (right associative)
 *   unary -                highest (besides parens / atoms)
 *
 * Function calls consume `NAME(arg, arg…)` — the name's arity is validated
 * later against the registry; the parser only shapes the tree. Every node
 * carries its source span so the editor can underline exactly the words
 * that are wrong.
 */

import type { AstNode, BinaryNode, Token } from "./types";
import { lex } from "./lexer";

export interface ParseResult {
  /** the parsed tree, or null when the source could not be parsed */
  ast: AstNode | null;
  /** the token stream (reused by the syntax highlighter — no double lexing) */
  tokens: Token[];
  /** syntax problems (positioned); empty when `ast` is present */
  errors: { message: string; start: number; end: number }[];
}

const BINARY_PRECEDENCE: Record<string, number> = {
  or: 1,
  and: 2,
  "=": 3,
  "!=": 3,
  "<": 3,
  "<=": 3,
  ">": 3,
  ">=": 3,
  "+": 4,
  "-": 4,
  "*": 5,
  "/": 5,
  "%": 5,
  "^": 6,
};

/** Binary precedence of a token, or 0 when it does not continue an expression. */
function precedenceOf(token: Token): number {
  switch (token.type) {
    case "op":
      return BINARY_PRECEDENCE[token.text] ?? 0;
    case "and":
      return BINARY_PRECEDENCE.and;
    case "or":
      return BINARY_PRECEDENCE.or;
    default:
      return 0;
  }
}

/** Does this binary token bind right-to-left? (only ^ does) */
const isRightAssoc = (text: string) => text === "^";

export function parseFormula(source: string): ParseResult {
  const tokens = lex(source);
  const errors: { message: string; start: number; end: number }[] = [];
  let pos = 0;

  const peek = (): Token | null => tokens[pos] ?? null;
  const take = (): Token | null => tokens[pos++] ?? null;

  /** fail helper — records an error and returns null upward */
  const fail = (message: string, token: Token | null): null => {
    const at = token ?? tokens[tokens.length - 1] ?? { start: source.length, end: source.length, text: "", type: "ident" as const };
    errors.push({ message, start: at.start, end: Math.max(at.end, at.start + 1) });
    return null;
  };

  /* ---- primary: literals, columns, calls, parens, unary ---- */

  function primary(): AstNode | null {
    const token = peek();
    if (token === null) return fail("The formula ends unexpectedly — an operand is missing here.", null);

    switch (token.type) {
      case "number": {
        take();
        const value = Number(token.text);
        if (!Number.isFinite(value)) {
          return fail(`"${token.text}" is not a readable number.`, token);
        }
        return { kind: "literal", value, start: token.start, end: token.end };
      }

      case "string": {
        take();
        if (token.text.length < 2) {
          return fail("This text is missing its closing quote.", token);
        }
        const value = token.text.slice(1, -1);
        return { kind: "literal", value, start: token.start, end: token.end };
      }

      case "boolean": {
        take();
        return { kind: "literal", value: token.text.toLowerCase() === "true", start: token.start, end: token.end };
      }

      case "null": {
        take();
        return { kind: "literal", value: null, start: token.start, end: token.end };
      }

      case "column": {
        take();
        const name = token.text.slice(1, token.text.endsWith("]") ? -1 : undefined);
        if (!token.text.endsWith("]")) {
          return fail(`"${name}" is missing its closing bracket "]".`, token);
        }
        if (name.trim() === "") {
          return fail("An empty column reference — name the column inside the brackets.", token);
        }
        return { kind: "column", name, start: token.start, end: token.end };
      }

      case "ident": {
        // function call: IDENT ( args )
        take();
        const next = peek();
        if (next && next.type === "lparen") {
          take(); // consume "("
          const args: AstNode[] = [];
          const closeParen = peek();
          if (closeParen && closeParen.type === "rparen") {
            take();
          } else {
            for (;;) {
              const arg = expression();
              if (arg === null) return null;
              args.push(arg);
              const separator = peek();
              if (separator && separator.type === "comma") {
                take();
                continue;
              }
              if (separator && separator.type === "rparen") {
                take();
                break;
              }
              if (separator === null) {
                return fail(`"${token.text}(…" is missing its closing ")".`, separator);
              }
              return fail(`Unexpected "${separator.text}" inside ${token.text}(…) — expected "," or ")".`, separator);
            }
          }
          return { kind: "call", name: token.text.toUpperCase(), args, start: token.start, end: (tokens[pos - 1] ?? token).end };
        }
        // bare identifier — only valid when it names a column (validated later)
        return { kind: "column", name: token.text, start: token.start, end: token.end };
      }

      case "lparen": {
        take();
        const inner = expression();
        if (inner === null) return null;
        const close = peek();
        if (close === null || close.type !== "rparen") {
          return fail(`This parenthesis is missing its closing ')'.`, close);
        }
        take();
        return inner;
      }

      case "op": {
        if (token.text === "-" || token.text === "+") {
          take();
          const operand = unary();
          if (operand === null) return null;
          return { kind: "unary", op: token.text as "-" | "+", operand, start: token.start, end: operand.end };
        }
        return fail(`Unexpected "${token.text}" — an operand is expected here.`, token);
      }

      case "not": {
        take();
        const operand = unary();
        if (operand === null) return null;
        return { kind: "not", operand, start: token.start, end: operand.end };
      }

      default:
        return fail(`Unexpected "${token.text}" — an operand is expected here.`, token);
    }
  }

  /** unary chains: - - x … (rare but harmless) */
  function unary(): AstNode | null {
    return primary();
  }

  /** the operator precedence core */
  function expression(minPrecedence = 0): AstNode | null {
    let left = primary();
    if (left === null) return null;

    for (;;) {
      const op = peek();
      if (op === null) break;
      const precedence = precedenceOf(op);
      if (precedence === 0 || precedence < minPrecedence) break;

      if (op.type === "and" || op.type === "or") {
        take();
        const right = expression(precedence + 1);
        if (right === null) return null;
        left = { kind: "logical", op: op.type, left, right, start: left.start, end: right.end };
        continue;
      }

      if (op.type === "op") {
        take();
        const right = expression(isRightAssoc(op.text) ? precedence : precedence + 1);
        if (right === null) return null;
        // "<>" normalises to "!=" so the evaluator sees one form
        const opText = op.text === "<>" ? "!=" : op.text;
        left = {
          kind: "binary",
          op: opText as BinaryNode["op"],
          left,
          right,
          start: left.start,
          end: right.end,
        };
        continue;
      }
      break;
    }
    return left;
  }

  const ast = expression();
  if (errors.length === 0 && ast !== null) {
    const trailing = peek();
    if (trailing !== null) {
      fail(`Unexpected "${trailing.text}" after the end of the formula.`, trailing);
    }
  }

  return { ast: errors.length === 0 ? ast : null, tokens, errors };
}
