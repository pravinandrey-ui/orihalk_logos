/**
 * Человеческие подписи замечаний прозы.
 *
 * Один словарь на аналитику и панель «Почему текст такой»: код детектора
 * (`abstract-sensory`) — машинный ключ, автору нужно название симптома.
 */
import type { ProseIssueKind } from './types';

export const PROSE_ISSUE_LABELS: Record<ProseIssueKind, string> = {
  'abstract-opening': 'Абстрактное открытие',
  'sensory-overload': 'Сенсорный перегруз',
  'smell-template': 'Шаблон «пахло … и …»',
  'simile-density': 'Плотность сравнений',
  'repeated-ngram': 'Повторы',
  'unexplained-term': 'Термин без опоры',
  'cliche-ending': 'Финал-клише',
  'abstract-sensory': 'Абстракция в сенсорике',
  'appositive-triad': 'Аппозиция-триада',
  'double-qualifier': 'Двойной усилитель',
  'paragraph-simile-overload': 'Сравнения в абзаце',
  'latex-math': 'Формула в тексте',
  'tense-shift': 'Смена времени',
  'document-density': 'Канцелярщина',
  'short-reply-run': 'Рубленый диалог',
  'monotone-syntax': 'Однообразный синтаксис',
  'mechanical-contrast': 'Механическое противопоставление',
  retelling: 'Пересказ вместо сцены',
};

/** Подпись по коду; неизвестный код остаётся собой, а не пустой строкой. */
export function proseIssueLabel(kind: string): string {
  return PROSE_ISSUE_LABELS[kind as ProseIssueKind] || kind;
}
