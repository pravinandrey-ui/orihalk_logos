import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { zustandStorage } from '../utils/storage/zustandStorage';
import {
  DEFAULT_PIPELINE,
  DEFAULT_PIPELINE_ID,
  Pipeline,
  PipelineStage,
} from '../types/pipeline';
import { Book, BookKind } from '../types/book';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { PIPELINES_SCHEMA_VERSION, migratePipelines } from '../utils/storageMigrations';
import { BUILTIN_PIPELINES, isBuiltInPipeline, orderedPresetsForKind } from '../data/pipelines';
import { workTypeProfile } from '../data/workTypes';
import { useSettingsStore } from './useSettingsStore';
import { estimateTokens } from '../utils/llmClient';
import { withoutSessionRegistration } from '../utils/contextSession';
import {
  buildStageUserPrompt,
  findEffectiveAgentConfig,
  resolveAgentSystemPrompt,
} from '../agents/runner';

function generateId(): string {
  return `pipe_${Math.random().toString(36).substring(2, 8)}${Date.now().toString(36)}`;
}

/**
 * Встроенные пресеты приходят из `data/pipelines.ts`: там же объявлены пресеты
 * сборника и принадлежность типу произведения. Стор остаётся владельцем
 * состояния — иначе «один факт» разъехался бы на два файла.
 */
export const initialPipelines: Pipeline[] = BUILTIN_PIPELINES;

/** Настроен ли ключ активного провайдера — по нему разрешается режим `auto`. */
function hasActiveApiKey(): boolean {
  const { getActiveConfig, hasKeyForProvider } = useSettingsStore.getState();
  try {
    return hasKeyForProvider(getActiveConfig().provider);
  } catch {
    return false;
  }
}

/** Этап не тратит наш API: явный внешний режим или `auto` без настроенного ключа. */
function runsForFree(stage: PipelineStage): boolean {
  if (stage.mode === 'external') return true;
  if (stage.mode === 'auto') return !hasActiveApiKey();
  return false;
}

/**
 * Оценка входа этапа в токенах: **system + user-промпт**, и ничего больше.
 *
 * Контракт один: `estimateStageCost` — это вклад этапа во вход, а контекст книги
 * уже внутри user-промпта (`buildStageUserPrompt` собирает его тем же кодом, что
 * и боевой прогон). Раньше контекст прибавлялся сверху — цифра в мастере
 * двоилась, и автор видел расход вдвое больше реального.
 *
 * Действующий промпт берётся `findEffectiveAgentConfig`: он учитывает override
 * пресета, а не только книги. Иначе оценка считала по одному промпту, а прогон
 * шёл с другим. Внешний режим бесплатен и наш API не нагружает, поэтому его
 * оценка — 0.
 *
 * Сборка идёт через `withoutSessionRegistration`: оценка вызывается на рендере и
 * не должна сбрасывать тред реального прогона.
 */
export function estimateStageCost(
  stage: PipelineStage,
  book: Book | null | undefined,
  /**
   * Что подставить вместо текста главы. Главы, которую этап обработает, в книге
   * ещё нет, поэтому этапы, читающие текст (Хранитель мира, Критик, редактор),
   * без подстановки оценивались бы как «пустая глава» — вход занижался в разы.
   */
  options: { chapterText?: string } = {}
): number {
  if (!book || runsForFree(stage)) return 0;
  const chapterNumber = (book.chapters[book.chapters.length - 1]?.number ?? 0) + 1;
  // Терпимое чтение: этап с удалённым агентом оценивается по одному промпту —
  // падать на рендере из-за этого нельзя.
  const config = findEffectiveAgentConfig(stage.agentId, book);
  const systemPrompt = resolveAgentSystemPrompt(config, book);

  const userTokens = withoutSessionRegistration(() => {
    try {
      const userPrompt = buildStageUserPrompt(book, stage, chapterNumber, {
        systemPrompt,
        ...(options.chapterText ? { chapterTextOverride: options.chapterText } : {}),
      });
      return estimateTokens(userPrompt);
    } catch {
      return 0;
    }
  });

  return estimateTokens(systemPrompt) + userTokens;
}

interface PipelineState {
  /** Глобальные пресеты пайплайнов. */
  pipelines: Pipeline[];
  /** Активный глобальный пресет (используется книгами без своего пайплайна). */
  activePresetId: string;

  addPipeline: (name: string, stages?: Pipeline['stages']) => Pipeline;
  /** Создаёт копию существующего пресета («Сохранить как…»). */
  duplicatePipeline: (id: string, name?: string) => Pipeline | null;
  /** Правка встроенного пресета отклоняется: `false` — это стандартный пайплайн. */
  updatePipeline: (pipeline: Pipeline) => boolean;
  renamePipeline: (id: string, name: string) => boolean;
  removePipeline: (id: string) => boolean;
  setActivePreset: (id: string) => void;
  resetToDefaults: () => void;
  getPipeline: (id: string) => Pipeline | undefined;
  /** Пресеты, подходящие типу произведения: сначала свои, потом универсальные. */
  presetsForKind: (kind: BookKind) => Pipeline[];
  /** id пресета по умолчанию для типа произведения (из профиля). */
  defaultPresetIdForKind: (kind: BookKind) => string;
  /** Оценка объёма контекста этапа в токенах (0 для внешнего режима). */
  estimateStageCost: (
    stage: PipelineStage,
    book: Book | null | undefined,
    options?: { chapterText?: string }
  ) => number;
}

export const usePipelineStore = create<PipelineState>()(
  persist(
    (set, get) => ({
      pipelines: initialPipelines,
      activePresetId: DEFAULT_PIPELINE_ID,

      addPipeline: (name, stages) => {
        const pipeline: Pipeline = {
          id: generateId(),
          name: name.trim() || 'Новый пресет',
          stages:
            stages && stages.length > 0
              ? stages
              : DEFAULT_PIPELINE.stages.map(s => ({ ...s })),
        };
        set(state => ({ pipelines: [...state.pipelines, pipeline] }));
        return pipeline;
      },

      duplicatePipeline: (id, name) => {
        const source = get().pipelines.find(p => p.id === id);
        if (!source) return null;
        const copy: Pipeline = {
          id: generateId(),
          name: name || `${source.name} (копия)`,
          // Описание — часть пресета, а не подпись карточки: копия без него
          // показывала бы пустую строку и второй формат карточки в списке.
          description: source.description,
          workTypes: source.workTypes ? [...source.workTypes] : undefined,
          stages: source.stages.map(stage => ({ ...stage })),
        };
        set(state => ({ pipelines: [...state.pipelines, copy] }));
        return copy;
      },

      updatePipeline: pipeline => {
        // Встроенные пресеты — только чтение: их правит миграция схемы, а автор
        // получает копию (`duplicatePipeline`) и правит её свободно.
        if (isBuiltInPipeline(pipeline.id)) return false;
        set(state => ({
          pipelines: state.pipelines.map(p => (p.id === pipeline.id ? pipeline : p)),
        }));
        return true;
      },

      renamePipeline: (id, name) => {
        if (isBuiltInPipeline(id)) return false;
        set(state => ({
          pipelines: state.pipelines.map(p =>
            p.id === id ? { ...p, name: name.trim() || p.name } : p
          ),
        }));
        return true;
      },

      removePipeline: id => {
        // Встроенный пресет — часть контура, а не данные автора: удалять нечего.
        if (isBuiltInPipeline(id)) return false;
        set(state => {
          const pipelines = state.pipelines.filter(p => p.id !== id);
          const activePresetId =
            state.activePresetId === id ? DEFAULT_PIPELINE_ID : state.activePresetId;
          return { pipelines, activePresetId };
        });
        return true;
      },

      setActivePreset: id => {
        if (get().pipelines.some(p => p.id === id)) set({ activePresetId: id });
      },

      resetToDefaults: () =>
        set({
          pipelines: initialPipelines.map(p => ({ ...p, stages: p.stages.map(s => ({ ...s })) })),
          activePresetId: DEFAULT_PIPELINE_ID,
        }),

      getPipeline: id => get().pipelines.find(p => p.id === id),

      presetsForKind: kind => orderedPresetsForKind(get().pipelines, kind),

      defaultPresetIdForKind: kind => {
        const wanted = workTypeProfile(kind).defaultPipelineId;
        // Профиль называет id: если пользователь удалил пресет, падать нельзя —
        // берём первый доступный пресет типа, иначе глобально активный.
        const pipelines = get().pipelines;
        if (pipelines.some(p => p.id === wanted)) return wanted;
        const first = orderedPresetsForKind(pipelines, kind)[0];
        return first?.id ?? get().activePresetId ?? DEFAULT_PIPELINE_ID;
      },

      estimateStageCost,
    }),
    {
      name: STORAGE_KEYS.pipelines,
      // Пресеты ходят через общий слой хранения (IndexedDB + in-memory кэш).
      storage: createJSONStorage(() => zustandStorage),
      partialize: state => ({ pipelines: state.pipelines, activePresetId: state.activePresetId }),
      version: PIPELINES_SCHEMA_VERSION,
      // Новые встроенные пресеты передаём в миграцию явно: `storageMigrations` не
      // импортирует стор (иначе цикл), а обновлять встроенные пресеты при смене
      // схемы нужно именно ими.
      migrate: (persisted, version) => migratePipelines(persisted, version, initialPipelines),
    }
  )
);
