/**
 * Карточки экспорта мастера «Импорт и экспорт» — данные, а не разметка.
 *
 * Вынесены из `TransferWizard.tsx` (бюджет 966 строк): текст карточек меняется
 * чаще, чем логика выгрузки, и правка формулировки не должна трогать диалог.
 * `ExportKind` тоже живёт здесь — это ключ карточки, и он же приезжает в мастер
 * извне (`initialExportKind`).
 */
import { Bot, FileCode, FileText, HardDrive, type LucideIcon } from 'lucide-react';
import {
  AGENTS_BACKUP_FORMAT,
  AGENTS_BACKUP_VERSION,
  BOOK_BACKUP_FORMAT,
  BOOKS_BACKUP_FORMAT,
  WORKSPACE_BACKUP_FORMAT,
  WORKSPACE_BACKUP_VERSION,
} from '../../utils/workspaceTransfer';

export type ExportKind = 'manuscript' | 'book' | 'agents' | 'workspace';

interface ExportCard {
  id: ExportKind;
  title: string;
  description: string;
  icon: LucideIcon;
  /** Требуется открытая книга. */
  needsBook: boolean;
  /** Раскрывающийся список «Что внутри» — состав выгрузки. */
  contains: string[];
}

export const EXPORT_CARDS: ExportCard[] = [
  {
    id: 'manuscript',
    title: 'Рукопись',
    description: 'Готовый текст открытой книги в MD, TXT, HTML, FB2, EPUB или DOCX — с Библией мира по желанию.',
    icon: FileText,
    needsBook: true,
    contains: [
      'Заголовок книги: название, жанр, синопсис',
      'Оглавление со всеми главами',
      'Текст глав целиком (без планов и заметок)',
      'FB2 и EPUB — форматы для читалок (EPUB — архив)',
      'Библия мира — если включена тумблером ниже',
    ],
  },
  {
    id: 'book',
    title: 'Книги (резервная копия)',
    description: 'JSON выбранных книг: одна, несколько или все — одним файлом или по файлу на каждую.',
    icon: FileCode,
    needsBook: false,
    contains: [
      `Конверт: format = ${BOOK_BACKUP_FORMAT} (одна) или ${BOOKS_BACKUP_FORMAT} (несколько), version, exportedAt`,
      'Главы: план, текст, версии, саммари и идеи',
      'Библия мира: персонажи, локации, предметы, сюжетные линии',
      'Замысел из чата (бриф) и пайплайн книги',
      'Стиль, аудитория и настройки генерации',
      'Дополнительные данные (по тумблерам): настройки, тема, журнал вызовов',
      'API-ключи в файл не попадают',
    ],
  },
  {
    id: 'agents',
    title: 'Промпты и настройки агентов',
    description: 'JSON со всеми агентами: встроенными, служебными и своими.',
    icon: Bot,
    needsBook: false,
    contains: [
      `Конверт: format = ${AGENTS_BACKUP_FORMAT}, version = ${AGENTS_BACKUP_VERSION}, exportedAt`,
      'Все агенты: встроенные, служебные и свои',
      'Системные промпты и роли',
      'Температуры и лимиты вывода',
      'Шаблоны «Промпт-мастерской»: обёртка, промпт идей, промпт стиля, промпт жанров',
      'API-ключи в файл не попадают',
    ],
  },
  {
    id: 'workspace',
    title: 'Полный бэкап рабочего пространства',
    description: 'Все книги + агенты + пайплайны + библиотека + статистика и дополнительные данные.',
    icon: HardDrive,
    needsBook: false,
    contains: [
      `Конверт: format = ${WORKSPACE_BACKUP_FORMAT}, version = ${WORKSPACE_BACKUP_VERSION}, exportedAt`,
      'Все книги целиком — вместе с главами и Библией',
      'Все агенты со своими промптами',
      'Шаблоны «Промпт-мастерской» (обёртка, идеи, стиль, авторы, жанры)',
      'Пайплайны и активный пресет этапов',
      'Библиотека: свои авторы, жанры и стилевые пресеты',
      'Сводная статистика токенов (без журнала вызовов)',
      'Дополнительные данные (по тумблерам): настройки, тема, журнал вызовов',
      'Секреты (API-ключи) не выгружаются',
    ],
  },
];
