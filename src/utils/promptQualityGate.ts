/**
 * Quality Gate промптов — девять проверок конфигурации перед запуском.
 *
 * Проверки **ничего не блокируют** (как и остальные замечания «Здоровья
 * пайплайна»): они показывают, что именно в текстах промптов пропало, и уводят
 * к нужному агенту. Поэтому функция чистая: конфиги и книга на входе, список
 * замечаний на выходе — без стора, без сети и без форматирования.
 *
 * Что проверяем и почему именно это:
 *  1. статичность system — иначе рушится кэш промпта и ветка чата дробится;
 *  2. патчи ревизора — `{find, replace}` вместо чужого формата SEARCH/REPLACE;
 *  3. сохранение авторской разметки — маркеры `*…*`, `**…**`, `[[…]]`;
 *  4. сенсорная деталь — инструмент, а не квота: критерий на месте и без
 *     требования минимума (`utils/sensoryPolicy.ts`);
 *  5. реальное время — запрет сжимать сцену в ретроспективный пересказ;
 *  6. анти-утечка из примеров — образец задаёт приём, а не факты;
 *  7. JSON-контракты — `sourceQuote` у извлекателя и `severity` у контролёра.
 */
import { BUILT_IN_AGENT_IDS, type AgentConfig, type AgentId } from '../types/agent';
import { getPromptSetDefaults } from '../agents/prompts/sets';
import { PROMPT_SET_LABELS } from '../agents/prompts/sets/types';
import { resolvePromptSetId, type PromptSetSource } from '../data/workTypes';
import {
  demandsAddedSensory,
  demandsSensoryQuota,
  hasSensoryPolicy,
} from './sensoryPolicy';

/** Пункт чек-листа: что проверяли, чем кончилось и куда идти править. */
export interface QualityIssue {
  id: string;
  /** Короткая формулировка пункта — заголовок строки в панели. */
  label: string;
  ok: boolean;
  /** Что именно пропало или что означает ✓. */
  hint: string;
  /** Агент, у которого живёт правило: кнопка «Показать у агента». */
  agentId: AgentId;
}

const PLACEHOLDER = '{{';

/**
 * «Идеальная грамотность» как цель стиля. Ищем именно цель, а не запрет:
 * формулировка «не делай текст идеально грамотным» — законное правило
 * корректора и писателя, и она не должна считаться нарушением.
 */
const PERFECT_GRAMMAR_GOAL =
  /(?:добейся|доведи[^.;]{0,20}до|сделай[^.;]{0,20}|пиши[^.;]{0,20})\s*(?:идеальн|безупречн|абсолютн)[а-яё]*\s+грамотн/iu;

/** Текст промпта агента; пустая строка, если агента нет в наборе. */
function text(configs: Partial<Record<AgentId, AgentConfig>>, agentId: AgentId): string {
  return configs[agentId]?.systemPrompt ?? '';
}

/** Все ли перечисленные маркеры на месте (регистр не важен). */
function hasAll(source: string, markers: string[]): boolean {
  const lower = source.toLowerCase();
  return markers.every(marker => lower.includes(marker.toLowerCase()));
}

/**
 * Подсказка пункта «Сенсорная деталь работает на смысл».
 *
 * Три разных провала — три разных совета: квота в тексте писателя, требование
 * «добавь ощущений» в тексте редактора и пропавшее правило. Общий текст «что-то
 * не так» автору не помогает: он не знает, что именно убрать.
 */
function sensoryHint(writer: string, editor: string): string {
  if (demandsSensoryQuota(writer)) {
    return 'Промпт требует минимум ощущений на сцену: модель доберёт их до нормы, и сцена станет списком деталей. Уберите требование минимума — оставьте правило «деталь либо работает на смысл, либо её нет».';
  }
  if (demandsAddedSensory(editor)) {
    return 'Редактор обязан добавлять невизуальные ощущения: правка добирает запахи и звуки до нормы. Уберите требование минимума — правка не повод разбавить сцену.';
  }
  if (!hasSensoryPolicy(writer)) {
    return 'Пропало правило сенсорной детали: сцены схлопнутся в описание «что видно». Верните строку «Сенсорная деталь — инструмент, а не квота».';
  }
  return 'Писатель требует деталь, которая работает на сцену, а не квоту запахов и звуков.';
}

/**
 * Агенты, чей текст несёт плейсхолдеры `{{…}}`.
 *
 * Вынесено отдельно, чтобы страж можно было проверить на подменённом наборе:
 * дефолты приходят из реестра, и «сломать» их в тесте иначе нечем.
 */
export function findPlaceholderAgents(
  configs: Partial<Record<AgentId, { systemPrompt?: string }>>
): AgentId[] {
  return BUILT_IN_AGENT_IDS.filter(id =>
    (configs[id]?.systemPrompt ?? '').includes(PLACEHOLDER)
  );
}

/**
 * Пункт 1 отдельный: плейсхолдеры запрещены в **дефолтном** тексте набора, а в
 * собственной правке автора они допустимы — там их подставляет рендерер.
 */
function checkStaticSystem(
  defaults: Record<AgentId, AgentConfig>,
  setIdLabel: string
): QualityIssue {
  const withPlaceholders = findPlaceholderAgents(defaults);
  return {
    id: 'static-system',
    label: 'System-промпт статичен',
    ok: withPlaceholders.length === 0,
    hint:
      withPlaceholders.length === 0
        ? `В наборе «${setIdLabel}» нет плейсхолдеров: префикс запроса не меняется от главы к главе.`
        : `Плейсхолдеры в дефолтном тексте: ${withPlaceholders.join(', ')}. Они обнуляют кэш промпта — переносите значения в блоки задания.`,
    agentId: 'writer',
  };
}

/**
 * Семь проверок качества промптов для книги (`null` — базовый набор).
 *
 * `configs` — действующие конфиги набора книги (их отдаёт `useAgentConfigs`):
 * проверяем то, что реально уйдёт в модель, включая правки автора. Книга нужна
 * только чтобы выбрать набор, поэтому принимаем `PromptSetSource`.
 */
export function auditPromptQuality(
  configs: Partial<Record<AgentId, AgentConfig>>,
  book: PromptSetSource | null
): QualityIssue[] {
  const setId = book ? resolvePromptSetId(book) : 'base';
  const defaults = getPromptSetDefaults(setId);

  const writer = text(configs, 'writer');
  const editor = text(configs, 'editor');
  const reviser = text(configs, 'reviser');
  const continuity = text(configs, 'continuityChecker');
  const extractor = text(configs, 'entityExtractor');

  return [
    checkStaticSystem(defaults, PROMPT_SET_LABELS[setId]),
    {
      id: 'reviser-patches',
      label: 'Ревизор отдаёт патчи {find, replace}',
      ok:
        hasAll(reviser, ['"find"', '"replace"']) &&
        !reviser.toUpperCase().includes('<<<<<<< SEARCH'),
      hint: hasAll(reviser, ['"find"', '"replace"'])
        ? 'Формат патчей совпадает с тем, что применяет `patchApplier`.'
        : 'В тексте ревизора нет контракта «find / replace»: правка не применится, и глава будет переписана целиком.',
      agentId: 'reviser',
    },
    {
      id: 'markup-preserved',
      label: 'Авторская разметка сохраняется',
      ok: hasAll(writer, ['Авторская разметка']) && hasAll(editor, ['Авторская разметка']),
      hint: hasAll(writer, ['Авторская разметка']) && hasAll(editor, ['Авторская разметка'])
        ? 'Курсив, выделение и системные блоки `[[…]]` защищены у писателя и редактора.'
        : 'Пропало правило разметки: `*…*`, `**…**`, `__…__` и `[[…]]` начнут теряться при правке.',
      agentId: 'editor',
    },
    {
      id: 'sensory-anchors',
      label: 'Сенсорная деталь работает на смысл',
      ok:
        hasSensoryPolicy(writer) &&
        !demandsSensoryQuota(writer) &&
        !demandsAddedSensory(editor),
      hint: sensoryHint(writer, editor),
      agentId: 'writer',
    },
    {
      id: 'real-time',
      label: 'Сцена в реальном времени',
      ok: hasAll(writer, ['ретроспективный пересказ']) && hasAll(editor, ['в пересказ']),
      hint:
        hasAll(writer, ['ретроспективный пересказ']) && hasAll(editor, ['в пересказ'])
          ? 'Ключевая сцена идёт шаг за шагом — ни писатель, ни редактор не сжимают её в пересказ.'
          : 'Пропал запрет пересказа: живая сцена снова станет «потом они долго шли».',
      agentId: 'writer',
    },
    {
      id: 'example-leak',
      label: 'Анти-утечка из примеров',
      ok:
        hasAll(writer, ['не переноси из него слова, имена и факты']) &&
        hasAll(editor, ['не переноси из него слова, имена и факты']) &&
        hasAll(reviser, ['Анти-утечка']),
      hint: 'Образец задаёт приём, а не содержание: слова, имена и факты из него в главу не переезжают.',
      agentId: 'reviser',
    },
    {
      id: 'fact-lock',
      label: 'Факт-замок: факты, числа и имена неприкосновенны',
      ok:
        hasAll(editor, ['НЕ МЕНЯЙ', 'факты']) &&
        (hasAll(reviser, ['не меняй факт']) || hasAll(reviser, ['не придумывай'])) &&
        !PERFECT_GRAMMAR_GOAL.test(writer) &&
        !PERFECT_GRAMMAR_GOAL.test(editor) &&
        !PERFECT_GRAMMAR_GOAL.test(reviser),
      hint:
        hasAll(editor, ['НЕ МЕНЯЙ', 'факты']) &&
        (hasAll(reviser, ['не меняй факт']) || hasAll(reviser, ['не придумывай']))
          ? 'Редактор и ревизор меняют форму, но не факты: числа, имена и события остаются автора.'
          : 'Факт-замок ослаб: правка снова может изменить число, имя или событие под видом стиля.',
      agentId: 'reviser',
    },
    {
      id: 'no-perfect-grammar-goal',
      label: '«Идеальная грамотность» — не цель прозы',
      ok: ![writer, editor, reviser].some(text => PERFECT_GRAMMAR_GOAL.test(text)),
      hint:
        'Грамотность как цель стирает голос: механику правит корректор, а писатель и редактор не требуют «идеального» текста.',
      agentId: 'editor',
    },
    {
      id: 'json-contracts',
      label: 'JSON-контракты: sourceQuote и severity',
      ok: hasAll(extractor, ['"sourceQuote"']) && hasAll(continuity, ['"severity"']),
      hint:
        hasAll(extractor, ['"sourceQuote"']) && hasAll(continuity, ['"severity"'])
          ? 'Извлечение сущностей требует дословную цитату, непрерывность — шкалу severity.'
          : 'Контракт схемы нарушен: без `sourceQuote` дифф отбросится, без `severity` замечания потеряют вес.',
      agentId: 'continuityChecker',
    },
  ];
}
