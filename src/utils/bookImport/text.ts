/**
 * Обрезка текста для метаданных импорта.
 *
 * Одна функция на все места, где строку из ответа модели (или из файла) нужно
 * уложить в лимит поля: `…` ставится только когда текст реально обрезан, а
 * висячие пробелы не остаются.
 */
export function clampText(value: string, limit: number): string {
  const text = (value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}
