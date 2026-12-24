/** Дата по часам ученика в виде ГГГГ-ММ-ДД: toISOString() дал бы дату по UTC */
export function localDateKey(date = new Date()): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}
