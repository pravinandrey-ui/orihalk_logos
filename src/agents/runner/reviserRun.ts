/**
 * Ревизия главы: патчи, один ретрай по ненайденным якорям и явное полное переписывание.
 *
 * Живёт отдельно от остальных встроенных агентов, потому что у неё своя семантика
 * записи: результат ревизии может быть и текстом, и отказом, а решение «писать ли»
 * принимает `utils/revisionAccept.ts`. В `builtinAgents` остались агенты, чей ответ
 * либо пишется как есть, либо читается как данные.
 */

import { Book } from '../../types/book';
import { cleanGeneratedProse } from '../../utils/proseCleaner';
import { sanitizeText } from '../../utils/textHygiene';
import {
  applyRevisionPatches,
  parseRevisionPatches,
  type FailedPatch,
  type RevisionPatch,
} from '../../utils/patchApplier';
import { agentCallRoute, type CallRoute } from '../../utils/stageModelRouting';

import { STAGE_CALL, callWithFallback } from './call';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt, stageTemperature } from './config';
import { endsAtSentenceBoundary } from './proseBoundary';
import { buildReviserUserPrompt } from './promptBuilders';
import type { TokenHandler } from './context';

/** Режим правки: точечные патчи (по умолчанию) или полное переписывание главы. */
export type RevisionMode = 'patch' | 'full';

/**
 * Блок-переключатель режима: ревизор по умолчанию возвращает JSON-патчи, поэтому
 * «перепиши целиком» нельзя выразить температурой или настройкой — нужен явный
 * маркер в задании (его же видит модель в правиле 15 системного промпта).
 */
const FULL_REWRITE_BLOCK =
  '[РЕЖИМ: ПОЛНОЕ ПЕРЕПИСЫВАНИЕ]\nВерни ТОЛЬКО полный обновлённый текст главы — без JSON, без патчей и без служебных пометок.';

/**
 * Итог ревизии: текст и факт правок одной структурой.
 *
 * Вызывающему нужны не только символы, но и счётчики для журнала/диалога и
 * честный признак «писать нельзя». Строка этого не расскажет.
 */
export interface RevisionOutcome {
  /** Текст для записи в главу. При отказе — исходник без единого изменения. */
  text: string;
  applied: RevisionPatch[];
  failed: FailedPatch[];
  /** Якоря не сошлись и ретрай не помог: писать нельзя. */
  aborted: boolean;
  /** Ответ пришёл полным текстом, а не патчами. */
  rawText: boolean;
  /** Правок было больше `MAX_PATCHES` — применены первые. */
  truncated: boolean;
  /** Сколько вызовов модели сделано (2 — был ретрай по ненайденным якорям). */
  calls: number;
  /** Ответ похож на JSON-контракт патчей, но не разобран (битый/оборванный JSON). */
  malformed?: boolean;
  /** Ответ пришёл оборванным посреди фразы — писать его вместо главы нельзя. */
  truncatedResponse?: boolean;
}

/** Похож ли сырой ответ на JSON-контракт патчей, даже если он не разобрался. */
function looksLikePatchPayload(raw: string): boolean {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return cleaned.startsWith('{') || cleaned.startsWith('[');
}

/** Якорь в блоке ретрая: модель должна увидеть цитату, но не весь абзац. */
function clipAnchor(anchor: string): string {
  const flat = anchor.replace(/\s+/g, ' ').trim();
  return flat.length > 160 ? `${flat.slice(0, 160)}…` : flat;
}

/**
 * Блок ретрая: цитаты, которых нет в тексте, и просьба прислать патчи только для
 * них. Один дополнительный вызов при промахе дешевле полной регенерации главы и
 * не подменяет текст, который автор уже читал.
 */
function missingAnchorsBlock(failed: FailedPatch[]): string {
  return [
    '[НЕ НАЙДЕННЫЕ ЯКОРЯ]',
    'Прошлые правки не применились: эти цитаты не найдены в тексте главы дословно.',
    ...failed.map(item => `- ${item.reason}: «${clipAnchor(item.find)}»`),
    '',
    'Верни ТОЛЬКО JSON с патчами для этих правок. Цитируй текст главы дословно, вместе с соседними словами (не меньше 12 символов), и не добавляй новых правок.',
  ].join('\n');
}

/**
 * Ревизия главы.
 *
 * По умолчанию модель возвращает патчи `{ find, replace }`, а текст правится
 * локально (`utils/patchApplier.ts`): так одна фраза стоит одной фразы, а
 * соседние абзацы не дрейфуют. Если модель ответила не JSON (свой промпт,
 * внешний чат, старая версия) — ответ считается полным текстом.
 *
 * Если якорь не сошёлся, делается **один** ретрай по ненайденным цитатам. Не
 * помог — возвращается исходник с причинами: главу целиком переписывает только
 * явный `mode: 'full'`, выбранный автором, а не скрытый второй вызов.
 */
export async function runReviser(
  book: Book,
  /** Номер главы: фокал, ветка и метки автора привязаны к ней, а не к прогону. */
  chapterNumber: number | undefined,
  chapterContent: string,
  critiqueSummary: string,
  onToken?: TokenHandler,
  /** Маршрут модели этапа: он важнее маршрута «по агенту». */
  route?: CallRoute | null,
  options?: {
    mode?: RevisionMode;
    /**
     * Наблюдатель за патчами: счётчики и диапазоны для подсветки считает
     * вызывающий (`utils/revisionDiff.ts`), раннер остаётся про текст.
     * `aborted` — якоря не сошлись, текст не менялся.
     */
    onPatches?: (patches: RevisionPatch[], aborted: boolean) => void;
    /** Указание на прогон: сессионное, в книгу не пишется. */
    runDirective?: string;
  }
): Promise<RevisionOutcome> {
  const agent = getEffectiveAgentConfig('reviser', book);
  const systemPrompt = resolveAgentSystemPrompt(agent, book);
  // Один сборщик этапа: тот же билдер, что во внешнем чате. Пустой паспорт
  // правок резолвится внутри него (`resolveReviserCritique`).
  const userPrompt = buildReviserUserPrompt(
    chapterContent,
    critiqueSummary,
    book,
    chapterNumber,
    options?.runDirective
  );
  const callRoute = route ?? agentCallRoute(agent.id, book);
  const call = (prompt: string, json: boolean) =>
    callWithFallback(
      systemPrompt,
      prompt,
      stageTemperature(agent, callRoute),
      json,
      agent.name,
      onToken,
      agent.maxTokens,
      callRoute,
      book.id,
      STAGE_CALL
    );

  // Явный вход: автор нажал «Переписать целиком». Только он и переписывает.
  if (options?.mode === 'full') {
    const raw = await call(`${userPrompt}\n\n${FULL_REWRITE_BLOCK}`, false);
    const text = sanitizeText(cleanGeneratedProse(raw), 'generate').text;
    const truncatedResponse = !!text.trim() && !endsAtSentenceBoundary(text);
    return {
      text,
      applied: [],
      failed: [],
      aborted: false,
      rawText: true,
      truncated: false,
      calls: 1,
      ...(truncatedResponse ? { truncatedResponse: true } : {}),
    };
  }

  const raw = await call(userPrompt, true);
  const parsed = parseRevisionPatches(raw);
  // Не контракт патчей — значит полный текст: свои промпты и внешние чаты
  // продолжают работать. Писать его или предложить — решает `revisionAccept`.
  if (!parsed) {
    // Обрыв/битый JSON патч-ответа нельзя выдавать за «полный текст главы»:
    // иначе в предложение попал бы мусор вроде `{"replacements":[...`.
    if (looksLikePatchPayload(raw)) {
      return {
        text: chapterContent,
        applied: [],
        failed: [],
        aborted: false,
        rawText: false,
        truncated: false,
        calls: 1,
        malformed: true,
      };
    }
    const text = sanitizeText(cleanGeneratedProse(raw), 'generate').text;
    const truncatedResponse = !!text.trim() && !endsAtSentenceBoundary(text);
    return {
      text,
      applied: [],
      failed: [],
      aborted: false,
      rawText: true,
      truncated: false,
      calls: 1,
      ...(truncatedResponse ? { truncatedResponse: true } : {}),
    };
  }

  const first = applyRevisionPatches(chapterContent, parsed.patches);
  // Факт правок нужен монитору прогона до того, как текст уедет в книгу.
  options?.onPatches?.(parsed.patches, first.aborted);
  if (!first.aborted) {
    return {
      text: first.text,
      applied: first.applied,
      failed: [],
      aborted: false,
      rawText: false,
      truncated: parsed.truncated,
      calls: 1,
    };
  }

  const retryRaw = await call(`${userPrompt}\n\n${missingAnchorsBlock(first.failed)}`, true);
  const retryParsed = parseRevisionPatches(retryRaw);
  if (retryParsed && retryParsed.patches.length > 0) {
    const second = applyRevisionPatches(chapterContent, retryParsed.patches);
    options?.onPatches?.(retryParsed.patches, second.aborted);
    if (!second.aborted) {
      return {
        text: second.text,
        applied: second.applied,
        failed: [],
        aborted: false,
        rawText: false,
        truncated: retryParsed.truncated,
        calls: 2,
      };
    }
  }

  // Оба раза мимо: глава остаётся как была. Причины уходят автору, а не в
  // «полную регенерацию» за его спиной.
  options?.onPatches?.([], true);
  return {
    text: chapterContent,
    applied: [],
    failed: first.failed,
    aborted: true,
    rawText: false,
    truncated: parsed.truncated,
    calls: 2,
  };
}
