/**
 * Действия карточки проекта: подтверждение удаления, копия и быстрый экспорт.
 *
 * Вынесены из `ProjectManager` по шву «карточка → действие»: разметка списка не
 * должна знать ни формулировок удаления, ни того, как читается закрытая книга.
 * Здесь же живёт единственное отличие черновика мастера от рукописи — его
 * удаление не про резервную копию: настройку просто проходят заново.
 */
import type { BookMetadata } from '../../types/book';
import { askConfirm } from '../../utils/confirmAction';
import { normalizeBookKind } from '../../data/workTypes';
import { readBookById } from '../../utils/storage';
import { showError, showSuccess } from '../../utils/toast';
import { downloadArtifact } from '../../utils/exportHelpers';
import {
  buildManuscriptExportWithAssets,
  type ManuscriptFormat,
} from '../../utils/manuscriptExport';
import { useBookStore } from '../../stores/useBookStore';

/** Подтверждение удаления: `true` — можно удалять. */
export async function confirmDeleteProject(meta: BookMetadata): Promise<boolean> {
  if (meta.wizardDraft) {
    return askConfirm({
      title: `Удалить черновик «${meta.title}»?`,
      description: 'Незавершённая настройка будет удалена. Создать книгу заново можно мастером.',
      confirmLabel: 'Удалить черновик',
      danger: true,
    });
  }
  const kind = normalizeBookKind(meta.kind);
  const name = kind === 'collection' ? 'сборник' : kind === 'story' ? 'рассказ' : 'книгу';
  return askConfirm({
    title: `Удалить ${name} «${meta.title}»?`,
    description:
      'Файл книги будет удалён из хранилища браузера — восстановить его можно только из резервной копии.',
    confirmLabel: 'Удалить',
    danger: true,
  });
}

/**
 * Копия книги с карточки списка.
 *
 * Копию создаёт стор (`copyBook`): только он пишет книгу единственным путём.
 * Здесь остаются слова автора о результате — сама копия **не открывается**,
 * иначе переключение книги сбросило бы сессию правки в исходной.
 */
export async function duplicateBook(meta: BookMetadata): Promise<void> {
  const copy = await useBookStore.getState().copyBook(meta.id);
  if (!copy) return; // причину уже показал `copyBook` — второй тост был бы шумом
  showSuccess(`Создана копия «${copy.title}»`);
}

/** Быстрый экспорт рукописи с карточки: книга читается по id, даже закрытая. */
export async function quickExportBook(
  bookId: string,
  format: ManuscriptFormat
): Promise<void> {
  const state = useBookStore.getState();
  const full = state.currentBook?.id === bookId ? state.currentBook : await readBookById(bookId);
  if (!full) {
    // Было `showSuccess` — ошибка выглядела как успех.
    showError('Не удалось прочитать книгу для экспорта');
    return;
  }
  // Вложения (иллюстрации, обложка) читаются из store, поэтому экспорт
  // асинхронный: без них HTML/FB2/EPUB потеряли бы картинки молча.
  downloadArtifact(await buildManuscriptExportWithAssets(full, format));
  showSuccess('Файл выгружен');
}
