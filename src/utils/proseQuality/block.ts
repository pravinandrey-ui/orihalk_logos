import { buildProseQualityReport } from './report';
import type { ProseIssue, ProseQualityOptions } from './types';

/**
 * Блок «[КАЧЕСТВО ПРОЗЫ]» для user-промпта.
 *
 * Детерминированные симптомы приходят модели как факт, а не как оценка: критик
 * видит их до чтения и не тратит внимание на поиск того, что уже измерено;
 * ревизор получает запрет добавлять новые сравнения и сенсорику.
 *
 * Пустой отчёт блока не создаёт: «всё хорошо» — это отсутствие текста, а не
 * ещё один абзац промпта.
 */

const GROUPS: Array<{ label: string; kinds: ProseIssue['kind'][] }> = [
  { label: 'Открытие', kinds: ['abstract-opening'] },
  { label: 'Сенсорный перегруз', kinds: ['sensory-overload', 'smell-template'] },
  { label: 'Клише и сравнения', kinds: ['simile-density', 'repeated-ngram'] },
  { label: 'Термины без опоры', kinds: ['unexplained-term'] },
  { label: 'Финал', kinds: ['cliche-ending'] },
  { label: 'Сенсорная абстракция', kinds: ['abstract-sensory'] },
  { label: 'Аппозиции-триады', kinds: ['appositive-triad'] },
  { label: 'Двойные усилители', kinds: ['double-qualifier'] },
  { label: 'Сравнения в абзаце', kinds: ['paragraph-simile-overload'] },
  { label: 'Формулы в тексте', kinds: ['latex-math'] },
  { label: 'Время повествования', kinds: ['tense-shift'] },
  { label: 'Канцелярщина', kinds: ['document-density'] },
  { label: 'Диалог', kinds: ['short-reply-run'] },
  { label: 'Синтаксис', kinds: ['monotone-syntax'] },
  { label: 'Противопоставления', kinds: ['mechanical-contrast'] },
  { label: 'Пересказ', kinds: ['retelling'] },
];

function quoteFor(issue: ProseIssue): string {
  if (!issue.quote) return '';
  const flat = issue.quote.replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  return ` «${flat.length > 100 ? `${flat.slice(0, 100)}…` : flat}»`;
}

export function buildProseQualityBlock(
  text: string,
  options: ProseQualityOptions & { audience?: 'critic' | 'reviser' } = {}
): string {
  if (!text.trim()) return '';
  const { audience = 'critic', ...qualityOptions } = options;
  const report = buildProseQualityReport(text, qualityOptions);
  if (report.issues.length === 0) return '';

  const lines: string[] = [];
  for (const group of GROUPS) {
    const issues = report.issues.filter(issue => group.kinds.includes(issue.kind));
    if (issues.length === 0) continue;
    for (const issue of issues) {
      lines.push(`- ${group.label}: ${issue.message}${quoteFor(issue)}`);
    }
  }

  const instruction =
    audience === 'critic'
      ? 'Это измеренные симптомы, а не приговор: подтверди их в weaknesses/concreteSuggestions, если они мешают сцене, и не выдумывай новых.'
      : 'Не добавляй новых сравнений и сенсорных деталей. Исправляй только то, что входит в паспорт правок, и не превращай правку в переписывание.';

  return `[КАЧЕСТВО ПРОЗЫ (детерминированная проверка)]\n${lines.join('\n')}\n${instruction}`;
}
