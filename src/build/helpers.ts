import { hexEncode, randomBytes } from '../bytes.js';

export type Builder<T> = { build(): T };

export function resolve<T>(value: T | Builder<T>): T {
  if (value && typeof value === 'object' && 'build' in value && typeof value.build === 'function') {
    return (value as Builder<T>).build();
  }
  return value as T;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** A random (version 4) UUID, from the runtime's CSPRNG. */
export function generateId(): string {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = hexEncode(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Produce a kebab-case slug from free text (generator helper, not schema validation). */
export function slugify(input: string): string {
  const raw = String(input ?? '')
    .trim()
    .toLowerCase();
  const slug = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-');
  if (!slug) throw new Error('dp1: slugify produced an empty slug');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error('dp1: slugify produced an invalid kebab-case slug');
  }
  return slug;
}
