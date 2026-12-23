/**
 * A small validator for the JSON Schema keywords the style pack schema uses, so that the schema
 * file can be tested against the validator the program uses without a dependency. It answers
 * valid or not; unknown keywords are ignored, so a keyword added to the schema must be added
 * here too (the test of the schema covers each one it uses).
 */

type Schema = Record<string, unknown>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function typeMatches(type: string, value: unknown): boolean {
  switch (type) {
    case 'object':
      return isObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      throw new Error(`unsupported type ${type}`);
  }
}

/** Whether `value` is valid against `schema`; `$ref`s are looked up in `root`. */
export function schemaAccepts(root: Schema, schema: unknown, value: unknown): boolean {
  if (schema === true || (isObject(schema) && Object.keys(schema).length === 0)) return true;
  if (!isObject(schema)) return false;
  const s = schema;
  if (typeof s.$ref === 'string') {
    const target = s.$ref
      .split('/')
      .slice(1)
      .reduce<unknown>((at, key) => (isObject(at) ? at[key] : undefined), root);
    if (!schemaAccepts(root, target, value)) return false;
  }
  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
    if (!types.some((type) => typeMatches(type, value))) return false;
  }
  if ('const' in s && JSON.stringify(s.const) !== JSON.stringify(value)) return false;
  if (
    Array.isArray(s.enum) &&
    !s.enum.some((entry) => JSON.stringify(entry) === JSON.stringify(value))
  )
    return false;
  if (typeof value === 'string') {
    if (typeof s.pattern === 'string' && !new RegExp(s.pattern).test(value)) return false;
    if (typeof s.minLength === 'number' && value.length < s.minLength) return false;
    if (typeof s.maxLength === 'number' && value.length > s.maxLength) return false;
  }
  if (typeof value === 'number') {
    if (typeof s.minimum === 'number' && value < s.minimum) return false;
    if (typeof s.maximum === 'number' && value > s.maximum) return false;
    if (typeof s.exclusiveMinimum === 'number' && value <= s.exclusiveMinimum) return false;
    if (typeof s.exclusiveMaximum === 'number' && value >= s.exclusiveMaximum) return false;
  }
  if (Array.isArray(value)) {
    if (typeof s.minItems === 'number' && value.length < s.minItems) return false;
    if (typeof s.maxItems === 'number' && value.length > s.maxItems) return false;
    if (s.items !== undefined && !value.every((item) => schemaAccepts(root, s.items, item)))
      return false;
  }
  if (isObject(value) && !objectAccepts(root, s, value)) return false;
  if (s.not !== undefined && schemaAccepts(root, s.not, value)) return false;
  if (Array.isArray(s.allOf) && !s.allOf.every((part) => schemaAccepts(root, part, value)))
    return false;
  if (
    Array.isArray(s.oneOf) &&
    s.oneOf.filter((part) => schemaAccepts(root, part, value)).length !== 1
  )
    return false;
  if (Array.isArray(s.anyOf) && !s.anyOf.some((part) => schemaAccepts(root, part, value)))
    return false;
  return true;
}

function objectAccepts(root: Schema, s: Schema, value: Record<string, unknown>): boolean {
  const keys = Object.keys(value);
  if (Array.isArray(s.required) && !s.required.every((key) => Object.hasOwn(value, key as string)))
    return false;
  if (typeof s.minProperties === 'number' && keys.length < s.minProperties) return false;
  if (typeof s.maxProperties === 'number' && keys.length > s.maxProperties) return false;
  if (
    s.propertyNames !== undefined &&
    !keys.every((key) => schemaAccepts(root, s.propertyNames, key))
  )
    return false;
  if (isObject(s.dependentRequired)) {
    for (const [key, needed] of Object.entries(s.dependentRequired)) {
      if (
        Object.hasOwn(value, key) &&
        Array.isArray(needed) &&
        !needed.every((other) => Object.hasOwn(value, other as string))
      ) {
        return false;
      }
    }
  }
  const properties = isObject(s.properties) ? s.properties : {};
  for (const key of keys) {
    if (Object.hasOwn(properties, key)) {
      if (!schemaAccepts(root, properties[key], value[key])) return false;
    } else if (s.additionalProperties === false) {
      return false;
    } else if (
      isObject(s.additionalProperties) &&
      !schemaAccepts(root, s.additionalProperties, value[key])
    ) {
      return false;
    }
  }
  return true;
}
