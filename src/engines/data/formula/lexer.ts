/**
 * ATELIER — FORMULA LEXER
 *
 * Turns formula source text into positioned tokens. Pure, synchronous,
 * total: any character it does not understand becomes a one-character
 * "ident"-looking token the parser will reject with a precise span —
 * the lexer itself never throws. Bracketed column references and
 * quoted strings may span spaces; everything else is single-word.
 */

import type { Token, TokenType } from "./types";

/** Multi-character operators, longest first so ">=" beats ">". */
const OPERATORS: [string, TokenType][] = [
  ["<=", "op"],
  [">=", "op"],
  ["!=", "op"],
  ["<>", "op"],
  ["<", "op"],
  [">", "op"],
  ["=", "op"],
  ["+", "op"],
  ["-", "op"],
  ["*", "op"],
  ["/", "op"],
  ["%", "op"],
  ["^", "op"],
];

/** TRUE / FALSE / NULL / AND / OR / NOT (case-insensitive keywords). */
const KEYWORDS: Record<string, TokenType> = {
  true: "boolean",
  false: "boolean",
  null: "null",
  and: "and",
  or: "or",
  not: "not",
};

const isDigit = (c: string) => c >= "0" && c <= "9";
const isLetter = (c: string) =>
  (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
const isIdentChar = (c: string) => isLetter(c) || isDigit(c);

/**
 * Tokenize a formula. Trailing / interior whitespace is skipped and never
 * emitted as a token; the result is the complete token stream in order.
 */
export function lex(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < source.length) {
    const c = source[i];

    // whitespace — skipped
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i += 1;
      continue;
    }

    // [Column Name] — everything up to the closing bracket
    if (c === "[") {
      const close = source.indexOf("]", i + 1);
      const end = close === -1 ? source.length : close + 1;
      tokens.push({ type: "column", text: source.slice(i, end), start: i, end });
      i = end;
      continue;
    }

    // 'single' or "double" quoted string literal
    if (c === "'" || c === '"') {
      let j = i + 1;
      let closed = false;
      while (j < source.length) {
        if (source[j] === c) {
          closed = true;
          break;
        }
        j += 1;
      }
      const end = closed ? j + 1 : source.length;
      tokens.push({ type: "string", text: source.slice(i, end), start: i, end });
      i = end;
      continue;
    }

    // number: 123, 12.5, .5 (a leading dot is fine)
    if (isDigit(c) || (c === "." && isDigit(source[i + 1] ?? ""))) {
      let j = i;
      while (j < source.length && isDigit(source[j])) j += 1;
      if (source[j] === ".") {
        j += 1;
        while (j < source.length && isDigit(source[j])) j += 1;
      }
      // exponent: 1e6, 2.5e-3
      if (source[j] === "e" || source[j] === "E") {
        const after = source[j + 1];
        if (isDigit(after) || ((after === "+" || after === "-") && isDigit(source[j + 2] ?? ""))) {
          j += 2;
          while (j < source.length && isDigit(source[j])) j += 1;
        }
      }
      tokens.push({ type: "number", text: source.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }

    // identifier / keyword
    if (isLetter(c)) {
      let j = i;
      while (j < source.length && isIdentChar(source[j])) j += 1;
      const text = source.slice(i, j);
      const keyword = KEYWORDS[text.toLowerCase()];
      tokens.push({ type: keyword ?? "ident", text, start: i, end: j });
      i = j;
      continue;
    }

    if (c === "(") {
      tokens.push({ type: "lparen", text: c, start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (c === ")") {
      tokens.push({ type: "rparen", text: c, start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (c === ",") {
      tokens.push({ type: "comma", text: c, start: i, end: i + 1 });
      i += 1;
      continue;
    }

    // operators (longest match first)
    const op = OPERATORS.find(([text]) => source.startsWith(text, i));
    if (op) {
      tokens.push({ type: "op", text: op[0], start: i, end: i + op[0].length });
      i += op[0].length;
      continue;
    }

    // Unknown character — a single-char token the parser will reject
    tokens.push({ type: "ident", text: c, start: i, end: i + 1 });
    i += 1;
  }

  return tokens;
}
