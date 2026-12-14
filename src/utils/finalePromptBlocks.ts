/**
 * Блоки промптов финала: движение к финалу, план завершения и контекст
 * «план ↔ факт».
 *
 * Вынесены из `utils/finaleControl.ts` по шву «детерминированная логика» /
 * «текст для модели»: аудит и арифметика финала остались там, а всё, что
 * уходит в промпт, живёт здесь. Источник данных один и тот же —
 * `finaleConfig.lastPlan` (план) и Библия (факт), поэтому блоки видят и
 * Writer/Outliner (через `promptBuilders`), и финализатор с аудитором.
 */

import { Book } from '../types/book';
import type { SeriesContext } from '../types/series';
import { hasBookFinale } from '../data/workTypes';
import { PlotLine, isPlotLineClosedStatus } from '../types/entities';
import { countLabel } from './pluralize';
import { normalizeKey } from './strings';
import { CHAPTER_FORMS, assessFinaleDistance, collectBookOpenThreads, isMainLine } from './finaleControl';
import {
  FINALE_SUMMARY_CAP,
  FINALE_SYNOPSIS_CAP,
  buildChapterDigestBlock,
  buildLastChapterTail,
} from './finaleDigest';

/** Сколько символов «как закрыта» попадает в контекст агентов. */
const SUMMARY_IN_CONTEXT_LIMIT = 200;
/** Длина выдержки из плана главы в промпте. */
const PLAN_EXCERPT_LIMIT = 600;

/** Ужимает длинный текст до одной строки заданной длины. */
function shorten(text: string | undefined, limit: number): string {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= limit) return normalized;
  return `${normalized.slice(0, limit - 1).trimEnd()}…`;
}

/**
 * Глава, в которой **план** завершения назначает закрытие линии.
 *
 * Это план, а не факт: закрытие состоялось, только когда Хранитель мира записал
 * `resolutionChapter` по тексту главы.
 */
export function plannedClosureChapter(book: Book, lineName: string): number | undefined {
  const chapters = book.finaleConfig?.lastPlan?.chapters || [];
  const key = normalizeKey(lineName);
  if (!key) return undefined;
  const match = chapters.find(chapter =>
    (chapter.closes || []).some(name => normalizeKey(name) === key)
  );
  const number = match?.number;
  return typeof number === 'number' && number > 0 ? number : undefined;
}

/**
 * Линии, закрытие которых назначено на конкретную главу планом завершения.
 *
 * Экспортируется, потому что это тот же факт, что проверяет контроль дрейфа
 * «план ↔ факт» (`utils/finaleProgress.ts`): второй расчёт того же назначения
 * разъехался бы с промптом на первой же правке плана завершения.
 */
export function plannedClosuresForChapter(book: Book, chapterNumber: number): string[] {
  const plan = book.finaleConfig?.lastPlan;
  if (!plan) return [];
  const proposal = plan.chapters.find(chapter => chapter.number === chapterNumber);
  return (proposal?.closes || []).map(name => name.trim()).filter(Boolean);
}

/** Короткая сводка линии для контекста агента: статус, план, «как закрыта». */
function threadLine(book: Book, line: PlotLine): string {
  const importance = isMainLine(line) ? 'основная' : 'второстепенная';
  const closed = isPlotLineClosedStatus(line.status);
  const resolution =
    typeof line.resolutionChapter === 'number' ? `, глава закрытия: ${line.resolutionChapter}` : '';
  const summary = closed ? shorten(line.resolutionSummary, SUMMARY_IN_CONTEXT_LIMIT) : '';
  const closedNote = summary ? `; как закрыта: ${summary}` : closed ? '; как закрыта: неизвестно' : '';
  const planned = closed ? undefined : plannedClosureChapter(book, line.name);
  const planNote = planned ? `; закрытие запланировано в главе ${planned}` : '';
  const description = (line.description || '').trim();
  return `- «${line.name}» — статус: ${line.status}, важность: ${importance}${resolution}${closedNote}${planNote}${
    description ? `; ${description}` : ''
  }`;
}

/**
 * Блок «ДВИЖЕНИЕ К ФИНАЛУ» для user-промптов Writer/Outliner (и автоматически
 * для внешнего контура через `buildExternalStagePrompt`). Все числа — из книги:
 * цель, написанные главы, остаток, открытые основные линии. Расписание закрытий
 * и запрет переигрывать развязку сюда НЕ входят: их несут `[ПЛАН ЗАВЕРШЕНИЯ]`
 * и секция `[ЗАКРЫТЫЕ СЮЖЕТНЫЕ ЛИНИИ]` контекста — один факт, одно место.
 */
export function buildFinaleRoadBlock(book: Book, chapterNumber: number): string {
  // У сборника движка финала нет: закрытый финал рассказа обеспечивают промпты
  // набора сборника, а блоки книги не должны вмешиваться в рассказ.
  if (!hasBookFinale(book)) return '';
  const distance = assessFinaleDistance(book);
  const { main } = collectBookOpenThreads(book);

  const parts: string[] = ['[ДВИЖЕНИЕ К ФИНАЛУ]'];
  parts.push(
    `Глава ${chapterNumber} из ${distance.target}; написано глав с текстом: ${distance.written}; до финала осталось ${countLabel(
      distance.remaining,
      CHAPTER_FORMS
    )}.`
  );

  if (distance.reached) {
    parts.push(
      'Финал уже написан: не начинай новых арок, только завершай начатое и удерживай уже достигнутую развязку.'
    );
  } else if (chapterNumber >= distance.target) {
    parts.push(
      `Это финальная глава книги (глава ${distance.target}): разреши главный конфликт и закрой основные линии — читатель должен увидеть развязку, а не новый крючок.`
    );
  } else if (chapterNumber === distance.target - 1) {
    parts.push(
      `Это пред-финальная глава: подведи конфликт к точке, из которой глава ${distance.target} закроет линии. Не открывай новых основных арок.`
    );
  } else {
    parts.push(
      `До финала ещё ${countLabel(
        Math.max(0, distance.target - chapterNumber),
        CHAPTER_FORMS
      )}: развивай конфликт и наращивай напряжение, но не разрешай главную линию окончательно — развязка в главе ${distance.target}.`
    );
  }

  if (main.length > 0) {
    // Только имена линий: расписание закрытий даёт `[ПЛАН ЗАВЕРШЕНИЯ]`, а запрет
    // переигрывать развязку — секция закрытых линий в контексте книги.
    const names = main.map(line => `«${line.name}»`);
    parts.push(
      `Открытые основные линии (${main.length}): ${names.join(
        ', '
      )} — их нужно закрыть до финала или в нём.`
    );
  } else {
    parts.push('Открытых основных линий нет — финальные главы закрепляют уже достигнутый результат.');
  }

  return parts.join('\n');
}

/**
 * Блок «ПЛАН ЗАВЕРШЕНИЯ»: обязательство текущей главы из `finaleConfig.lastPlan`
 * и общее расписание закрытий. Пустая строка, если плана нет — промпт не должен
 * обрастать пустыми заголовками.
 */
export function buildFinalePlanBlock(book: Book, chapterNumber: number): string {
  if (!hasBookFinale(book)) return '';
  const plan = book.finaleConfig?.lastPlan;
  if (!plan || plan.chapters.length === 0) return '';

  const proposal = plan.chapters.find(chapter => chapter.number === chapterNumber);
  const parts: string[] = ['[ПЛАН ЗАВЕРШЕНИЯ]'];
  const closes = plannedClosuresForChapter(book, chapterNumber);

  if (proposal) {
    parts.push(
      closes.length > 0
        ? `Эта глава должна закрыть линии: ${closes.map(name => `«${name}»`).join(', ')}.`
        : 'Эта глава не назначена для закрытия арок — веди их к развязке, но не закрывай раньше назначенной главы.'
    );
    const excerpt = shorten(proposal.plan, PLAN_EXCERPT_LIMIT);
    if (excerpt) parts.push(`Что именно должно произойти: ${excerpt}`);
  } else {
    parts.push(
      `Для главы ${chapterNumber} план завершения не назначал закрытий: не закрывай арки раньше назначенной главы и не открывай новых основных линий.`
    );
  }

  const schedule = plan.chapters
    .filter(chapter => (chapter.closes || []).length > 0)
    .map(chapter => `глава ${chapter.number} — ${chapter.closes.join(', ')}`);
  if (schedule.length > 0) parts.push(`Расписание закрытий: ${schedule.join('; ')}.`);

  parts.push('Этот план обязателен: не переноси закрытие на другие главы и не отменяй его.');
  return parts.join('\n');
}

/**
 * Компактный контекст факта книги для финализатора и аудитора: линии (с планом и
 * «как закрыты»), саммари/планы последних глав, план оставшихся глав и финал из
 * замысла. Без этого агенты не могут судить «план ↔ факт».
 */
export function buildFinaleContext(book: Book, series?: SeriesContext | null): string {
  const lines = book.entities?.plotLines || [];
  const target = book.generationConfig?.targetChapterCount;
  const written = assessFinaleDistance(book).written;
  const closesSeries = series?.isFinalVolume === true;

  const parts: string[] = [];
  parts.push('[ФАКТ КНИГИ]');
  parts.push(`Название: «${book.title}»`);
  parts.push(`Жанр: ${book.genre}`);
  if (series) {
    const next = series.nextTitle ? `; следующий том — «${series.nextTitle}»` : '';
    parts.push(
      closesSeries
        ? `Серия: том ${series.position} из ${series.total} — последний том серии, финальный том цикла${next}.`
        : `Серия: том ${series.position} из ${series.total}${next}.`
    );
  }
  parts.push(`Глав всего: ${book.chapters.length}; написано: ${written}`);
  if (target) parts.push(`Целевое число глав: ${target}`);
  // Расстояние до финала считается здесь, а не моделью: system-промпт финализатора
  // статичен (без `{{chaptersToFinale}}`), и арифметику ему даёт факт книги.
  const distance = assessFinaleDistance(book);
  parts.push(
    `До финала осталось ${countLabel(distance.remaining, CHAPTER_FORMS)}; финальная глава книги — ${distance.target}.`
  );
  if (book.synopsis?.trim()) parts.push(`Синопсис: ${shorten(book.synopsis, FINALE_SYNOPSIS_CAP)}`);

  parts.push('');
  parts.push('[СЮЖЕТНЫЕ ЛИНИИ]');
  if (lines.length === 0) {
    parts.push('Сюжетные линии не заведены — оцени финал по главам и замыслу.');
  } else {
    const bookLines = lines.filter(line => line.scope !== 'series');
    const seriesLines = lines.filter(line => line.scope === 'series');
    if (bookLines.length > 0) {
      parts.push('Локальные линии (закрыть в этой книге):');
      parts.push(...bookLines.map(line => threadLine(book, line)));
    }
    if (seriesLines.length > 0) {
      parts.push(
        closesSeries
          ? 'Сквозные линии серии (закрыть в этом последнем томе вместе с локальными):'
          : 'Сквозные линии серии (оставить открытыми до финала серии):'
      );
      parts.push(...seriesLines.map(line => threadLine(book, line)));
    }
  }

  // Ход глав — вся книга, а не «пять последних»: линия, открытая в начале и не
  // тронутая в середине, видна только в полном ходе. Бюджет — в `finaleDigest`.
  const digest = buildChapterDigestBlock(book);
  if (digest) {
    parts.push('');
    parts.push(digest);
  }

  // Конец последней главы — факт чтения: финализатор видит, как финал звучит,
  // а не только что в нём запланировано.
  const tail = buildLastChapterTail(book);
  if (tail) {
    parts.push('');
    parts.push(tail);
  }

  // План оставшихся глав: финализатор вписывает закрытия в уже намеченный
  // сценарий, а не изобретает его заново.
  const remaining = (book.finaleConfig?.lastPlan?.chapters || [])
    .filter(chapter => chapter.number > written)
    .sort((a, b) => a.number - b.number);
  if (remaining.length > 0) {
    parts.push('');
    parts.push('[ПЛАН ОСТАВШИХСЯ ГЛАВ]');
    for (const chapter of remaining) {
      const excerpt = shorten(chapter.plan, FINALE_SUMMARY_CAP) || 'план не задан';
      const closes = (chapter.closes || []).length > 0 ? ` | закрывает: ${chapter.closes.join(', ')}` : '';
      parts.push(`Глава ${chapter.number} «${chapter.title || 'без названия'}»: ${excerpt}${closes}`);
    }
  }

  const finaleFromBrief = book.creativeBrief?.finale?.trim();
  if (finaleFromBrief) {
    parts.push('');
    parts.push('[ФИНАЛ ИЗ ЗАМЫСЛА]');
    parts.push(shorten(finaleFromBrief, 600));
  }

  return parts.join('\n');
}
