/**
 * Автосохранение мастера в книгу-черновик.
 *
 * Правило: значимый ввод (название, синопсис, замысел, стиль, объём) через
 * 800 мс создаёт или обновляет книгу-черновик «без шума» — текущая книга не
 * переключается, тоста нет. Пустая форма черновик не создаёт: мусор в списке
 * книг не нужен.
 *
 * Дебаунс только у набора текста. Дискретные решения — шаг мастера, состав
 * этапов, каналы и режимы — пишутся сразу: раньше они жили в окне 800 мс, и
 * перезагрузка в это окно возвращала прежний шаг и прежние этапы. Перед уходом
 * со страницы отложенный ввод досылается принудительно.
 *
 * Запись идёт только через стор (`saveWizardDraft`) — второго пути записи нет.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBookStore } from '../../../stores/useBookStore';
import { getBookById } from '../../../utils/storage';
import { flushStorage } from '../../../utils/storage/index';
import type { WizardDraft, WizardDraftFields } from '../../../types/wizardDraft';
import {
  isWizardDraftMeaningful,
  toWizardDraft,
  wizardDecisionSignature,
} from './wizardDraft';

/** Пауза после последнего нажатия, перед записью набираемого текста. */
export const WIZARD_SAVE_DEBOUNCE_MS = 800;

interface UseWizardDraftBookArgs {
  open: boolean;
  /** id книги, открытой кнопкой «Продолжить настройку». */
  resumeBookId?: string;
  /** Значимые поля мастера в форме черновика. */
  draft: WizardDraftFields;
  /** Текущий шаг мастера — он же «шаг N из 4» в карточке. */
  step: number;
}

interface WizardDraftBookState {
  /** Когда черновик записан — тихая строка в шапке мастера. */
  savedAt: number | null;
  /** Книга-черновик, которую нужно завершить вместо создания новой. */
  draftBookId: string | null;
  /** Другая незавершённая настройка в библиотеке — подсказка в шапке. */
  otherDraft: { id: string; title: string } | null;
}

/** Черновик из сохранённой книги (для восстановления полей мастера). */
export function readWizardDraftFromBook(bookId: string | undefined): WizardDraft | null {
  if (!bookId) return null;
  return getBookById(bookId)?.wizardDraft ?? null;
}

export function useWizardDraftBook({
  open,
  resumeBookId,
  draft,
  step,
}: UseWizardDraftBookArgs): WizardDraftBookState {
  // id черновика сессии живёт в сторе (`wizardDraftBookId`), поэтому
  // перемонтирование шага не создаёт вторую книгу «Без названия».
  const draftIdRef = useRef<string | null>(
    resumeBookId ?? useBookStore.getState().wizardDraftBookId
  );
  const [draftBookId, setDraftBookId] = useState<string | null>(
    resumeBookId ?? useBookStore.getState().wizardDraftBookId
  );
  const [savedAt, setSavedAt] = useState<number | null>(
    () => readWizardDraftFromBook(resumeBookId)?.savedAt ?? null
  );
  const bookList = useBookStore(state => state.bookList);

  // Открытие мастера: возврат в черновик подхватывает его запись. Без возврата
  // продолжаем черновик текущей сессии (он один), иначе каждая перемонтировка
  // шага плодила бы новую книгу. Смена книги прямо из шапки тоже ведёт сюда.
  useEffect(() => {
    if (!open) return;
    const id = resumeBookId ?? useBookStore.getState().wizardDraftBookId;
    draftIdRef.current = id;
    setDraftBookId(id);
    setSavedAt(readWizardDraftFromBook(id ?? undefined)?.savedAt ?? null);
  }, [open, resumeBookId]);

  const meaningful = isWizardDraftMeaningful(draft);

  // Дебаунс считается по содержимому, а не по ссылке на объект: мастер собирает
  // поля прямо в рендере, и ссылка меняется на каждый кадр — таймер бы не дожил
  // до срабатывания.
  const latestRef = useRef({ draft, step });
  latestRef.current = { draft, step };

  /** Единственная запись черновика: и по таймеру, и при уходе со страницы. */
  const persistDraft = useCallback(() => {
    const { draft: latest, step: latestStep } = latestRef.current;
    if (!isWizardDraftMeaningful(latest)) return;
    const id = useBookStore
      .getState()
      .saveWizardDraft(draftIdRef.current, toWizardDraft(latest, latestStep));
    // `null` — названия ещё нет, книги-черновика не существует.
    if (id && draftIdRef.current !== id) {
      draftIdRef.current = id;
      setDraftBookId(id);
    }
    if (id) setSavedAt(Date.now());
  }, []);

  const decision = wizardDecisionSignature(draft, step);
  const decisionRef = useRef(decision);
  const signature = JSON.stringify({ draft, step });

  useEffect(() => {
    if (!open || !meaningful) return;
    if (decisionRef.current !== decision) {
      // Шаг, этапы или канал — дискретное действие: пишем сразу, без окна
      // дебаунса, которое перезагрузка успевала съесть.
      decisionRef.current = decision;
      persistDraft();
      return;
    }
    const timer = window.setTimeout(persistDraft, WIZARD_SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [open, meaningful, signature, decision, persistDraft]);

  // Перезагрузка/Electron-reload убивает таймер вместе со страницей: досылаем
  // отложенный ввод в хранилище по тем же сигналам, что и редактор главы.
  useEffect(() => {
    if (!open) return;
    const flush = () => {
      persistDraft();
      void flushStorage();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open, persistDraft]);

  const other = bookList.find(meta => meta.wizardDraft && meta.id !== draftBookId);

  return {
    savedAt,
    draftBookId,
    otherDraft: other ? { id: other.id, title: other.title } : null,
  };
}
