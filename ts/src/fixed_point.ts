/**
 * Exact rational arithmetic over BigInt, rendered as fixed-point 3 decimals.
 *
 * RFC-0005 §4.4: floats are banned throughout expression evaluation, not only
 * in the result. Values enter as integers (counters); every intermediate is an
 * exact rational; round-half-up is applied exactly once, on the final result.
 */

export interface Rational {
  num: bigint; // numerator (carries the sign)
  den: bigint; // denominator, always > 0
}

export function fromInt(n: number | bigint): Rational {
  return { num: BigInt(n), den: 1n };
}

function normalizeSign(r: Rational): Rational {
  return r.den < 0n ? { num: -r.num, den: -r.den } : r;
}

export function add(a: Rational, b: Rational): Rational {
  return normalizeSign({ num: a.num * b.den + b.num * a.den, den: a.den * b.den });
}

export function sub(a: Rational, b: Rational): Rational {
  return normalizeSign({ num: a.num * b.den - b.num * a.den, den: a.den * b.den });
}

export function mul(a: Rational, b: Rational): Rational {
  return normalizeSign({ num: a.num * b.num, den: a.den * b.den });
}

/** Plain division. Division by exact zero is a hard error — use ratio() for the guarded form. */
export function div(a: Rational, b: Rational): Rational {
  if (b.num === 0n) throw new Error("division by zero (use ratio() for guarded division)");
  return normalizeSign({ num: a.num * b.den, den: a.den * b.num });
}

/** RFC-0005 §4.4: ratio(a, 0) = 0, always. */
export function ratio(a: Rational, b: Rational): Rational {
  if (b.num === 0n) return fromInt(0);
  return div(a, b);
}

export function isZero(r: Rational): boolean {
  return r.num === 0n;
}

/**
 * Render as canonical fixed-point string with exactly 3 decimals,
 * round-half-up (half away from zero), e.g. "75.000", "40.001", "-2.500".
 */
export function toFixed3(r: Rational): string {
  const SCALE = 1000n;
  const negative = r.num < 0n;
  const num = negative ? -r.num : r.num;
  const scaled = num * SCALE; // value * 1000 as exact rational scaled/den
  let q = scaled / r.den;
  const rem = scaled % r.den;
  // round-half-up on the |value|: remainder/den >= 1/2  →  bump
  if (rem * 2n >= r.den) q += 1n;
  const intPart = q / SCALE;
  const fracPart = q % SCALE;
  const sign = negative && q !== 0n ? "-" : "";
  return `${sign}${intPart}.${fracPart.toString().padStart(3, "0")}`;
}
