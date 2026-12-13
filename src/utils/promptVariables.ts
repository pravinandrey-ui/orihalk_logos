/**
 * Реестр плейсхолдеров «книжных» величин в промптах агентов.
 *
 * Единственный источник правды для цифр объёма — `utils/chapterVolume.ts`.
 * Пользователь может написать `{{chapterWords}}` в своём промпте (в «Агентах»,
 * override книги или шаблоне обёртки), и перед отправкой модель получит
 * диапазон из настроек книги. Незнакомые `{{…}}` не трогаем: чужие токены
 * должны дойти до модели как есть.
 */
import type { PromptVariables } from './chapterVolume';

interface PromptVariableDefinition {
  token: string;
  key: keyof PromptVariables;
  label: string;
  description: string;
}

/** Все поддерживаемые токены: используются и подстановкой, и чипами в редакторах. */
export const PROMPT_VARIABLES: readonly PromptVariableDefinition[] = [
  {
    token: '{{chapterWords}}',
    key: 'chapterWords',
    label: 'Объём главы',
    description: 'диапазон слов из настроек книги (например, 800–1600)',
  },
  {
    token: '{{chapterWordMin}}',
    key: 'chapterWordMin',
    label: 'Минимум главы',
    description: 'нижняя граница объёма главы',
  },
  {
    token: '{{chapterWordMax}}',
    key: 'chapterWordMax',
    label: 'Максимум главы',
    description: 'верхняя граница объёма главы',
  },
  {
    token: '{{chapterCount}}',
    key: 'chapterCount',
    label: 'Число глав',
    description: 'целевое число глав книги',
  },
  {
    token: '{{chaptersToFinale}}',
    key: 'chaptersToFinale',
    label: 'До финала',
    description: 'сколько глав осталось написать до финала (цель минус написанные главы)',
  },
  {
    token: '{{finaleChapter}}',
    key: 'finaleChapter',
    label: 'Финальная глава',
    description: 'номер финальной главы книги (целевое число глав)',
  },
  {
    token: '{{storyCount}}',
    key: 'storyCount',
    label: 'Число рассказов',
    description: 'сколько рассказов в сборнике (у книги и рассказа — 1)',
  },
  {
    token: '{{chaptersPerStory}}',
    key: 'chaptersPerStory',
    label: 'Глав в рассказе',
    description: 'сколько глав отведено одному рассказу (у книги и рассказа — 1)',
  },
];

/** Токены в виде allow-list (для проверок и тестов). */
export const PROMPT_VARIABLE_TOKENS: readonly string[] = PROMPT_VARIABLES.map(v => v.token);

/**
 * Подставляет значения переменных в текст. Замена через `split/join` — значения
 * не интерпретируют `$&`/`$'`. Незнакомые токены остаются как есть.
 */
export function applyPromptVariables(
  text: string,
  vars: PromptVariables | Partial<PromptVariables>
): string {
  if (!text) return text;
  return PROMPT_VARIABLES.reduce((acc, variable) => {
    const value = vars[variable.key];
    if (value === undefined) return acc;
    return acc.split(variable.token).join(value);
  }, text);
}
