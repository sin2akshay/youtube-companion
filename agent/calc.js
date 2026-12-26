/* A tiny arithmetic parser. MV3 extensions cannot use eval(), and eval on model output would be unsafe anyway.
 * Numbers, m:ss and h:mm:ss times (read as seconds), + - * / % ^, brackets, pi, e and the functions below. */
const FUNCS = {
  sqrt: Math.sqrt, exp: Math.exp, ln: Math.log, log10: Math.log10, abs: Math.abs, round: Math.round,
  floor: Math.floor, ceil: Math.ceil, min: Math.min, max: Math.max,
  sum: (...a) => a.reduce((x, y) => x + y, 0), avg: (...a) => a.reduce((x, y) => x + y, 0) / a.length,
};

export function evaluate(src) {
  const tokens = String(src).match(/\d+(?::\d{2}){1,2}|\d+(?:\.\d+)?(?:e[+-]?\d+)?|\*\*|[a-z_]\w*|\S/gi) || [];
  let i = 0;
  const peek = () => tokens[i];
  const take = (t) => { if (tokens[i] !== t) throw new Error(`expected "${t}" but found "${tokens[i] ?? 'end of input'}"`); i++; };

  function expr() { let v = term(); while (peek() === '+' || peek() === '-') v = tokens[i++] === '+' ? v + term() : v - term(); return v; }
  function term() {
    let v = unary();
    while (['*', '/', '%'].includes(peek())) { const op = tokens[i++], r = unary(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; }
    return v;
  }
  function unary() { if (peek() === '-') { i++; return -unary(); } return power(); }
  function power() { const v = atom(); if (peek() === '^' || peek() === '**') { i++; return v ** unary(); } return v; }
  function atom() {
    const t = tokens[i++];
    if (t === undefined) throw new Error('the expression ends too early');
    if (t === '(') { const v = expr(); take(')'); return v; }
    if (/^\d+:/.test(t)) return t.split(':').reduce((s, p) => s * 60 + Number(p), 0);
    if (/^\d/.test(t)) return Number(t);
    const name = t.toLowerCase();
    if (name === 'pi') return Math.PI;
    if (name === 'e') return Math.E;
    if (!Object.hasOwn(FUNCS, name)) throw new Error(`unknown name "${t}". Functions: ${Object.keys(FUNCS).join(', ')}`);
    take('(');
    const args = [expr()];
    while (peek() === ',') { i++; args.push(expr()); }
    take(')');
    return FUNCS[name](...args);
  }

  const value = expr();
  if (i < tokens.length) throw new Error(`unexpected "${tokens[i]}"`);
  if (!Number.isFinite(value)) throw new Error('the result is not a finite number (division by zero, or too large)');
  return value;
}
