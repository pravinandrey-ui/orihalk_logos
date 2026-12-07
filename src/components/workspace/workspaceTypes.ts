import type { LucideIcon } from 'lucide-react';
import { CritiqueResult } from '../../types/agent';
import type { GenerationChannel } from '../../types/book';
import { PipelineStage, PipelineStageKind } from '../../types/pipeline';
import { ExternalResponseFormat } from '../../utils/externalPrompt';
import type { PipelineStepDefinition, PipelineStepMode } from './PipelineStepper';
import type { ServiceStageRow as ServiceStageStatusRow } from '../../utils/serviceStageStatus';
import type { StageRunKind } from '../../utils/stageStatus';
import type { ChapterStageKind } from '../../types/analysis';

/**
 * Статус этапа живёт в чистом модуле `utils/stageStatus` (там же — причина,
 * почему ключ статуса именно `agentId`, а не `kind`). Здесь только реэкспорт,
 * чтобы рабочая зона не тянула утилиту напрямую через десять файлов.
 */
export { isStageDone } from '../../utils/stageStatus';
export type { StageRunKind };

/** Вопрос «этот этап — через API или в чат?» у главного CTA (с памятью выбора). */
export interface ChannelPrompt {
  stage: PipelineStage;
  index: number;
  dontAsk: boolean;
}

/**
 * Текущий этап пайплайна — один объект на степпер и на главную кнопку.
 * Канал здесь уже разрешён (`auto` сведён к `api`/`external`), поэтому CTA
 * показывает ровно то, что произойдёт по клику.
 */
export interface PipelineCurrentStage {
  id: string;
  label: string;
  icon: LucideIcon;
  kind: PipelineStageKind;
  channel: 'api' | 'external';
  done: boolean;
  /** Имя агента этапа: тултип главной кнопки называет, кто именно запустится. */
  agentName: string;
}

/**
 * Строка группы «Служебные · авто»: статус приходит из чистого предиката
 * (`utils/serviceStageStatus`), иконка — из карты `serviceAgentIcons`.
 */
export interface ServiceStageRow extends ServiceStageStatusRow {
  icon: LucideIcon;
}

/** Производные пайплайна для рабочей зоны: статусы, режимы и текущий этап. */
export interface PipelineView {
  status: Record<string, boolean>;
  steps: PipelineStepDefinition[];
  /** Служебные этапы: видны в «▾», но не в строке 48px (третий вход в запуск запрещён). */
  serviceStages: ServiceStageRow[];
  /** Режимы этапов — провенанс: переключатель канала их не переопределяет. */
  modes: Record<string, PipelineStepMode>;
  currentStage: PipelineCurrentStage | null;
  currentIndex: number;
  /**
   * Сколько выполняемых этапов закрыто и сколько их всего. `allDone` — все
   * закрыты: у строки действий нет главного действия, вместо кнопки стоит
   * статус «Глава завершена» (`pipelineResolve.resolveCurrentStageIndex`).
   */
  doneCount: number;
  totalCount: number;
  allDone: boolean;
  selectedStageId: string | null;
  selectStage: (stageId: string) => void;
  /**
   * Значение сегмента `Пайплайн | API | Чат` — одно на сессию рабочей зоны.
   * `pipeline` — «как настроено у книги», `api`/`external` — принудительно для
   * любого ручного запуска.
   */
  sessionChannel: GenerationChannel;
  /**
   * Канал ручного запуска текущего этапа: сегмент сессии, иначе канал прогона,
   * иначе провенанс (`resolveStageChannel`). `null` — этапов нет.
   */
  channel: 'api' | 'external' | null;
  /**
   * Канал для диалога прогона: `undefined` в режиме «Пайплайн» (диалог не
   * навязывает выбор), явный API/Чат — предвыбран.
   */
  genSettingsChannel: 'api' | 'external' | undefined;
  setChannel: (channel: GenerationChannel) => void;
}

/**
 * Мост «проза → внешний контур»: маршрутизатор главного CTA обязан уметь
 * открыть внешний этап, а сам внешний контур создаётся позже и зависит от
 * агентов. Ref разрывает эту обратную зависимость (как `continueStepRef`).
 */
export interface WriterChannelBridge {
  openExternalStage: (
    stage: PipelineStage,
    index: number,
    fromContinuous?: boolean,
    notice?: string
  ) => void;
  setChannelPrompt: (prompt: ChannelPrompt | null) => void;
}

/** Предложение текста от агента: принять / заменить / дописать. */
export interface TextProposalState {
  agentName: string;
  proposedText: string;
  /**
   * Глава, для которой готовился текст. Часть контракта, а не догадка: агент
   * работал на главе, зафиксированной на старте, а автор мог переключить
   * открытую главу. Применение читает цель только отсюда
   * (`utils/applyTarget.resolveApplyChapter`).
   */
  chapterId: string;
  /** Название из мета-блока (`[НАЗВАНИЕ]`) — применится к главе-заглушке. */
  suggestedTitle?: string;
  summary?: string;
  continuationSuggestions?: string[];
  /** id агента-источника: после принятия текста Writer нужен доп. триггер свежести Библии. */
  agentId?: string;
  /**
   * Отметка шага ставится **по факту применения**, а не в момент ответа модели:
   * «Отклонить» оставляет шаг открытым, чтобы прогон снова взял этот этап.
   */
  markStage?: { kind: StageRunKind; agentId: string };
  /**
   * Провенанс прогона для записи при применении. `textUpdatedAt` — версия
   * текста на **старте** прогона: промоушен `pendingRun → run` сверяет именно
   * её, поэтому прогон по старому тексту не выдаёт себя за прогон по новому.
   */
  run?: {
    agentId: string;
    kind: ChapterStageKind;
    textUpdatedAt?: number;
    truncationSuspected?: boolean;
  };
}

/** Пара оценок «до/после» + тексты для диалога сравнения ревизии. */
export interface RevisionReviewState {
  chapterId: string;
  chapterTitle: string;
  originalText: string;
  revisedText: string;
  /** Оценки критика отсутствуют, если гейт качества ревизии выключен. */
  before?: CritiqueResult;
  after?: CritiqueResult;
  /**
   * Счётчики правок: «правки: N · применено N · не найдено M» и признак того,
   * что полная регенерация не выполнялась. Без них диалог выглядел так, будто
   * модель переписала главу целиком.
   */
  stats?: {
    patches: number;
    applied: number;
    failed: number;
    truncated: boolean;
    fullRewrite: boolean;
  };
}

/** Открытый диалог внешнего этапа: данные, собранные для ручного выполнения. */
export interface ExternalDialogState {
  agentId: string;
  agentName: string;
  /**
   * Глава, для которой собран промпт. Применение ответа читает цель только
   * отсюда (`resolveApplyChapter`), а не из активной главы: за время работы в
   * чате автор мог переключить главу в дереве.
   */
  chapterId: string;
  /** Номер той же главы: он ушёл в промпт и он же идёт в статистику вызова. */
  chapterNumber: number;
  /** Пара промптов этапа: диалог сам склеивает их под выбранный чат. */
  systemPrompt: string;
  userPrompt: string;
  responseFormat: ExternalResponseFormat;
  kind: PipelineStageKind;
  stageId: string;
  stageIndex: number;
  /**
   * Этап, для которого собран промпт. У служебного агента без этапа в пайплайне
   * это синтетический `adhoc:<id>` — по нему же пишется провенанс.
   */
  stage?: PipelineStage;
  /** Этап вне пайплайна: «Применить и продолжить» не двигает чужую цепочку. */
  adHoc?: boolean;
  defaultChatId?: string;
  /** Момент открытия диалога — база для длительности внешнего вызова. */
  openedAt: number;
  /**
   * Диалог открыт непрерывным прогоном: после «Применить» прогон сам идёт
   * дальше (`resumeExternal`), а не запускает ручное автопродолжение пайплайна.
   */
  fromContinuous?: boolean;
  /** Сводка «паспорта правок», ушедшая в промпт (для ревизии). */
  critiqueSummary?: string;
  /** Чипы источников замечаний: «Критик», «Бета-читатель», «Непрерывность». */
  critiqueSources?: string[];
  /** Количество замечаний в сводке — подпись «Замечания: N». */
  critiqueCount?: number;
  /**
   * Почему этап открыт именно во внешнем чате (например, «нет ключа API»).
   * Показывается инлайн-баннером в шапке диалога: тост мешал бы работе с текстом
   * там, где диалог и так открылся автоматически.
   */
  notice?: string;
}
