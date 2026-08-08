/**
 * RFC-0005 §4.4 expression language: + - * /, ratio(a, b), integer literals,
 * counter identifiers. No comparison, no conditionals — by design.
 *
 * Grammar (recursive descent):
 *   expr    := term (("+" | "-") term)*
 *   term    := factor (("*" | "/") factor)*
 *   factor  := number | identifier | "ratio" "(" expr "," expr ")" | "(" expr ")"
 */

import { Rational, fromInt, add, sub, mul, div, ratio } from "./fixed_point";

type Token =
  | { kind: "num"; value: bigint }
  | { kind: "ident"; name: string }
  | { kind: "op"; op: "+" | "-" | "*" | "/" }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "comma" };

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n") {
      i++;
    } else if (c >= "0" && c <= "9") {
      let j = i;
      while (j < src.length && src[j] >= "0" && src[j] <= "9") j++;
      if (src[j] === ".") throw new Error(`float literal at ${i}: floats are banned (§4.4)`);
      tokens.push({ kind: "num", value: BigInt(src.slice(i, j)) });
      i = j;
    } else if (/[a-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[a-z0-9_]/.test(src[j])) j++;
      tokens.push({ kind: "ident", name: src.slice(i, j) });
      i = j;
    } else if (c === "+" || c === "-" || c === "*" || c === "/") {
      tokens.push({ kind: "op", op: c });
      i++;
    } else if (c === "(") {
      tokens.push({ kind: "lparen" });
      i++;
    } else if (c === ")") {
      tokens.push({ kind: "rparen" });
      i++;
    } else if (c === ",") {
      tokens.push({ kind: "comma" });
      i++;
    } else {
      throw new Error(`unexpected character '${c}' at ${i}`);
    }
  }
  return tokens;
}

export type Env = (name: string) => Rational;

class Parser {
  private pos = 0;
  constructor(private tokens: Token[], private env: Env) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private next(): Token {
    const t = this.tokens[this.pos++];
    if (!t) throw new Error("unexpected end of expression");
    return t;
  }

  private expect(kind: Token["kind"]): void {
    const t = this.next();
    if (t.kind !== kind) throw new Error(`expected ${kind}, got ${t.kind}`);
  }

  expr(): Rational {
    let value = this.term();
    for (;;) {
      const t = this.peek();
      if (t?.kind === "op" && (t.op === "+" || t.op === "-")) {
        this.pos++;
        const rhs = this.term();
        value = t.op === "+" ? add(value, rhs) : sub(value, rhs);
      } else {
        return value;
      }
    }
  }

  private term(): Rational {
    let value = this.factor();
    for (;;) {
      const t = this.peek();
      if (t?.kind === "op" && (t.op === "*" || t.op === "/")) {
        this.pos++;
        const rhs = this.factor();
        value = t.op === "*" ? mul(value, rhs) : div(value, rhs);
      } else {
        return value;
      }
    }
  }

  private factor(): Rational {
    const t = this.next();
    if (t.kind === "num") return { num: t.value, den: 1n };
    if (t.kind === "ident") {
      if (t.name === "ratio") {
        this.expect("lparen");
        const a = this.expr();
        this.expect("comma");
        const b = this.expr();
        this.expect("rparen");
        return ratio(a, b);
      }
      return this.env(t.name);
    }
    if (t.kind === "lparen") {
      const value = this.expr();
      this.expect("rparen");
      return value;
    }
    throw new Error(`unexpected token ${t.kind}`);
  }

  done(): boolean {
    return this.pos === this.tokens.length;
  }
}

/** Evaluate a formula over counter values. Result is an exact rational; caller renders via toFixed3. */
export function evaluate(formula: string, env: Env): Rational {
  const parser = new Parser(tokenize(formula), env);
  const value = parser.expr();
  if (!parser.done()) throw new Error(`trailing tokens in formula: ${formula}`);
  return value;
}

/** Env over a plain counters map; unknown counter is a hard error (manifest bug, not data). */
export function countersEnv(counters: Record<string, number>): Env {
  return (name) => {
    const v = counters[name];
    if (v === undefined) throw new Error(`unknown counter '${name}' in formula`);
    if (!Number.isInteger(v)) throw new Error(`counter '${name}' is not an integer: ${v}`);
    return fromInt(v);
  };
}
