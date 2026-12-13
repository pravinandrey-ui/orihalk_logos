/**
 * Подсчёт слов текста главы.
 *
 * Единственная реализация: `Chapter.wordCount` пишется стором при каждом
 * сохранении текста, поэтому счётчик и `volumeCounters` обязаны считать
 * одинаково (пробельные разделители, без стемминга).
 */
export function countWords(text: string): number {
  if (!text || !text.trim()) return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}
