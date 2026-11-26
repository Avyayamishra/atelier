/**
 * ATELIER — FORMULA LANGUAGE TYPES
 *
 * Phase 6 gives the analytics layer its own small, deterministic expression
 * language — Tableau-flavoured. Column references read `[Column Name]`,
 * aggregates look like `SUM(Profit) / SUM(Sales) * 100`, arithmetic,
 * comparisons and logic compose as expected. Everything here is pure data:
 * tokens, an AST, a function registry contract and the error model. The
 * lexer / parser / evaluator never touch React, the network or the DOM.
 */

/* ------------------------------------------------------------------ *
 * Tokens
 * ------------------------------------------------------------------ */

export type TokenType =
  | "ident" // bare identifier: Profit, SUM
  | "column" // [Column Name]
  | "number" // 12, 12.5, .5
  | "string" // 'text' or "text"
  | "boolean" // TRUE / FALSE
  | "null" // NULL
  | "op" // + - * / % ^ = != <> < <= > >=
  | "and" // AND
  | "or" // OR
  | "not" // NOT
  | "lparen"
  | "rparen"
  | "comma";

export interface Token {
  type: TokenType;
  /** the raw source text of the token */
  text: string;
  /** 0-based character offset in the source formula */
  start: number;
  /** character just past the token (start + text.length) */
  end: number;
}

/* ------------------------------------------------------------------ *
 * AST
 * ------------------------------------------------------------------ */

export interface LiteralNode {
  kind: "literal";
  value: number | string | boolean | null;
  /** token span for highlighting and error underlines */
  start: number;
  end: number;
}

export interface ColumnRefNode {
  kind: "column";
  /** column name without brackets */
  name: string;
  start: number;
  end: number;
}

export interface FuncCallNode {
  kind: "call";
  /** canonical (upper-cased) function name, e.g. "SUM" */
  name: string;
  args: AstNode[];
  start: number;
  end: number;
}

export interface UnaryNode {
  kind: "unary";
  op: "-" | "+";
  operand: AstNode;
  start: number;
  end: number;
}

export interface BinaryNode {
  kind: "binary";
  op: "+" | "-" | "*" | "/" | "%" | "^" | "=" | "!=" | "<" | "<=" | ">" | ">=";
  left: AstNode;
  right: AstNode;
  start: number;
  end: number;
}

export interface LogicalNode {
  kind: "logical";
  op: "and" | "or";
  left: AstNode;
  right: AstNode;
  start: number;
  end: number;
}

export interface NotNode {
  kind: "not";
  operand: AstNode;
  start: number;
  end: number;
}

export type AstNode =
  | LiteralNode
  | ColumnRefNode
  | FuncCallNode
  | UnaryNode
  | BinaryNode
  | LogicalNode
  | NotNode;

/* ------------------------------------------------------------------ *
 * Runtime values
 * ------------------------------------------------------------------ */

/** The four runtime scalar types the language moves around. */
export type FormulaValue = number | string | boolean | null;

/** The declared type of an expression — used for validation and colouring. */
export type FormulaType = "number" | "text" | "boolean" | "unknown";

/* ------------------------------------------------------------------ *
 * Errors
 * ------------------------------------------------------------------ */

export type FormulaErrorKind =
  | "syntax" // the text could not be parsed
  | "unknown-column"
  | "unknown-function"
  | "arity" // wrong number of arguments
  | "type" // operands of the wrong runtime type
  | "aggregate-mix" // bare column outside an aggregate in aggregate context
  | "literal"; // bad literal (malformed number…)

/** One issue found in a formula, positioned for underlining. */
export interface FormulaError {
  kind: FormulaErrorKind;
  message: string;
  /** 0-based character range, or null when the problem is not located */
  start: number | null;
  end: number | null;
}

/* ------------------------------------------------------------------ *
 * Function registry contract
 * ------------------------------------------------------------------ */

/** Where a function may be used. */
export type FunctionScope = "aggregate" | "scalar" | "both";

/** What the function returns (for validation and suggestions). */
export interface FunctionMeta {
  /** canonical upper-case name */
  name: string;
  /** human signature, e.g. "SUM(expr)" */
  signature: string;
  /** one-line description shown in the suggestion list */
  description: string;
  /** minimum number of arguments */
  minArgs: number;
  /** maximum number of arguments (Infinity for variadic) */
  maxArgs: number;
  scope: FunctionScope;
  /** argument type expectation (best effort — "any" accepts anything) */
  argType: FormulaType | "any";
  /** the value type the function produces */
  returns: FormulaType;
  /** grouping key for the suggestion list */
  category: "aggregate" | "math" | "logical" | "text" | "date";
  /** example text offered by the editor's hint chips */
  example: string;
}
