/** Escapes `%`, `_` and `\` so user input is matched literally inside LIKE / ILIKE. */
export function escapeLike(value: string): string {
  return value.trim().replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * LIKE pattern for searching stored E.164 phones with what an admin types
 * ("0770 123", "770123"…). Returns a pattern that matches nothing when the
 * input has fewer than 3 digits.
 */
export function phonePattern(value: string): string {
  const digits = value.replace(/\D/g, '').replace(/^(00964|964|0)/, '');
  return digits.length >= 3 ? `%${digits}%` : '__no_match__';
}
