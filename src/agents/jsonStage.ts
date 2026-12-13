/**
 * Чистый конвейер разбора JSON-ответа модели:
 * `cleanJsonString → JSON.parse → schema.parse`.
 *
 * Один и тот же код исполняется в воркере (API-путь), синхронно во внешнем чате
 * и в юнит-тестах — «два конвейера» разъехались бы в ремонте обрезанного JSON.
 */
import { cleanGeneratedProse } from '../utils/proseCleaner';
import { extractJsonObject, repairJsonObject } from '../utils/jsonExtract';
import { getAgentSchema, type SchemaId, type SchemaValue } from './schemaRegistry';

/**
 * Приводит ответ модели к строке JSON: снимает `<think>` и markdown-обёртки,
 * извлекает первый объект/массив и «чинит» обрывы (незакрытые строки/скобки,
 * висячие запятые) на лимите токенов.
 */
export function cleanJsonString(raw: string): string {
  const cleaned = cleanGeneratedProse(raw);
  return repairJsonObject(extractJsonObject(cleaned));
}

/** Разбор без валидации: ответ внешнего чата, где схема применяется отдельно. */
export function parseJsonAnswer(raw: string): unknown {
  return JSON.parse(cleanJsonString(raw));
}

/**
 * Был ли JSON «починен»: исходный фрагмент не парсился, а `repairJsonObject`
 * закрыл строку/скобки или убрал хвост. Нужен канону: оборванный ответ не
 * должен выглядеть полным без предупреждения.
 */
export function isJsonRepaired(raw: string): boolean {
  const cleaned = cleanGeneratedProse(raw);
  const extracted = extractJsonObject(cleaned);
  if (!extracted.trim()) return false;
  try {
    JSON.parse(extracted);
    return false;
  } catch {
    return true;
  }
}

/** Разбор и валидация ответа по `schemaId`. Бросает при битом/невалидном JSON. */
export function runJsonStage<K extends SchemaId>(opts: {
  raw: string;
  schemaId: K;
}): SchemaValue<K> {
  const schema = getAgentSchema(opts.schemaId);
  const parsed = JSON.parse(cleanJsonString(opts.raw));
  return schema.parse(parsed) as SchemaValue<K>;
}

/** Форма результата для воркера: значение всегда под полем `value`. */
export interface JsonStageResult {
  value: unknown;
}

/**
 * Разбор в форме ответа воркера (`{ value }`). Одна функция на обе стороны
 * (`workers/jsonStage.worker.ts` и фолбэк `jsonStageWorker.ts`): иначе воркер
 * ответит «значением», клиент прочитает `undefined` и промолчит.
 */
export function runJsonStageResult(opts: { raw: string; schemaId: SchemaId }): JsonStageResult {
  return { value: runJsonStage(opts) };
}
