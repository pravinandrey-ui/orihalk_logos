import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageSquare,
  Palette,
  Sparkles,
  Tags,
  Wand2,
  XCircle,
} from 'lucide-react';
import { ModalShell } from '../../ui/modal-shell';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import { CounterTextarea } from '../../ui/counter-textarea';
import { TONE_MAX } from '../../../data/fieldLimits';
import { TooltipProvider } from '../../ui/tooltip';
import { GenrePicker } from '../../style/GenrePicker';
import { getPopularGenres } from '../../../data/genreCatalogue';
import { renderGenreGuidance } from '../../../data/styleInstruction';
import { canonicalizeGenre } from '../../../data/genreAliases';
import type { AuthorStylePreset, AuthorStyleProfile } from '../../../data/schemas';
import { useLibraryStore } from '../../../stores/useLibraryStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useApiStatsStore } from '../../../stores/useApiStatsStore';
import { useGenreInfo } from '../../../hooks/useGenreInfo';
import { mergeGenreInfo } from '../../../utils/genreOverlay';
import { syntheticProfileFromPreset } from '../../../utils/catalogOverlay';
import {
  LIBRARY_IMPORT_DEFAULT_COUNT,
  LIBRARY_IMPORT_MAX_COUNT,
  LIBRARY_IMPORT_MIN_COUNT,
  buildExternalPrompt,
  buildGenresPrompt,
  buildStylePresetsPrompt,
  estimateTokensForExternal,
  normalizeImportCount,
} from '../../../utils/externalPrompt';
import {
  applyGenresBatch,
  applyPresetsBatch,
  genreDetailFromEntry,
  parseGenresBatch,
  parsePresetsBatch,
  resolveImportChannel,
} from '../../../utils/libraryImport';
import {
  emitApiSettings,
  emitWorkshop,
  workshopLabelForImport,
  workshopTabForImport,
} from '../../../utils/libraryImportLauncher';
import { generateJsonCompletion } from '../../../agents/runner';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat, isChatLink } from '../../../data/externalChats';
import { ExternalChatSelect } from '../../external/ExternalChatSelect';
import { getErrorMessage } from '../../../utils/errors';
import { getLibraryImportChannel, setLibraryImportChannel } from '../../../utils/uiPrefs';
import { getSessionChannel } from '../../../utils/launchChannel';
import { showError, showInfo, showSuccess } from '../../../utils/toast';
import type {
  LibraryImportChannel,
  LibraryImportKind,
  LibraryImportMode,
  LibraryImportRequest,
} from '../../../types/libraryImport';
import { SegmentedControl } from '../../ui/segmented-control';
import { LIBRARY_IMPORT_HINTS } from '../../../data/libraryImportHints';
import { selectableCardClass } from '../../ui/selection';
import { cn } from '@/lib/utils';
import type { ImportCandidate, ImportTargetItem } from './import/types';
import { ImportPreviewList } from './import/ImportPreviewList';
import { ImportTargetsList } from './import/ImportTargetsList';
import { ImportTargetDetail } from './import/ImportTargetDetail';
import { ChatPromptBlock } from '../../external/ChatPromptBlock';

type ImportMode = LibraryImportChannel;

/** Системная инструкция API-вызова: роль + требование строгого JSON. */
const IMPORT_SYSTEM_PROMPT =
  'Ты — литературный редактор и составитель справочников для приложения-писателя. Отвечай строго валидным JSON без пояснений и markdown-обёрток.';
const IMPORT_AGENT_NAME = 'Импорт Библиотеки';

const KIND_TILES: Array<{ id: LibraryImportKind; label: string; hint: string; Icon: typeof Tags }> = [
  { id: 'genres', label: 'Жанры', hint: 'Описания и ориентиры', Icon: Tags },
  { id: 'presets', label: 'Манеры', hint: 'Пресеты стиля без автора', Icon: Palette },
];

const STEPS = ['Что добавить', 'Как', 'Параметры', 'Промпт и ответ'];

/** Подпись «откуда пришли» для режима обогащения. */
const ENRICH_LABELS: Record<LibraryImportKind, { one: string; many: string }> = {
  genres: { one: 'Обогащение жанра', many: 'Обогащение жанров' },
  presets: { one: 'Обновление манеры', many: 'Обновление манер' },
};

const KIND_PLURAL: Record<LibraryImportKind, string> = {
  genres: 'жанров',
  presets: 'манер',
};

/** Режимы, доступные типу записи: у жанров «похожих» нет — есть только обогащение. */
const MODES_BY_KIND: Record<LibraryImportKind, Array<{ id: LibraryImportMode; label: string }>> = {
  genres: [
    { id: 'create', label: 'Создать новые' },
    { id: 'enrich', label: 'Обогатить существующие' },
  ],
  presets: [
    { id: 'create', label: 'Создать новые' },
    { id: 'enrich', label: 'Обновить существующие' },
    { id: 'similar', label: 'Создать похожие' },
  ],
};

/** Пустая карта режимов: активный тип переопределяется при открытии мастера. */
function modesFor(kind: LibraryImportKind, mode: LibraryImportMode): Record<LibraryImportKind, LibraryImportMode> {
  return { genres: 'create', presets: 'create', [kind]: mode };
}

function targetsFor(kind: LibraryImportKind, targets: string[]): Record<LibraryImportKind, string[]> {
  return { genres: [], presets: [], [kind]: targets };
}

/** Имя для сравнения: жанры канонизируются, остальное — `trim`. */
function normalizeName(kind: LibraryImportKind, value: string): string {
  return kind === 'genres' ? canonicalizeGenre(value) : value.trim();
}

export interface LibraryImportWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Запрос из команды: тип, режим и цели-записи (откуда пришли). */
  request: LibraryImportRequest;
  /** Полный список текущих жанров (обогащение и известные имена). */
  allGenres: string[];
  /** Текущие пресеты манер (обогащение по имени). */
  presets: AuthorStylePreset[];
}

/**
 * Единый мастер импорта Библиотеки: тип сущности → канал (API / внешний чат) →
 * параметры → промпт и разобранный ответ с предпросмотром и выбором.
 *
 * Контекст вызова приходит запросом (`request`): шапка мастера показывает чип
 * «Обогащение жанра „Детектив“» со ссылкой в нужную под-вкладку «Промпт-мастерской»,
 * а цель уже отмечена в шаге «Параметры». Промпты редактируются только там, запись
 * в оверлей — только через `apply*` из `utils/libraryImport.ts`.
 */
export const LibraryImportWizard: React.FC<LibraryImportWizardProps> = ({
  open,
  onOpenChange,
  request,
  allGenres,
  presets,
}) => {
  const overlay = useLibraryStore(state => state.overlay);
  const genreInfo = useGenreInfo();
  const popularGenres = useMemo(() => getPopularGenres(overlay), [overlay]);

  const genrePromptTemplate = useSettingsStore(state => state.genrePromptTemplate);
  const stylePromptTemplate = useSettingsStore(state => state.stylePromptTemplate);
  const getExternalPromptTemplate = useSettingsStore(state => state.getExternalPromptTemplate);

  const [step, setStep] = useState(1);
  const [kind, setKind] = useState<LibraryImportKind>(request.kind);
  const [channel, setChannel] = useState<ImportMode>('external');
  // «Сколько» по умолчанию — одна запись: не заставляем автора править число.
  const [count, setCount] = useState(LIBRARY_IMPORT_DEFAULT_COUNT);
  const [genres, setGenres] = useState<string[]>([]);
  const [tone, setTone] = useState('');
  const [modes, setModes] = useState<Record<LibraryImportKind, LibraryImportMode>>(() =>
    modesFor(request.kind, request.mode ?? 'create')
  );
  const [targets, setTargets] = useState<Record<LibraryImportKind, string[]>>(() =>
    targetsFor(request.kind, request.targets ?? [])
  );
  const [styleThemes, setStyleThemes] = useState('');
  const [chatId, setChatId] = useState(DEFAULT_EXTERNAL_CHAT_ID);
  const [response, setResponse] = useState('');
  const [generating, setGenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [acceptedKeys, setAcceptedKeys] = useState<Set<string>>(new Set());
  const timerRef = useRef<number | null>(null);

  const activeConfig = useSettingsStore(state => state.getActiveConfig)();
  const hasKey = useSettingsStore(state => state.hasKeyForProvider)(activeConfig.provider);

  // Сброс к состоянию запроса при каждом открытии: контекст вызова — часть входа.
  useEffect(() => {
    if (!open) return;
    const requestedMode = request.mode ?? 'create';
    const requestedTargets = request.targets ?? [];
    setKind(request.kind);
    setModes(modesFor(request.kind, requestedMode));
    setTargets(targetsFor(request.kind, requestedTargets));
    // Вход из строки/чипа (есть цель) открывает шаг «Как»: канал виден и предвыбран,
    // а не проваливается сразу к ответу.
    setStep(requestedTargets.length > 0 ? 2 : 1);
    setCount(LIBRARY_IMPORT_DEFAULT_COUNT);
    setGenres([]);
    setTone('');
    setResponse('');
    setError(null);
    setElapsed(0);
    setStyleThemes('');
    setChatId(DEFAULT_EXTERNAL_CHAT_ID);
    const store = useSettingsStore.getState();
    const config = store.getActiveConfig();
    setChannel(
      resolveImportChannel(
        getLibraryImportChannel(),
        store.hasKeyForProvider(config.provider),
        getSessionChannel()
      )
    );
  }, [open, request]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    },
    []
  );

  const mode = modes[kind];
  const kindTargets = targets[kind];
  const presetByName = useMemo(() => new Map(presets.map(preset => [preset.name, preset])), [presets]);

  /** Цели списком: имя и одна строка того, что у записи уже есть. */
  const targetItems = useMemo<ImportTargetItem[]>(() => {
    if (kind === 'presets') {
      return presets.map(preset => ({
        id: preset.name,
        label: preset.name,
        hint: preset.genre?.trim() || preset.style.tonality,
      }));
    }
    return allGenres.map(name => ({
      id: name,
      label: name,
      hint: genreInfo(name)?.description,
    }));
  }, [kind, presets, allGenres, genreInfo]);

  /**
   * Сброс состояния ответа: прошлый ответ модели и его разбор относятся к
   * прежнему предмету импорта. Без этого шаг проверки показывал кандидатов
   * другого типа записи, а счётчик времени замирал на прошлом прогоне.
   */
  const resetImportState = () => {
    setResponse('');
    setError(null);
    setAcceptedKeys(new Set());
    setElapsed(0);
  };

  /** Смена типа записи — другой предмет импорта: «Сколько» возвращается к 1. */
  const handleKindChange = (next: LibraryImportKind) => {
    setKind(next);
    setCount(LIBRARY_IMPORT_DEFAULT_COUNT);
    resetImportState();
  };

  const setMode = (next: LibraryImportMode) => setModes(prev => ({ ...prev, [kind]: next }));
  const setKindTargets = (next: string[]) => setTargets(prev => ({ ...prev, [kind]: next }));
  const toggleTarget = (name: string) =>
    setKindTargets(
      kindTargets.includes(name) ? kindTargets.filter(item => item !== name) : [...kindTargets, name]
    );

  const handleChannelChange = (next: ImportMode) => {
    setChannel(next);
    setLibraryImportChannel(next);
  };

  const contextLabel = useMemo(() => {
    const first = kindTargets[0];
    if (mode === 'enrich' && first) {
      const labels = ENRICH_LABELS[kind];
      return kindTargets.length > 1
        ? `${labels.many}: ${kindTargets.map(name => `«${name}»`).join(', ')}`
        : `${labels.one} «${first}»`;
    }
    if (mode === 'similar' && first) {
      return kindTargets.length > 1
        ? `Похожие на: ${kindTargets.map(name => `«${name}»`).join(', ')}`
        : `Похожие на «${first}»`;
    }
    return `Импорт ${KIND_PLURAL[kind]}`;
  }, [mode, kind, kindTargets]);

  /* ---------------------------- Промпт ----------------------------- */

  // Обогащать нечего: без цели «enrich»/«similar» модель придумала бы новые
  // записи, хотя автор просил обновить существующие.
  const targetsMissing = mode !== 'create' && kindTargets.length === 0;
  const requestedCount =
    mode !== 'create' && kindTargets.length > 0 ? Math.max(1, kindTargets.length) : count;

  const prompt = useMemo(() => {
    if (targetsMissing) {
      return 'Нет выбранных записей для обновления. Верни пустой JSON-массив [] без пояснений.';
    }
    const genreGuidance = renderGenreGuidance(genres, genreInfo);
    if (kind === 'genres') {
      return buildGenresPrompt(
        {
          count: requestedCount,
          existing:
            mode === 'enrich'
              ? kindTargets.map(name => ({ name, description: genreInfo(name)?.description }))
              : undefined,
          tone,
        },
        genrePromptTemplate ?? undefined
      );
    }
    const themes = styleThemes
      .split(/[,\n;]+/)
      .map(item => item.trim())
      .filter(Boolean);
    return buildStylePresetsPrompt(
      {
        count: requestedCount,
        name: themes.length > 0 ? themes[0] : 'Новый стиль',
        themes,
        genres,
        genreGuidance,
        tone,
        existing:
          mode === 'create'
            ? undefined
            : kindTargets.map(name => {
                const preset = presetByName.get(name);
                return {
                  name,
                  genre: preset?.genre,
                  summary: preset?.style.tonality,
                };
              }),
        task: mode,
      },
      stylePromptTemplate ?? undefined
    );
  }, [
    kind,
    mode,
    targetsMissing,
    requestedCount,
    genres,
    tone,
    kindTargets,
    genreInfo,
    genrePromptTemplate,
    styleThemes,
    stylePromptTemplate,
    presetByName,
  ]);

  const selectedChat = getExternalChat(chatId);
  const externalPrompt = useMemo(
    () =>
      buildExternalPrompt(IMPORT_SYSTEM_PROMPT, prompt, {
        template: getExternalPromptTemplate(chatId, undefined),
        agentName: IMPORT_AGENT_NAME,
        chatName: selectedChat.name,
      }),
    [prompt, chatId, getExternalPromptTemplate, selectedChat.name]
  );

  const tokens = useMemo(() => estimateTokensForExternal(externalPrompt), [externalPrompt]);

  /* ----------------------------- Разбор ----------------------------- */

  const parsed = useMemo<{
    items: Array<Record<string, unknown>>;
    rejected: Array<{ index: number; name?: string; error: string }>;
    error: string | null;
  }>(() => {
    const value = response.trim();
    if (!value) return { items: [], rejected: [], error: null };
    try {
      const result = kind === 'genres' ? parseGenresBatch(response) : parsePresetsBatch(response);
      return {
        items: result.items as unknown as Array<Record<string, unknown>>,
        rejected: result.rejected,
        error: null,
      };
    } catch (err) {
      return { items: [], rejected: [], error: getErrorMessage(err) || 'Не удалось разобрать ответ' };
    }
  }, [response, kind]);

  const candidates = useMemo<ImportCandidate[]>(() => {
    if (kind === 'genres') {
      return parsed.items.map((item, index) => {
        const entry = item as unknown as { name: string };
        const name = canonicalizeGenre(entry.name);
        const detail = genreDetailFromEntry(item as never);
        const before = mergeGenreInfo(name, overlay);
        // Гидратация гарантирует `genreDetails`, но синтетический оверлей для
        // диффа собираем защищённо: без правки жанра ключа может не быть вовсе.
        const currentDetails = overlay.genreDetails ?? {};
        const after = mergeGenreInfo(name, {
          ...overlay,
          genreDetails: { ...currentDetails, [name]: { ...currentDetails[name], ...detail } },
        });
        return {
          key: `genre-${index}-${name}`,
          title: name,
          override: allGenres.includes(name),
          genreAfter: after ?? undefined,
          genreBefore: before,
        };
      });
    }
    if (kind === 'presets') {
      return parsed.items.map((item, index) => {
        const preset = item as unknown as { name: string; genre?: string; style: AuthorStyleProfile['style'] };
        const existing = presetByName.get(preset.name.trim());
        return {
          key: `preset-${index}-${preset.name}`,
          title: preset.name,
          override: !!existing,
          // Тот же синтетический профиль, что у под-вкладки «Манеры»: один
          // состав на книгу, панель описания и дифф «было → станет».
          profile: syntheticProfileFromPreset(preset),
          profileBefore: existing ? syntheticProfileFromPreset(existing) : undefined,
        };
      });
    }
    return [];
  }, [parsed.items, kind, overlay, allGenres, presetByName]);

  // Новый состав кандидатов — принимаем все заново. Зависимость — сам список:
  // `useMemo` выше отдаёт новый массив ровно тогда, когда состав действительно иной.
  useEffect(() => {
    setAcceptedKeys(new Set(candidates.map(item => item.key)));
  }, [candidates]);

  /** Цель режима «обновить», которую модель не вернула в ответе. */
  const missingTargets = useMemo(() => {
    if (mode !== 'enrich' || kindTargets.length === 0) return [];
    if (!response.trim() || parsed.error) return [];
    const returned = new Set(
      parsed.items.map(item => normalizeName(kind, String((item as { name?: unknown }).name ?? '')))
    );
    return kindTargets.filter(name => !returned.has(normalizeName(kind, name)));
  }, [kind, mode, kindTargets, parsed, response]);

  /* --------------------------- Действия ---------------------------- */

  const handleGenerate = async () => {
    if (!hasKey || generating) return;
    setGenerating(true);
    setError(null);
    setResponse('');
    setElapsed(0);
    const startedAt = Date.now();
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => setElapsed(Date.now() - startedAt), 250);
    try {
      const text = await generateJsonCompletion({
        systemPrompt: IMPORT_SYSTEM_PROMPT,
        userPrompt: prompt,
        agentName: IMPORT_AGENT_NAME,
      });
      setResponse(text);
    } catch (err) {
      setError(getErrorMessage(err) || 'Не удалось получить ответ от модели');
    } finally {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setGenerating(false);
    }
  };

  const handleAbort = () => {
    useApiStatsStore.getState().abortActiveRequest();
  };

  const toggleAccepted = (key: string) => {
    setAcceptedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleApply = () => {
    const acceptedItems = parsed.items.filter((_, index) =>
      acceptedKeys.has(candidates[index]?.key ?? '')
    );
    if (acceptedItems.length === 0) {
      showError('Не выбрано ни одной записи');
      return;
    }
    try {
      if (kind === 'presets') {
        const result = applyPresetsBatch(acceptedItems as never, presets);
        const parts: string[] = [];
        if (result.updated > 0) parts.push(`обновлено ${result.updated}`);
        if (result.created > 0) parts.push(`создано ${result.created}`);
        showSuccess(`Манеры: ${parts.join(', ') || 'без изменений'}`);
      } else {
        const result = applyGenresBatch(acceptedItems as never, allGenres);
        const parts: string[] = [];
        if (result.created > 0) parts.push(`создано ${result.created}`);
        if (result.enriched > 0) parts.push(`обогащено ${result.enriched}`);
        showSuccess(`Жанры: ${parts.join(', ') || 'без изменений'}`);
      }
      onOpenChange(false);
    } catch (err) {
      showError(getErrorMessage(err) || 'Не удалось применить импорт');
    }
  };

  const handleOpenWorkshop = () => {
    onOpenChange(false);
    emitWorkshop({ tab: workshopTabForImport(kind) });
  };

  /* ---------------------------- Рендер ----------------------------- */

  const canGoNext = step < 4;
  const acceptedCount = candidates.filter(item => acceptedKeys.has(item.key)).length;
  const overrideCount = candidates.filter(
    item => item.override && acceptedKeys.has(item.key)
  ).length;

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 [&>button]:shrink-0">
      <Button
        variant="ghost"
        onClick={() => (step > 1 ? setStep(step - 1) : onOpenChange(false))}
        className="rounded-xl text-xs text-muted-foreground"
      >
        {step > 1 ? 'Назад' : 'Отмена'}
      </Button>
      {canGoNext && (
        <Button onClick={() => setStep(step + 1)} className="gap-1.5 rounded-xl text-xs">
          Далее
        </Button>
      )}
      {step === 4 && (
        <Button
          onClick={handleApply}
          disabled={acceptedCount === 0}
          data-testid="library-import-apply"
          className="gap-1.5 rounded-xl text-xs"
        >
          <Check className="h-3.5 w-3.5" /> {overrideCount > 0 ? 'Применить правки' : 'Добавить выбранные'} (
          {acceptedCount})
        </Button>
      )}
    </div>
  );

  const channelRow = (
    <div className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40 sm:flex-row sm:items-center sm:justify-between">
      <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
        <Sparkles className="h-3.5 w-3.5 text-primary" /> Канал ответа
      </span>
      <SegmentedControl
        value={channel}
        onChange={handleChannelChange}
        ariaLabel="Канал ответа для импорта"
        size="sm"
        options={[
          {
            id: 'api',
            label: 'Через API',
            icon: <Sparkles className="h-3.5 w-3.5" />,
            testId: 'library-import-channel-api',
          },
          {
            id: 'external',
            label: 'Через внешний чат',
            icon: <MessageSquare className="h-3.5 w-3.5" />,
            testId: 'library-import-channel-external',
          },
        ]}
      />
    </div>
  );

  const apiStatus = hasKey ? (
    <p className="text-2xs text-zinc-600 dark:text-zinc-300">
      Провайдер: <span className="font-semibold uppercase">{activeConfig.provider}</span> · модель{' '}
      <span className="font-mono">{activeConfig.config.model}</span>
    </p>
  ) : (
    <div className="flex flex-wrap items-center gap-2 text-2xs text-warning dark:text-warning">
      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      <span>Настройте ключ API основного провайдера, иначе генерация недоступна.</span>
      <Button
        variant="outline"
        size="sm"
        data-testid="library-import-api-settings"
        onClick={emitApiSettings}
        className="h-7 gap-1.5 rounded-lg text-2xs"
      >
        <KeyRound className="h-3 w-3" /> Настроить ключ API
      </Button>
    </div>
  );

  return (
    <TooltipProvider delayDuration={150}>
      <ModalShell
        open={open}
        // Закрытие во время генерации прерывает запрос: иначе он продолжал бы
        // жечь токены в фоне, а мастер уже закрыт.
        onOpenChange={next => {
          if (!next && generating) {
            handleAbort();
            showInfo('Генерация прервана');
          }
          onOpenChange(next);
        }}
        size="3xl"
        icon={<Wand2 className="h-5 w-5" />}
        title="Импорт через ИИ"
        description="Жанры и манеры — через API или внешний чат, по одному и пачками"
        footer={footer}
        bodyClassName="space-y-5 p-6"
      >
        {/* Контекст вызова: «откуда пришли» + ссылка в нужную под-вкладку мастерской. */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
          <span
            data-testid="library-import-context"
            className="flex min-w-0 items-center gap-1.5 text-2xs font-semibold text-zinc-700 dark:text-zinc-200"
          >
            <Wand2 className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">{contextLabel}</span>
          </span>
          <button
            type="button"
            onClick={handleOpenWorkshop}
            data-testid="library-import-workshop"
            className="shrink-0 text-2xs font-semibold text-primary transition-colors hover:underline"
          >
            {workshopLabelForImport(kind)}
          </button>
        </div>

        {/* Шаги импорта — та же полоса, что у всех табов: `SegmentedControl`. */}
        <SegmentedControl
          value={STEPS[step - 1] ?? STEPS[0]}
          onChange={label => {
            const number = STEPS.indexOf(label) + 1;
            if (number > 0 && number <= step) setStep(number);
          }}
          ariaLabel="Шаги импорта"
          size="sm"
          scroll
          options={STEPS.map((label, index) => ({
            id: label,
            label,
            // Только слова: номера-«иконки» делали полосу шире подписи и не
            // несли смысла. Порядок и блокировка будущих шагов — по индексу.
            disabled: index + 1 > step,
          }))}
        />

        {/* Шаг 1. Что добавить */}
        {step === 1 && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {KIND_TILES.map(tile => {
              const Icon = tile.Icon;
              const active = kind === tile.id;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => handleKindChange(tile.id)}
                  aria-pressed={active}
                  className={cn(
                    'flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors',
                    selectableCardClass(active)
                  )}
                >
                  <span
                    className={cn(
                      'flex h-9 w-9 items-center justify-center rounded-xl',
                      active ? 'bg-primary/10 text-primary' : 'bg-zinc-100 text-muted-foreground dark:bg-zinc-800'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {tile.label}
                  </span>
                  <span className="text-2xs text-muted-foreground">{tile.hint}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Шаг 2. Как */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(
                [
                  { id: 'api' as const, label: 'Через API', hint: 'Быстро и без ручной вставки', Icon: Sparkles },
                  {
                    id: 'external' as const,
                    label: 'Через внешний чат',
                    hint: 'Без ключа API: скопировать промпт и вставить ответ',
                    Icon: MessageSquare,
                  },
                ] as const
              ).map(option => {
                const Icon = option.Icon;
                const active = channel === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleChannelChange(option.id)}
                    aria-pressed={active}
                    data-testid={`library-import-mode-${option.id}`}
                    className={cn(
                      'flex items-center gap-3 rounded-xl border p-3 text-left transition-colors',
                      selectableCardClass(active)
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-8 w-8 items-center justify-center rounded-xl',
                        active ? 'bg-primary/10 text-primary' : 'bg-zinc-100 text-muted-foreground dark:bg-zinc-800'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-50">
                        {option.label}
                      </span>
                      <span className="block text-2xs text-muted-foreground">{option.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {channel === 'api' && (
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50/60 p-3 text-2xs dark:border-zinc-800 dark:bg-zinc-900/40">
                {apiStatus}
              </div>
            )}
          </div>
        )}

        {/* Шаг 3. Параметры */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">Режим</Label>
              <SegmentedControl
                value={mode}
                onChange={setMode}
                ariaLabel="Режим импорта"
                size="sm"
                fill
                options={MODES_BY_KIND[kind].map(option => ({
                  id: option.id,
                  label: option.label,
                  testId: `library-import-set-mode-${option.id}`,
                }))}
              />
            </div>

            {mode !== 'create' && (
              <div className="space-y-1.5 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Цели ({kindTargets.length})
                  </span>
                  <span className="text-2xs text-muted-foreground">
                    Отмечено {kindTargets.length} из{' '}
                    {kind === 'genres' ? 'всех жанров' : presets.length}
                  </span>
                </div>
                <ImportTargetsList
                  items={targetItems}
                  selected={kindTargets}
                  onToggle={toggleTarget}
                  emptyText={
                    kind === 'presets'
                      ? 'Манер пока нет — сначала создайте или импортируйте манеру.'
                      : 'Записей нет — сначала создайте их.'
                  }
                  renderDetail={name => (
                    <ImportTargetDetail
                      kind={kind}
                      name={name}
                      genre={kind === 'genres' ? genreInfo(name) : undefined}
                      preset={kind === 'presets' ? presetByName.get(name) : undefined}
                    />
                  )}
                />
                <p className="text-2xs leading-snug text-muted-foreground">
                  {mode === 'enrich'
                    ? 'Отмеченные записи модель обязана вернуть с тем же названием — иначе предупреждение в предпросмотре.'
                    : 'Эти записи остаются как есть: модель придумает новых в похожей манере.'}
                </p>
              </div>
            )}

            {/* «Сколько» — узкое поле, «Тон и пожелания» — всё остальное место:
                длинный текст пожеланий читается, а число не отнимает ширину. */}
            <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[6rem_minmax(0,1fr)]">
              <div className="space-y-1">
                <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Сколько ({LIBRARY_IMPORT_MIN_COUNT}–{LIBRARY_IMPORT_MAX_COUNT})
                </Label>
                <Input
                  type="number"
                  min={LIBRARY_IMPORT_MIN_COUNT}
                  max={LIBRARY_IMPORT_MAX_COUNT}
                  value={requestedCount}
                  disabled={mode !== 'create' && kindTargets.length > 0}
                  onChange={event => {
                    setCount(normalizeImportCount(Number(event.target.value)));
                    // Ответ модели относится к прежним параметрам — не применяем его.
                    resetImportState();
                  }}
                  data-testid="library-import-count"
                  className="h-9 w-full rounded-xl text-xs"
                />
                <p className="text-2xs text-muted-foreground">
                  {LIBRARY_IMPORT_MIN_COUNT}–{LIBRARY_IMPORT_MAX_COUNT}
                </p>
              </div>
              <CounterTextarea
                label="Тон и пожелания"
                value={tone}
                onValueChange={value => {
                  setTone(value);
                  resetImportState();
                }}
                maxLength={TONE_MAX}
                rows={3}
                placeholder={LIBRARY_IMPORT_HINTS[kind].tonePlaceholder}
                hint={LIBRARY_IMPORT_HINTS[kind].toneHint}
                testId="library-import-tone"
              />
            </div>

            {kind === 'presets' && (
              <div className="space-y-1">
                <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Названия / темы пресетов (необязательно, через запятую)
                </Label>
                <Input
                  value={styleThemes}
                  onChange={event => {
                    setStyleThemes(event.target.value);
                    resetImportState();
                  }}
                  placeholder="Сухой нуар, Северная сага"
                  className="h-9 rounded-xl text-xs"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                Жанровые ориентиры
              </Label>
              <GenrePicker
                selectedGenres={genres}
                onToggle={genre => {
                  setGenres(prev =>
                    prev.includes(genre) ? prev.filter(item => item !== genre) : [...prev, genre]
                  );
                  resetImportState();
                }}
                allGenres={allGenres}
                popularGenres={popularGenres}
              />
            </div>
          </div>
        )}

        {/* Шаг 4. Промпт → Ответ → Применение */}
        {step === 4 && (
          <div className="space-y-4">
            {channelRow}

            {channel === 'api' && !hasKey && (
              <div className="rounded-2xl border border-warning/25 bg-warning/10 p-3 dark:border-warning/30 dark:bg-warning/15">
                {apiStatus}
              </div>
            )}

            {targetsMissing && (
              <p className="text-2xs text-warning" data-testid="library-import-no-targets">
                Выберите хотя бы одну запись для обновления — иначе создавать нечего.
              </p>
            )}

            <section className="space-y-2">
              <ChatPromptBlock
                prompt={channel === 'api' ? prompt : externalPrompt}
                label="Промпт"
                tokens={channel === 'external' ? tokens : null}
                testId="library-import-prompt-block"
                promptTestId="library-import-prompt"
                copyTestId="library-import-copy"
                actions={
                  <>
                    {channel === 'external' && (
                      <>
                        <div className="w-[180px]" data-testid="library-import-chat">
                          <ExternalChatSelect
                            value={chatId}
                            onValueChange={setChatId}
                            title="Чат для импорта"
                          />
                        </div>
                        {isChatLink(selectedChat) && (
                          <Button
                            variant="outline"
                            size="sm"
                            asChild
                            className="h-8 gap-1.5 rounded-xl text-xs"
                          >
                            <a href={selectedChat.url} target="_blank" rel="noreferrer">
                              Открыть
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        )}
                      </>
                    )}
                    {channel === 'api' && (
                      <>
                        <Button
                          size="sm"
                          onClick={handleGenerate}
                          disabled={generating || !hasKey || targetsMissing}
                          data-testid="library-import-generate"
                          className="h-8 gap-1.5 rounded-xl bg-primary text-2xs text-primary-foreground hover:bg-primary/90"
                        >
                          {generating ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          {generating
                            ? `Генерирую… ${Math.round(elapsed / 1000)} с`
                            : 'Сгенерировать'}
                        </Button>
                        {generating && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={handleAbort}
                            data-testid="library-import-abort"
                            className="h-8 gap-1.5 rounded-xl text-2xs text-danger hover:text-danger"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Прервать
                          </Button>
                        )}
                      </>
                    )}
                  </>
                }
              />
              {channel === 'api' && (
                <p className="text-2xs text-muted-foreground">
                  Обёртка «Промпт-мастерской» не нужна: у API есть раздельные system и user.
                </p>
              )}
            </section>

            <section className="space-y-2 border-t border-zinc-200/80 pt-4 dark:border-zinc-800">
              <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                <Sparkles className="h-3.5 w-3.5 text-primary" /> Ответ модели
                <span className="font-mono text-2xs text-muted-foreground">{response.length} симв.</span>
              </span>
              <Textarea
                value={response}
                onChange={event => setResponse(event.target.value)}
                rows={6}
                placeholder={
                  channel === 'api'
                    ? 'Нажмите «Сгенерировать» — ответ появится здесь'
                    : 'Вставьте JSON-массив из чата'
                }
                data-testid="library-import-response"
                className="resize-y rounded-2xl font-mono text-2xs leading-relaxed"
              />
            </section>

            {error && (
              <div className="flex items-start gap-2 rounded-2xl border border-danger/25 bg-danger/10 p-3 text-2xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {parsed.error && (
              <div className="flex items-start gap-2 rounded-2xl border border-danger/25 bg-danger/10 p-3 text-2xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>Не удалось разобрать ответ: {parsed.error}</span>
              </div>
            )}

            {missingTargets.length > 0 && (
              <div
                data-testid="library-import-missing-targets"
                className="flex items-start gap-2 rounded-2xl border border-warning/25 bg-warning/10 p-3 text-2xs text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  В ответе нет цели обновления: {missingTargets.map(name => `«${name}»`).join(', ')}.
                  Ничего не обновится — попросите модель вернуть те же названия.
                </span>
              </div>
            )}

            {parsed.rejected.length > 0 && (
              <div className="space-y-1 rounded-2xl border border-warning/25 bg-warning/10 p-3 text-2xs text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
                <span className="font-semibold">
                  Отклонено {parsed.rejected.length} записей:
                </span>
                <ul className="space-y-0.5">
                  {parsed.rejected.map(item => (
                    <li key={item.index}>
                      #{item.index + 1}
                      {item.name ? ` «${item.name}»` : ''} — {item.error}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {response.trim() && !parsed.error && (
              <section className="space-y-2 border-t border-zinc-200/80 pt-4 dark:border-zinc-800">
                <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Предпросмотр
                </span>
                <ImportPreviewList
                  candidates={candidates}
                  acceptedKeys={acceptedKeys}
                  onToggle={toggleAccepted}
                  onSetAll={accepted =>
                    setAcceptedKeys(accepted ? new Set(candidates.map(item => item.key)) : new Set())
                  }
                />
              </section>
            )}
          </div>
        )}
      </ModalShell>
    </TooltipProvider>
  );
};

