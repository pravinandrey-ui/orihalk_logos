import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { PROMPT_SET_IDS, PROMPT_SET_LABELS } from '../prompts/sets/types';
import { getPromptSetDefaults } from '../prompts/sets';
import { META_AGENT_CONFIGS } from '../prompts/meta';
import {
  demandsAddedSensory,
  demandsSensoryQuota,
  hasSensoryPolicy,
} from '../../utils/sensoryPolicy';
import type { AgentId } from '../../types/agent';

/**
 * Гигиена текста промптов — один страж на все двадцать наборов и мета-агентов.
 *
 * Два класса дефектов, которые иначе видны только в живом прогоне:
 *
 *  1. **Двойное экранирование кавычек.** В тексте правил оставалось `\"` вместо
 *     `"`: модель читает обратный слэш как часть синтаксиса и путает JSON-ключ с
 *     прозой. Дефект не ломает сборку — он ломает ответ.
 *  2. **Возврат сенсорной квоты.** «Не меньше двух невизуальных ощущений» —
 *     норма, которую модель добирает до числа; критерий — `sensoryPolicy`.
 *
 * Проверяем **действующие тексты дефолтов**, а не файлы: набор собирается
 * composer'ом (`sets/shared/`), и правка ядра должна доезжать до всех восемнадцати
 * жанровых наборов. Страж `promptAdapter` отдельный: его текст уходит модели, которая
 * переписывает промпты книги, — квота там возвращается в книгу мимо дефолтов.
 *
 * Экранирование проверяется **дважды**, потому что собранный текст его не
 * показывает: `\"` в шаблонном литерале даёт обычную `"`, и `systemPrompt`
 * выглядит здоровым при больном исходнике. Поэтому второй скан читает файлы
 * каталога `prompts/` байт в байт (ниже, блок «исходники»).
 */
const AGENT_IDS: AgentId[] = [
  'outliner',
  'writer',
  'editor',
  'entityExtractor',
  'continuityChecker',
  'betaReader',
  'critic',
  'reviser',
];

/** Обратный слэш + кавычка: двойное экранирование в тексте правила. */
const ESCAPED_QUOTE = '\\"';

describe('гигиена промптов: двадцать наборов', () => {
  it.each(PROMPT_SET_IDS)('«%s»: без двойного экранирования кавычек', setId => {
    const defaults = getPromptSetDefaults(setId);
    for (const agentId of AGENT_IDS) {
      const text = defaults[agentId]?.systemPrompt ?? '';
      expect(text, `${PROMPT_SET_LABELS[setId]}/${agentId}: \\" в прозе`).not.toContain(
        ESCAPED_QUOTE
      );
    }
  });

  it.each(PROMPT_SET_IDS)('«%s»: ни в одном агенте нет квоты ощущений', setId => {
    const defaults = getPromptSetDefaults(setId);
    for (const agentId of AGENT_IDS) {
      const text = defaults[agentId]?.systemPrompt ?? '';
      expect(
        demandsSensoryQuota(text),
        `${PROMPT_SET_LABELS[setId]}/${agentId}: требование минимума ощущений`
      ).toBe(false);
    }
  });

  it.each(PROMPT_SET_IDS)('«%s»: писатель несёт критерий, редактор не добирает сенсорику', setId => {
    const defaults = getPromptSetDefaults(setId);
    expect(hasSensoryPolicy(defaults.writer.systemPrompt)).toBe(true);
    expect(demandsAddedSensory(defaults.editor.systemPrompt)).toBe(false);
  });
});

describe('гигиена промптов: служебные агенты', () => {
  it('у всех мета-агентов нет двойного экранирования кавычек', () => {
    for (const agent of Object.values(META_AGENT_CONFIGS)) {
      expect(agent.systemPrompt, `${agent.id}: \\" в прозе`).not.toContain(ESCAPED_QUOTE);
    }
  });

  it('ни один мета-агент не требует минимума ощущений', () => {
    for (const agent of Object.values(META_AGENT_CONFIGS)) {
      expect(
        demandsSensoryQuota(agent.systemPrompt),
        `${agent.id}: требование минимума ощущений`
      ).toBe(false);
    }
  });

  it('адаптер промптов запрещает усиливать сенсорику', () => {
    const text = META_AGENT_CONFIGS.promptAdapter.systemPrompt;
    // Запрет — часть контракта: ответ всё равно проверяет код
    // (`agents/runner/promptAdapter.ts`), но текст обязан его объяснять.
    expect(text).toContain('Сенсорику не усиливать');
    expect(text).toContain('инструмент, а не квота');
    expect(demandsSensoryQuota(text)).toBe(false);
  });
});

/** Каталог промптов: файл на агента и набор. */
const PROMPTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../prompts');

interface PromptSource {
  /** Путь от корня проекта в POSIX-виде (не слэши ОС). */
  path: string;
  text: string;
}

function collectPromptSources(dir = PROMPTS_DIR, out: PromptSource[] = []): PromptSource[] {
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    if (statSync(full).isDirectory()) {
      collectPromptSources(full, out);
      continue;
    }
    if (entry.endsWith('.ts')) {
      out.push({ path: full.split('\\').join('/'), text: readFileSync(full, 'utf8') });
    }
  }
  return out;
}

/** Комментарии вырезаются тем же приёмом, что в `scripts/check-prompt-literals.mjs`. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/[^\n]*/g, '$1');
}

/**
 * Лишнее экранирование кавычки в литерале исходника.
 *
 * Состояние одно на файл: где мы находимся — в коде, в `'…'`, в `"…"` или в
 * `` `…` ``. Внутри двойных кавычек пара `\"` — норма (иначе литерал не
 * закрыть), внутри одинарных и шаблонных она бессмысленна: кавычка там литерал
 * не закрывает, и модель получает в тексте обратный слэш. `\\` съедает оба
 * символа и дефектом быть не может.
 */
function findEscapedQuotes(source: string): Array<{ line: number; fragment: string }> {
  const found: Array<{ line: number; fragment: string }> = [];
  type State = 'code' | 'single' | 'double' | 'template';
  let state: State = 'code';
  let line = 1;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (state === 'code') {
      if (char === '\n') line++;
      else if (char === "'") state = 'single';
      else if (char === '"') state = 'double';
      else if (char === '`') state = 'template';
      continue;
    }
    if (char === '\\') {
      const next = source[i + 1] ?? '';
      if (next === '"' && (state === 'single' || state === 'template')) {
        found.push({ line, fragment: source.slice(i, i + 2) });
      }
      if (next === '\n') line++;
      i++; // `\x` — пара: второй символ уже разобран
      continue;
    }
    if (char === '\n') line++;
    const closes =
      (state === 'single' && char === "'") ||
      (state === 'double' && char === '"') ||
      (state === 'template' && char === '`');
    if (closes) state = 'code';
  }
  return found;
}

describe('гигиена промптов: исходники', () => {
  it('в литералах промптов нет `\\"` вне двойных кавычек', () => {
    const offenders: string[] = [];
    for (const file of collectPromptSources()) {
      for (const defect of findEscapedQuotes(stripComments(file.text))) {
        offenders.push(`${file.path}:${defect.line} — лишнее экранирование кавычки`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
