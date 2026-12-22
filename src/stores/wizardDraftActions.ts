/**
 * Слой книги-черновика мастера: автосохранение настройки и её завершение.
 *
 * Мастер пишет только через стор книги — второго пути записи нет. Фабрика
 * получает `set`/`get` того же стора (как слои `bookStageMarks` и
 * `bookEntityActions`), поэтому `useBookStore.ts` не растёт, а правило «книга
 * пишется одним `saveBookToStorage`» остаётся в силе.
 *
 * Четыре решения, без которых фича ломает привычный ход работы:
 *  - **черновик не крадёт фокус**: `saveWizardDraft` не меняет `currentBook`,
 *    иначе набор названия переключал бы открытую книгу;
 *  - **без названия книги нет**: значимый, но безымянный ввод (жанр, авторы,
 *    объём) остаётся в форме мастера — «Без названия» в списке книг не нужен;
 *  - **один черновик на сессию**: id созданной книги живёт в сторе
 *    (`wizardDraftBookId`), поэтому повторный запуск автосохранения — в том
 *    числе после перемонтирования шага — обновляет ту же книгу, а не плодит новую;
 *  - **завершение поверх черновика**: `completeWizardDraft` применяет финальные
 *    настройки к той же книге и снимает метку, а не создаёт вторую.
 */
import type { StoreApi } from 'zustand';
import type { Book } from '../types/book';
import type { WizardDraft, WizardDraftSetup } from '../types/wizardDraft';
import type { BookState } from './useBookStore';
import {
  deleteBookFromStorage,
  getBookById,
  getBookList,
} from '../utils/storage';
import { commitBook } from './commitBook';
import { generateId } from '../utils/ids';
import { formFromBookKind, normalizeBookForm, normalizeBookKind } from '../data/workTypes';
import { stampBookSchema } from '../data/bookSchema';
import {
  UNTITLED_DRAFT_TITLE as UNTITLED,
  hasWizardTitle,
  isEmptyWizardDraftMeta,
} from '../components/projects/wizard/wizardDraft';

export interface WizardDraftActions {
  /**
   * Записать черновик мастера: создаёт книгу-черновик на первом значимом вводе
   * **с названием** и обновляет её дальше. Возвращает id книги-черновика или
   * `null`, если книги ещё нет (названия не было). `draftBookId === null` —
   * берём черновик текущей сессии из стора.
   */
  saveWizardDraft: (draftBookId: string | null, draft: WizardDraft) => string | null;
  /**
   * Завершить настройку поверх черновика: применяет финальные значения, снимает
   * метку «Мастер не завершён» и делает книгу текущей. `null` — черновика уже
   * нет (удалён), вызывающий создаёт книгу обычным путём.
   */
  completeWizardDraft: (draftBookId: string, setup: WizardDraftSetup) => Book | null;
  /**
   * Отвязать сессию мастера от черновика: сам черновик остаётся в библиотеке
   * (его можно продолжить с карточки), но новое открытие начинает с чистых
   * полей и не перезаписывает старую настройку.
   */
  detachWizardDraft: () => void;
  /**
   * Разовая уборка мусора прежних сборок: книги без названия, без текста и без
   * жанра, созданные мастером. Возвращает, сколько удалено.
   */
  deleteEmptyWizardDrafts: () => number;
}

/** Жанр черновика — из выбранных жанров: карточка книги показывает его сразу. */
function draftGenre(draft: WizardDraft): string {
  return draft.fields.style.selectedGenres.join(', ');
}

/** Книга-черновик: та же заготовка главы, что у новой книги. */
function createDraftBook(draft: WizardDraft, now: number): Book {
  return stampBookSchema({
    id: generateId(),
    title: draft.fields.title.trim() || UNTITLED,
    genre: draftGenre(draft),
    synopsis: draft.fields.synopsis,
    kind: normalizeBookKind(draft.fields.kind),
    form: draft.fields.form ? normalizeBookForm(draft.fields.form) : formFromBookKind(draft.fields.kind),
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: generateId(),
        number: 1,
        title: 'Глава 1: Пролог',
        plan: 'Вводная сцена: знакомство с героем и исходной ситуацией.',
        content: '',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 0,
      },
    ],
    createdAt: now,
    updatedAt: now,
    wizardDraft: draft,
  });
}


export function createWizardDraftActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): WizardDraftActions {
  return {
    saveWizardDraft: (draftBookId, draft) => {
      const now = Date.now();
      const saved: WizardDraft = { ...draft, savedAt: now };
      const state = get();
      // Один черновик на сессию: id из стора важнее «пустого» аргумента — так
      // повторное автосохранение после перемонтирования шага не плодит книги.
      const knownId = draftBookId ?? state.wizardDraftBookId;
      const base = knownId
        ? state.currentBook?.id === knownId
          ? state.currentBook
          : getBookById(knownId)
        : null;

      if (base) {
        const updated: Book = {
          ...base,
          title: saved.fields.title.trim() || base.title,
          genre: draftGenre(saved) || base.genre,
          synopsis: saved.fields.synopsis,
          kind: normalizeBookKind(saved.fields.kind),
          form: saved.fields.form
            ? normalizeBookForm(saved.fields.form)
            : formFromBookKind(saved.fields.kind),
          updatedAt: now,
          wizardDraft: saved,
        };
        commitBook(set, get, updated, { extra: { wizardDraftBookId: updated.id } });
        return updated.id;
      }

      // Названия ещё нет — книга не создаётся. Черновик формы живёт в мастере.
      if (!hasWizardTitle(saved.fields)) return null;

      const created = createDraftBook(saved, now);
      commitBook(set, get, created, {
        keepCurrent: true,
        extra: { wizardDraftBookId: created.id },
      });
      return created.id;
    },

    completeWizardDraft: (draftBookId, setup) => {
      const state = get();
      const base =
        state.currentBook?.id === draftBookId ? state.currentBook : getBookById(draftBookId);
      if (!base) return null;

      const updated: Book = {
        ...base,
        title: setup.title.trim() || base.title,
        genre: setup.genre.trim() || base.genre,
        synopsis: setup.synopsis.trim(),
        kind: normalizeBookKind(setup.kind),
        form: setup.form
          ? normalizeBookForm(setup.form)
          : base.form ?? formFromBookKind(setup.kind),
        updatedAt: Date.now(),
        ...(setup.styleConfig ? { styleConfig: setup.styleConfig } : {}),
        ...(setup.generationConfig ? { generationConfig: setup.generationConfig } : {}),
        ...(setup.creativeBrief ? { creativeBrief: setup.creativeBrief } : {}),
        ...(setup.targetAudience ? { targetAudience: setup.targetAudience } : {}),
        // Метка снимается здесь и только здесь: мастер завершён.
        wizardDraft: undefined,
      };
      commitBook(set, get, updated, {
        forceCurrent: true,
        extra: {
          activeChapterId: updated.chapters[0]?.id ?? null,
          // Снимок отмены принадлежит прежней книге — отменять его в новой нельзя.
          lastEntityApply: null,
          wizardDraftBookId: null,
        },
      });
      return updated;
    },

    detachWizardDraft: () => set({ wizardDraftBookId: null }),

    deleteEmptyWizardDrafts: () => {
      const state = get();
      const empty = state.bookList.filter(
        meta =>
          !!meta.wizardDraft &&
          meta.id !== state.currentBook?.id &&
          isEmptyWizardDraftMeta(meta)
      );
      for (const meta of empty) deleteBookFromStorage(meta.id);
      if (empty.length > 0) set({ bookList: getBookList() });
      return empty.length;
    },
  };
}
