/**
 * Решение «писать ли ответ ревизии в главу».
 *
 * Зачем отдельный модуль. Ревизия раньше всегда что-то записывала: при промахе
 * якорей глава молча переписывалась целиком вторым вызовом, а сырой ответ модели
 * (преамбула, обрыв, не-JSON) становился текстом главы. Автор видел «ревизия
 * прошла» и худший текст.
 *
 * Теперь правило одно и живёт здесь, а вызывающие только спрашивают его:
 *  - `apply` — правки применились и текст в разумных пределах: пишем;
 *  - `propose` — ответ похож на полный текст или правка ужала главу: показываем
 *    предложение, автор решает;
 *  - `reject` — якоря не сошлись или ответ пуст: не пишем ничего и объясняем.
 *
 * Инвариант «ничего не применяем частично» сохраняется: `reject` — это не
 * «применили половину», а «не тронули ни строки».
 */
import type { FailedPatch } from './patchApplier';
import type { RevisionIntegrityReport } from './revisionIntegrity';
import type { RevisionBudgetReport } from './revisionBudget';
import { endsAtSentenceBoundary } from '../agents/runner/proseBoundary';

/** Ниже этой доли исходного объёма правка считается «ужатием», а не правкой. */
export const REVISION_SHRINK_LIMIT = 0.6;

type RevisionDecision = 'apply' | 'propose' | 'reject';

interface RevisionAcceptInput {
  original: string;
  revised: string;
  /** Якоря не сошлись, и ретрай по ненайденным тоже не помог. */
  aborted: boolean;
  /** Модель ответила по контракту патчей (а не «вот полный текст»). */
  parsedAsPatches: boolean;
  /** Патчи, чей якорь не найден: причина отказа должна быть видна автору. */
  failed?: FailedPatch[];
  /** Ответ похож на JSON-контракт патчей, но не разобран (обрыв/битый JSON). */
  malformed?: boolean;
  /** Модель/транспорт сообщили, что ответ оборван. */
  truncatedResponse?: boolean;
  /**
   * Проверка целостности: патч, меняющий факт без зависимых упоминаний, не
   * должен попадать в главу. Решение «писать ли» остаётся здесь, а проверка —
   * в `utils/revisionIntegrity.ts`.
   */
  integrity?: RevisionIntegrityReport;
  /**
   * Бюджет ревизии: превышение не блокирует ответ, а переводит его в
   * предложение. Автор видит объём и решает, принять ли переписывание.
   */
  budget?: RevisionBudgetReport;
}

export interface RevisionVerdict {
  decision: RevisionDecision;
  /** Одна строка для тоста или журнала прогона. */
  message: string;
  /** Причины по пунктам — для журнала и диалога. */
  reasons: string[];
  /**
   * Отказ вызван целостностью, а не промахом якорей: ручной диалог может
   * показать текст и попросить подтверждение («применить всё равно»), а
   * автоматический прогон по-прежнему просто отклоняет ответ.
   */
  integrityBlocked?: boolean;
}

/** Длина «по буквам»: правка пробелов и переносов не считается ужатием. */
function letterCount(text: string): number {
  return text.replace(/\s+/g, '').length;
}

export function acceptRevision(input: RevisionAcceptInput): RevisionVerdict {
  const {
    original,
    revised,
    aborted,
    parsedAsPatches,
    failed = [],
    malformed = false,
    truncatedResponse = false,
    integrity,
    budget,
  } = input;

  if (!revised.trim()) {
    return {
      decision: 'reject',
      message: 'Ревизия вернула пустой ответ — текст главы не изменён',
      reasons: ['пустой ответ модели'],
    };
  }

  if (malformed) {
    return {
      decision: 'reject',
      message: 'Ответ ревизии повреждён или оборван (не разобран JSON) — текст главы не изменён',
      reasons: ['повреждённый или оборванный ответ модели'],
    };
  }

  if (truncatedResponse) {
    return {
      decision: 'reject',
      message: 'Ответ ревизии оборван — текст главы не изменён',
      reasons: ['признак обрыва ответа'],
    };
  }

  if (aborted) {
    const reasons = failed.map(item => `${item.reason}: «${trimAnchor(item.find)}»`);
    const first = reasons[0] ?? 'цитаты не найдены в тексте';
    return {
      decision: 'reject',
      message:
        reasons.length > 1
          ? `Правки не применились: ${first} и ещё ${reasons.length - 1} — текст главы не изменён`
          : `Правки не применились: ${first} — текст главы не изменён`,
      reasons,
    };
  }

  if (integrity?.requiresWholePass) {
    const first = integrity.issues.find(item => item.severity === 'P0') ?? integrity.issues[0];
    return {
      decision: 'reject',
      message: `Ревизия нарушила целостность: ${first?.message ?? 'факт изменён без зависимых упоминаний'} — текст главы не изменён`,
      reasons: integrity.issues.map(item => item.message),
      integrityBlocked: true,
    };
  }

  if (budget?.overBudget) {
    return {
      decision: 'propose',
      message: `Ревизия вышла за бюджет: ${budget.reasons.join('; ')} — проверьте перед применением`,
      reasons: budget.reasons,
    };
  }

  if (!parsedAsPatches) {
    return {
      decision: 'propose',
      message: 'Ответ ревизии — не патчи, а полный текст: проверьте его перед заменой главы',
      reasons: ['ответ не по контракту патчей'],
    };
  }

  const before = letterCount(original);
  const after = letterCount(revised);
  if (before > 0 && after < before * REVISION_SHRINK_LIMIT) {
    const percent = Math.round((after / before) * 100);
    return {
      decision: 'propose',
      message: `Правка ужала главу до ${percent}% объёма — предложено как текст, глава не изменена`,
      reasons: [`объём ${percent}% (порог ${Math.round(REVISION_SHRINK_LIMIT * 100)}%)`],
    };
  }

  // Готовый текст заканчивался фразой, а правка обрывает её на середине —
  // такой ответ не применяем молча даже при достаточном объёме.
  if (endsAtSentenceBoundary(original) && !endsAtSentenceBoundary(revised)) {
    return {
      decision: 'reject',
      message: 'Ревизия оборвала текст главы на середине фразы — текст главы не изменён',
      reasons: ['признак обрыва: нет конца предложения'],
    };
  }

  return { decision: 'apply', message: '', reasons: [] };
}

/** Якорь в сообщении: длинную цитату в тост не влезает, смысл держит начало. */
function trimAnchor(anchor: string): string {
  const flat = anchor.replace(/\s+/g, ' ').trim();
  return flat.length > 60 ? `${flat.slice(0, 60)}…` : flat;
}
