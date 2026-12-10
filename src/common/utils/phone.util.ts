/**
 * Normalises Iraqi mobile numbers to E.164 (+9647XXXXXXXXX).
 * Accepts: 07701234567, 7701234567, 9647701234567, +964 770 123 4567, Arabic-Indic digits.
 * Returns null when the number is not a valid Iraqi mobile.
 */
export function normalizeIraqiPhone(input: string): string | null {
  const western = input.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  let digits = western.replace(/\D/g, '');

  if (digits.startsWith('00964')) digits = digits.slice(5);
  else if (digits.startsWith('964')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);

  return /^7[0-9]{9}$/.test(digits) ? `+964${digits}` : null;
}

export const IRAQI_PHONE_REGEX = /^(\+?964|0)?\s?7[0-9\s]{9,12}$/;
