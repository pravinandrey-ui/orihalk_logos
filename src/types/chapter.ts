import type { ChapterAnalysis, ChapterRunInfo } from './analysis';
import type { ChapterStyleFeedback } from './styleFeedback';
import type { ScenePlan } from './scenePlan';
import type { ReviewComment } from './reviewComment';
import type { RejectedDiffRecord } from './revision';

/**
 * Глава и её журнал: всё, что описывает одну главу книги.
 *
 * Вынесено из `types/book.ts` в отдельный модуль (бюджет файла), но публичный
 * адрес остался прежним: `types/book` реэкспортирует эти типы, поэтому
 * импортёры не правятся. Обратной зависимости нет — `chapter.ts` не знает о
 * `book.ts`, поэтому цикла импортов не возникает.
 */

/**
 * Операция патча текста главы: позиция и длина в токенах `tokenizeWords`
 * (`at` — индекс первого удаляемого токена, `remove` — сколько удалить,
 * `insert` — что вставить на их место).
 */
export interface TextPatchOp {
  at: number;
  remove: number;
  insert?: string;
}

/**
 * Срез истории главы.
 *
 * Журнал версий живёт **внутри книги** одним JSON-блобом. Пять полных копий
 * текста на главу при сотне глав — реальный риск квоты, поэтому текст хранится
 * один раз на цепочку: самый старый срез в списке — полный (`content`), все
 * новее — патчами (`patch`) относительно соседа ниже по списку. Сборку текста
 * делает `utils/chapterHistory.ts` (`materializeSnapshot`).
 */
export interface VersionSnapshot {
  id: string;
  timestamp: number;
  /** Полный текст среза: baseline цепочки или легаси-срез старого формата. */
  content?: string;
  /** Патч относительно соседа ниже по списку (только у не-baseline срезов). */
  patch?: TextPatchOp[];
  description?: string;
  wordCount: number;
  /**
   * Что породило срез: ручная правка в редакторе, ответ агента или откат.
   * Поле необязательное — миграции нет, у старых срезов источник неизвестен.
   */
  source?: 'manual' | 'ai' | 'revert';
}

export interface EntityChangeLog {
  id: string;
  entityType: 'characters' | 'locations' | 'items' | 'plotLines';
  entityId: string;
  entityName: string;
  action: 'created' | 'updated' | 'status_changed';
  details: string;
  timestamp: number;
}

/**
 * Отметки этапов, чей результат не становится текстом главы: анализ и ревизия.
 * `agentId` → время прогона по этой главе.
 */
export interface ChapterStageMarks {
  analysis?: Record<string, number>;
  revision?: Record<string, number>;
}

/**
 * Эпиграф главы: одна-две строки цитаты и подпись источника.
 *
 * Почему отдельное поле, а не разметка в начале текста: разметку пришлось бы
 * вырезать из тела на каждом шаге (подсчёт слов, промпты, выгрузка), и любая
 * правка «первого абзаца» ломала бы эпиграф. Поле необязательное — у книг без
 * эпиграфов его нет, миграция не нужна.
 */
export interface ChapterEpigraph {
  /** Текст эпиграфа: одна-две строки (переводы строк разрешены). */
  text: string;
  /** Подпись источника: «— Автор», «народная мудрость». */
  source?: string;
}

/**
 * Лимиты эпиграфа — один источник для поля ввода, нормализации и выгрузки.
 *
 * Текст — до 300 знаков: эпиграф это цитата, а не второй абзац. Подпись — до 80:
 * «— Автор». Потолок строк (3) держит `normalizeEpigraph`: больше трёх строк
 * эпиграф в книжной вёрстке выглядит как обычный абзац.
 */
export const EPIGRAPH_LIMITS = {
  text: 300,
  source: 80,
  lines: 3,
} as const;

/**
 * Сохранённые ответы analysis-агентов по главе.
 *
 * Это **не канон и не оценка**: сырые ответы Критика, беты и Непрерывности
 * нужны, чтобы после перезагрузки повторить ревизию по тем же замечаниям без
 * нового оплаченного вызова. `textUpdatedAt` — версия текста на момент анализа:
 * по ней ревизия понимает, что замечания относятся к прежней правке.
 *
 * Поля необязательные: у старых книг их нет, поведение прежнее. Размер каждого
 * текстового поля ограничивает `utils/chapterAnalysisPayload` (32 КБ с пометкой
 * об обрезке) — книга не должна распухать от длинных ответов агентов.
 */
export interface ChapterAnalysisPayload {
  critic?: string;
  beta?: string;
  continuity?: string;
  /**
   * Ответы своих analysis-агентов: ключ — `agentId`, значение — текст. Раньше
   * чужой агент писал в `beta` и затирал отзыв беты; теперь у него своё место.
   */
  custom?: Record<string, string>;
  textUpdatedAt?: number;
  /**
   * Версия текста для каждого поля отдельно. Старые записи поля не имеют:
   * тогда свежесть считается по общему `textUpdatedAt`.
   */
  criticTextUpdatedAt?: number;
  betaTextUpdatedAt?: number;
  continuityTextUpdatedAt?: number;
  /** Когда payload сохранён в последний раз. */
  updatedAt: number;
}

export interface Chapter {
  id: string;
  number: number;
  title: string;
  /** Автор правил название — Plan/World не перезаписывают его автоматически. */
  titleLocked?: boolean;
  plan: string;
  /** Карточка сцены: цель, препятствие, поворот, решение, цена. */
  scenePlan?: ScenePlan;
  /** Якорные комментарии критика/детекторов к этому тексту. */
  reviewComments?: ReviewComment[];
  content: string;
  /** Эпиграф главы: показывается над текстом и уходит в выгрузку. */
  epigraph?: ChapterEpigraph;
  /** id рассказа сборника (`Book.stories`); у книг/рассказов поля нет. */
  storyId?: string;
  /**
   * Точка зрения главы: id или имя персонажа Библии (резолв — `utils/entityFields`).
   * Нет поля — третье лицо, прежнее поведение. Промпт получает блок `[ТОЧКА ЗРЕНИЯ]`.
   */
  pov?: string;
  /**
   * Ветка нелинейного сюжета (`Book.branches`). Поля нет — основная линия.
   * Номера глав остаются проекцией графа (`utils/narrativeGraph.ts`), а не
   * идентичностью: глава с веткой нумеруется там же, где её читает читатель.
   */
  branchId?: string;
  /**
   * Предки главы в графе повествования: 0 — начало, 1 — линейное продолжение,
   * 2 — слияние веток. Поля нет — линейная связь синтезируется из порядка
   * массива (обратная совместимость без миграций).
   */
  predecessorIds?: string[];
  entitiesChanged: EntityChangeLog[];
  /**
   * Записи «Мира», отброшенные проверкой цитат. Храним, а не теряем: автор
   * может подтвердить их вручную или поправить текст и перезапустить этап.
   */
  worldRejected?: RejectedDiffRecord[];
  /**
   * Журнал версий текста. В памяти открытой книги может лежать только «хвост»
   * цепочки: полный журнал живёт отдельными записями (`storage/snapshotStore.ts`)
   * и поднимается по требованию (`loadChapterHistory`), поэтому «сколько версий»
   * отвечает `historyCount`, а не длина массива.
   */
  contentHistory: VersionSnapshot[];
  /** Сколько срезов хранит журнал: полное число, а не только загруженный хвост. */
  historyCount?: number;
  wordCount: number;
  emotionalScore?: number;           // от -5 (трагедия/кризис) до +5 (триумф) для графика арки
  summary?: string;                  // Краткое саммари написанного в главе
  continuationSuggestions?: string[]; // Варианты и векторы продолжения для следующей главы
  /**
   * Идеи этой главы, переданные в работу следующей (подмножество
   * `continuationSuggestions`). Факт принадлежит главе-источнику: глава — владелец
   * своих идей и их судьбы, а блок в промпте планировщика — производная от поля.
   * Пишется только `useBookStore.recordIdeasInWork`; миграции не требует.
   */
  ideasInWork?: string[];
  /**
   * Свои идеи автора для следующей главы — второй источник идей рядом с
   * `continuationSuggestions` от модели.
   *
   * Почему отдельное поле, а не дописывание в `continuationSuggestions`: паспорт
   * главы (`chapterMeta`) перезаписывает подсказки модели целиком, и авторские
   * идеи молча исчезали бы после каждого обновления паспорта. Здесь он пишет
   * ровно свои подсказки, а `useBookStore.addAuthorIdea` — только это поле.
   *
   * Судьба у обоих источников одна: `ideasInWork` (пишет
   * `recordIdeasInWork`) — факт «что передано в план следующей главы», а блок
   * `[ИДЕИ В РАБОТУ]` в промпте планировщика — производная от него.
   */
  authorIdeas?: string[];
  /** Когда текст главы правился в последний раз (для проверки свежести Библии). */
  contentUpdatedAt?: number;
  /**
   * Провенанс прогона, породившего текущий текст главы. Пишется только стором
   * книги (`recordStageRun` → промоушен `pendingRun` в `updateChapterContent`).
   *
   * Почему в книге, а не отдельным ключом хранилища: прогон — часть документа
   * произведения. Отдельный ключ потребовал бы двух решений
   * (`KEEP_AS_IS_KEYS` и `collectBackupKeys()`/`NEVER_BACKUP`) и разошёлся бы с
   * бэкапом. Поэтому `utils/storageKeys.ts` и `utils/workspaceTransfer.ts` не
   * меняются — это осознанное решение.
   */
  run?: ChapterRunInfo;
  /** Прогон в процессе: станет `run`, если именно он запишет текст главы. */
  pendingRun?: ChapterRunInfo;
  /**
   * Отметки этапов анализа и ревизии: этот агент уже отработал по этой главе.
   * Пишет только `useBookStore.markStageDone`, читает `utils/stageStatus`.
   *
   * Почему в книге, а не в памяти рабочей зоны: «выполнено» — факт документа
   * произведения, как `run` и `analysis`. Память сессии теряла отметки при
   * перезагрузке, и автор заново прогонял уже сделанные этапы.
   */
  stageMarks?: ChapterStageMarks;
  /** Последняя оценка главы одним LLM-судьёй (Критик), 0..100. */
  analysis?: ChapterAnalysis;
  /** Предыдущая оценка: «до/после ревизии» и тренд качества. */
  previousAnalysis?: ChapterAnalysis;
  /**
   * Метки «Хорошо/Плохо» и заметки автора к стилю этой главы. Пример, а не
   * правило: уходит в промпт ревизии и редактуры этой главы отдельным блоком
   * (`utils/styleFeedback.buildStyleFeedbackBlock`), в стиль книги — только
   * формулировкой через `StyleRulesDialog`. Поле опционально, миграции нет:
   * у книг без меток блок в промпте не появляется.
   */
  styleFeedback?: ChapterStyleFeedback;
  /**
   * Сохранённые ответы analysis-агентов: ревизия и палитра видят замечания
   * после перезагрузки. Не канон и не оценка; слияние и лимиты —
   * `utils/chapterAnalysisPayload`, запись — `useBookStore.setChapterAnalysisPayload`.
   */
  analysisPayload?: ChapterAnalysisPayload;
}
