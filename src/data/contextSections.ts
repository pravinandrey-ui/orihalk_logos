import type { Book, Chapter } from '../types/book';
import type { PlotLine } from '../types/entities';
import {
  BRIEF_COMPONENT_LABELS,
  countRecognizedComponents,
  isBriefComplete,
} from '../types/creativeBrief';
import { normalizeFeedback } from '../utils/styleFeedback';
import { ideaKey, ideaSourcesOf, normalizeIdeas } from '../utils/chapterIdeas';
import { countPlanItems, parseChapterPlan } from '../utils/chapterPlan';
import { ideasLabel } from '../utils/pluralize';
import { isClosedLine } from '../utils/finaleControl';
import { isBriefStructureCreated } from '../utils/briefSeedStatus';
import { hasBookFinale } from './workTypes';
import { collectionProgress, resolveStories } from '../utils/storyStructure';
import { sceneCount } from '../utils/chapterScenes';
import { openReviewComments } from '../utils/reviewComments';

/**
 * Разделы правой области рабочей зоны — **реестр**, а не разметка.
 *
 * Справа больше нет «слайд-бара» с вкладками: там узкая полоса значков, а по
 * клику открывается содержимое **одного** раздела. Порядок значков задан здесь и
 * совпадает с порядком работы над главой: сначала то, что главу задаёт (замысел),
 * затем правки по факту текста (замечания), затем план с точкой зрения, идеи на
 * продолжение и книжный уровень (арки и финал).
 *
 * Полоса из пяти значков (по числу разделов реестра), а не из семи: POV —
 * ограничение того же текста, что и план, поэтому он строкой живёт внутри
 * «Плана»; иллюстрации — редкое книжное действие, и их вход в меню «…» строки
 * рабочей зоны. Реестр остаётся единственным местом перечня: полоса значков,
 * заголовок открытого раздела, счётчики изменений и стражи тестов читают один
 * список.
 * Новый раздел = строка здесь + ветка отрисовки в `ContextPanel`.
 */
export type ContextSectionId = 'brief' | 'scenes' | 'style' | 'plan' | 'notes' | 'ideas' | 'finale';

/** Порядок значков — порядок работы над главой. */
export const CONTEXT_SECTION_IDS: ContextSectionId[] = [
  'brief',
  'scenes',
  'style',
  'plan',
  'notes',
  'ideas',
  'finale',
];

export interface ContextSectionMeta {
  id: ContextSectionId;
  /** Подпись раздела: заголовок открытой панели и `aria-label` значка. */
  label: string;
  /** Замысел — свойство книги, а не главы: значок живёт только у главы 1. */
  firstChapterOnly?: boolean;
}

const CONTEXT_SECTIONS: ContextSectionMeta[] = [
  { id: 'brief', label: 'Замысел', firstChapterOnly: true },
  { id: 'scenes', label: 'Сцены' },
  { id: 'style', label: 'Заметки для ИИ' },
  { id: 'plan', label: 'План и ориентиры' },
  { id: 'notes', label: 'Комментарии' },
  { id: 'ideas', label: 'Идеи для продолжения' },
  { id: 'finale', label: 'Арки и финал' },
];

/** Сколько компонентов замысла должно быть распознано, чтобы раздел ушёл. */
const BRIEF_COMPONENTS_TOTAL = BRIEF_COMPONENT_LABELS.length;

/**
 * Изменения в разделе: сколько в нём единиц и «отпечаток» содержимого.
 *
 * `count` — то, что автор считает единицами (идеи, замечания, ориентиры):
 * счётчик значка показывает **прирост** этого числа с прошлого просмотра.
 * `fingerprint` ловит правку без прироста (переписали план) — по нему значок
 * получает «1 изменение». `note` — короткая сводка для подсказки значка и
 * заголовка раздела.
 */
export interface ContextSectionSnapshot {
  count: number;
  note?: string;
  fingerprint: string;
}

/**
 * Подпись сюжетной линии для отпечатка «Арк и финала».
 *
 * Почему строкой, а не `JSON.stringify(line)`: отпечаток только сравнивается на
 * равенство, а в отладке видно, **что** изменилось. В подпись входят ровно те
 * поля, которые раздел показывает или правит; `description` намеренно нет — это
 * содержимое Библии, и значок «Арк» не должен мигать от правки описания.
 */
function plotLineSignature(line: PlotLine): string {
  return [
    line.id,
    line.name,
    line.status,
    line.resolutionChapter ?? '',
    line.resolutionSummary ?? '',
    line.lastUpdatedByChapter ?? '',
    line.storyId ?? '',
  ].join('~');
}

/**
 * Подпись раздела с поправкой на тип произведения: у сборника нет финала книги,
 * поэтому книжный раздел называется «Рамка сборника» — тот же значок, другое имя.
 */
function resolveSectionLabel(book: Book, id: ContextSectionId): string {
  if (id === 'finale' && !hasBookFinale(book)) return 'Рамка сборника';
  return CONTEXT_SECTIONS.find(section => section.id === id)?.label ?? id;
}

/** Снимок всех разделов книги под выбранную главу. */
export function buildSectionSnapshots(
  book: Book,
  chapter: Chapter
): Record<ContextSectionId, ContextSectionSnapshot> {
  const feedback = normalizeFeedback(chapter.styleFeedback);
  const marksAndNotes = feedback.marks.length + feedback.notes.length;
  const rewritable =
    feedback.marks.filter(mark => mark.verdict === 'bad').length + feedback.notes.length;

  const plan = chapter.plan ?? '';
  const planItems = countPlanItems(parseChapterPlan(plan));

  // Оба источника идей: подсказки модели и свои идеи автора.
  const ideas = ideaSourcesOf(chapter).map(idea => idea.text);
  // Идеи, взятые в работу, считаются по факту главы-источника: это единственное
  // место, где сказано, что уже пошло в план следующей главы. Сравнение — по
  // ключу без учёта регистра (`ideaKey`): регистр не должен делить одну идею на
  // «в работе» и «не в работе».
  const inWork = new Set(normalizeIdeas(chapter.ideasInWork).map(ideaKey));
  const inWorkCount = ideas.filter(idea => inWork.has(ideaKey(idea))).length;

  const lines = book.entities?.plotLines ?? [];
  const closed = lines.filter(isClosedLine).length;
  const stories = hasBookFinale(book) ? null : resolveStories(book);
  const collection = stories ? collectionProgress(book) : null;

  return {
    brief: {
      count: countRecognizedComponents(book.creativeBrief),
      note: book.creativeBrief
        ? `распознано ${countRecognizedComponents(book.creativeBrief)} из ${BRIEF_COMPONENTS_TOTAL}`
        : undefined,
      fingerprint: book.creativeBrief?.raw ?? '',
    },
    scenes: {
      count: sceneCount(chapter.content || ''),
      note: `${sceneCount(chapter.content || '')} сцен`,
      fingerprint: [
        sceneCount(chapter.content || ''),
        ...(chapter.scenePovs ?? []),
      ].join('|'),
    },
    style: {
      count: marksAndNotes,
      note: rewritable > 0 ? `${rewritable} к ревизии` : undefined,
      fingerprint: [
        ...feedback.marks.map(mark => `${mark.id}:${mark.verdict}:${mark.note}`),
        ...feedback.notes.map(note => `${note.id}:${note.text}`),
      ].join('|'),
    },
    plan: {
      count: planItems,
      note: planItems > 0 ? `${planItems} в плане` : undefined,
      fingerprint: plan,
    },
    notes: {
      count: openReviewComments(chapter.reviewComments).length,
      note:
        openReviewComments(chapter.reviewComments).length > 0
          ? `${openReviewComments(chapter.reviewComments).length} открытых`
          : undefined,
      fingerprint: (chapter.reviewComments ?? [])
        .map(comment => `${comment.id}:${comment.status}:${comment.text}`)
        .join('|'),
    },
    ideas: {
      count: ideas.length,
      note:
        ideas.length > 0
          ? `${ideasLabel(ideas.length)}${inWorkCount > 0 ? ` · ${inWorkCount} в работе` : ''}`
          : undefined,
      fingerprint: ideas.join('|'),
    },
    finale: {
      count: collection ? collection.storyCount : lines.length,
      note: collection
        ? `${collection.writtenStories}/${collection.storyCount} рассказов написано`
        : lines.length > 0
          ? `закрыто ${closed} из ${lines.length}`
          : undefined,
      fingerprint: [
        book.finaleConfig?.mode ?? '',
        ...lines.map(plotLineSignature),
        book.collectionConfig?.canon ?? '',
      ].join('|'),
    },
  };
}

/**
 * Значки, которые автор видит **сейчас**: замысел — только у первой главы и
 * только пока он нужен (структура из брифа не создана или распознано меньше
 * базовых компонентов), остальные — всегда.
 *
 * Правило «Замысла» живёт здесь, а не в разметке: после применения структуры
 * раздел уходит из полосы, а вход к нему остаётся в меню книги.
 */
export interface VisibleContextOptions {
  /** Показывать ИИ-разделы (замысел, правки, идеи, арки). */
  showAi?: boolean;
  /** Показывать раздел «Комментарии» (он переехал в панель «Заметки»). */
  includeNotes?: boolean;
}

const AI_CONTEXT_SECTIONS = new Set<ContextSectionId>(['brief', 'style', 'ideas', 'finale']);

export function visibleContextSections(
  book: Book,
  chapter: Chapter,
  options: VisibleContextOptions = {}
): ContextSectionMeta[] {
  const { showAi = true, includeNotes = true } = options;
  return CONTEXT_SECTIONS.filter(section => {
    if (!showAi && AI_CONTEXT_SECTIONS.has(section.id)) return false;
    if (!includeNotes && section.id === 'notes') return false;
    if (section.firstChapterOnly && chapter.number !== 1) return false;
    if (section.id === 'brief') {
      const needed = !isBriefStructureCreated(book) || !isBriefComplete(book.creativeBrief);
      // «Скрыть» — решение автора, а не условие на содержимое: разобранный бриф
      // остаётся в книге, но значок после «Скрыть» не возвращается. Вход к
      // замыслу живёт в меню книги и в кнопке «Вернуть замысел».
      return needed && book.creativeBriefDismissed !== true;
    }
    return true;
  }).map(section => ({ ...section, label: resolveSectionLabel(book, section.id) }));
}
