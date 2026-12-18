/* Small JSON-Schema validator (hand-written on purpose: every model reply is checked here,
 * whether or not the API also enforces a schema). Supports the subset our schemas use:
 * type (string|number|integer|boolean|array|object), required, properties, additionalProperties:false,
 * items, enum, minLength, maxLength, minItems, maxItems, minimum, maximum.
 * Returns an array of readable error strings; empty array means valid. */
export function validate(schema, value, path = '$') {
  const errs = [];
  const t = schema.type;
  const kind = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  const typeOk = !t || (t === 'integer' ? Number.isInteger(value) : t === 'number' ? kind === 'number' && Number.isFinite(value) : kind === t);
  if (!typeOk) return [`${path}: expected ${t}, got ${kind}`];
  if (schema.enum && !schema.enum.includes(value)) errs.push(`${path}: must be one of ${schema.enum.join(', ')}`);
  if (t === 'string') {
    if (schema.minLength != null && value.length < schema.minLength) errs.push(`${path}: shorter than ${schema.minLength} characters`);
    if (schema.maxLength != null && value.length > schema.maxLength) errs.push(`${path}: longer than ${schema.maxLength} characters`);
  }
  if (t === 'number' || t === 'integer') {
    if (schema.minimum != null && value < schema.minimum) errs.push(`${path}: below minimum ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) errs.push(`${path}: above maximum ${schema.maximum}`);
  }
  if (t === 'array') {
    if (schema.minItems != null && value.length < schema.minItems) errs.push(`${path}: needs at least ${schema.minItems} items, has ${value.length}`);
    if (schema.maxItems != null && value.length > schema.maxItems) errs.push(`${path}: allows at most ${schema.maxItems} items, has ${value.length}`);
    if (schema.items) value.forEach((v, i) => errs.push(...validate(schema.items, v, `${path}[${i}]`)));
  }
  if (t === 'object') {
    for (const k of schema.required || []) if (!(k in value)) errs.push(`${path}.${k}: required field is missing`);
    const props = schema.properties || {};
    for (const [k, sub] of Object.entries(props)) if (k in value) errs.push(...validate(sub, value[k], `${path}.${k}`));
    if (schema.additionalProperties === false) for (const k of Object.keys(value)) if (!(k in props)) errs.push(`${path}.${k}: unexpected field`);
  }
  return errs;
}

/* Models sometimes wrap JSON in ``` fences or add a sentence around it. Pull out the JSON text. */
export function extractJson(text) {
  let s = String(text ?? '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  if (!/^[\[{]/.test(s)) {
    const a = s.search(/[\[{]/);
    const b = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (a >= 0 && b > a) s = s.slice(a, b + 1);
  }
  return s;
}
