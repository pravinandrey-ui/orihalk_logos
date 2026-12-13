/**
 * Примеры «Тона и пожеланий» в шаге «Параметры» импорта через ИИ.
 *
 * Один файл на два типа записи: пример под типом — это подсказка, которую автор
 * читает в поле, а не текст вёрстки. Вынесено из `LibraryImportWizard`, чтобы
 * формулировки не расползались по разметке и правились в одном месте.
 */
import type { LibraryImportKind } from '../types/libraryImport';

interface LibraryImportHint {
  /** Пример в `placeholder` поля «Тон и пожелания». */
  tonePlaceholder: string;
  /** Короткая подпись под полем: что модель сделает с этим текстом. */
  toneHint: string;
}

export const LIBRARY_IMPORT_HINTS: Record<LibraryImportKind, LibraryImportHint> = {
  genres: {
    tonePlaceholder:
      'Например: уютное фэнтези с бытом и юмором; без боевых сцен; акцент на ремесле и еде',
    toneHint: 'Каким должен быть жанр: настроение, акценты, чего в нём не бывает.',
  },
  presets: {
    tonePlaceholder: 'Например: рваный синтаксис, южная готика, ирония рассказчика',
    toneHint: 'Приёмы и голос манеры — без привязки к конкретному автору.',
  },
};
