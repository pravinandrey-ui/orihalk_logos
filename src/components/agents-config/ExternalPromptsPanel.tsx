import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useBookStore } from '../../stores/useBookStore';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import {
  BRIEF_IDEA_PROMPT_PLACEHOLDERS,
  DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE,
  DEFAULT_CUSTOM_STYLE_PROMPT_TEMPLATE,
  DEFAULT_EXTERNAL_PROMPT_TEMPLATE,
  DEFAULT_GENRE_PROMPT_TEMPLATE,
  EXTERNAL_PROMPT_PLACEHOLDERS,
  EXTERNAL_PROMPT_PRESETS,
  GENRE_PROMPT_PLACEHOLDERS,
  STYLE_PROMPT_PLACEHOLDERS,
  buildBriefIdeaPrompt,
  buildCustomStylePrompt,
  buildExternalPrompt,
  buildGenresPrompt,
  findUnknownPlaceholders,
  validateExternalPromptTemplate,
  validatePromptTemplate,
} from '../../utils/externalPrompt';
import { getExternalChat } from '../../data/externalChats';
import { buildExternalStagePrompt } from '../../agents/runner';
import type { PipelineStage } from '../../types/pipeline';
import { Badge } from '../ui/badge';
import { Label } from '../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { BriefFormatHint } from '../workspace/BriefFormatHint';
import { ChatPicker } from './ChatPicker';
import { promptTargetKey } from './chatPickerTargets';
import type { PromptTarget, PromptWorkshopRequest, WorkshopTab } from '../../types/promptWorkshop';
import { auditPrompts, type PromptSystemSource } from '../../utils/promptAudit';
import { PromptAuditBanner } from '../prompt/PromptAuditBanner';
import { PromptTemplateEditor } from './PromptTemplateEditor';
import { ParseSandbox } from './ParseSandbox';
import { ExternalStagesUsage } from './ExternalStagesUsage';
import { showSuccess } from '../../utils/toast';
import { SegmentedControl } from '../ui/segmented-control';
import {
  ArrowDown,
  Braces,
  Eye,
  FileText,
  FlaskConical,
  HelpCircle,
  MessageSquare,
  PenLine,
  Sparkles,
  Tags,
} from 'lucide-react';
import { SubTabHeader } from './SubTabHeader';
import { DETAILS_TAB_LABELS, WORKSHOP_TAB_LABELS } from '../../data/detailsTabs';

const PREVIEW_LIMIT = 500;

/** Сегментированные под-вкладки «Промпт-мастерской» (порядок совпадает с UI). */
const WORKSHOP_TABS: Array<{ id: WorkshopTab; label: string; icon: React.ReactNode }> = [
  { id: 'wrapper', label: WORKSHOP_TAB_LABELS.wrapper, icon: <Braces className="h-3.5 w-3.5" /> },
  { id: 'brief', label: WORKSHOP_TAB_LABELS.brief, icon: <FileText className="h-3.5 w-3.5" /> },
  { id: 'style', label: WORKSHOP_TAB_LABELS.style, icon: <PenLine className="h-3.5 w-3.5" /> },
  { id: 'genre', label: WORKSHOP_TAB_LABELS.genre, icon: <Tags className="h-3.5 w-3.5" /> },
  {
    id: 'sandbox',
    label: WORKSHOP_TAB_LABELS.sandbox,
    icon: <FlaskConical className="h-3.5 w-3.5" />,
  },
  { id: 'how', label: WORKSHOP_TAB_LABELS.how, icon: <HelpCircle className="h-3.5 w-3.5" /> },
];

/** Воронка «как это работает»: путь промпта от приложения к чату и обратно. */
const FUNNEL_STEPS: Array<{ title: string; text: string }> = [
  {
    title: 'Выберите чат',
    text: 'В селекте «Шаблон для» — внешний чат, которому доверяете этап.',
  },
  {
    title: 'Скопируйте промпт этапа',
    text: 'В рабочей зоне кнопка «Внешний чат» даёт готовый промпт текущего этапа.',
  },
  {
    title: 'Вставьте в чат',
    text: 'Чат отвечает обычным текстом — у него нет раздельных ролей system и user.',
  },
  {
    title: 'Верните ответ',
    text: 'Вставьте ответ в приложение в диалоге того же этапа — он ляжет в книгу.',
  },
];

const NOTES: Array<{ title: string; text: string }> = [
  {
    title: 'Зачем нужна обёртка',
    text: 'У внешних чатов нет раздельных ролей system/user, поэтому системная инструкция агента и задача этапа склеиваются в один текст по шаблону с плейсхолдерами.',
  },
  {
    title: 'Что такое плейсхолдеры',
    text: '{{system}} — системный промпт агента, {{user}} — задача этапа, {{agentName}} — имя агента, {{chatName}} — выбранный чат. Вставляются кнопками под редактором.',
  },
  {
    title: 'Приоритет шаблонов',
    text: 'Сначала берётся шаблон конкретного агента, затем конкретного чата, затем глобальный, и только потом встроенный default.',
  },
  {
    // Заголовок не считает шаблоны: под-вкладок семь, и число в тексте
    // расходилось с тем, что видно под рукой.
    title: 'Что редактируется в мастерской',
    text: 'Обёртка этапа склеивает system+user для внешнего чата; «Промпт идей» просит замысел книги; «Промпт стиля» — структурный профиль стиля; «Промпт жанров» — пачка записей для мастера импорта Библиотеки. Пустой шаблон всегда откатывается к встроенному: контракты разбора не ломаются.',
  },
];

/** Компактный блок «Как это работает». */
const HowItWorks: React.FC = () => (
  <div className="space-y-4 rounded-2xl border border-zinc-200 border-l-4 border-l-primary bg-zinc-50 p-5 dark:border-zinc-800 dark:border-l-primary dark:bg-zinc-800/40">
    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
      <HelpCircle className="h-3.5 w-3.5 text-primary" />
      Как это работает
    </div>

    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {FUNNEL_STEPS.map((step, index) => (
        <li
          key={step.title}
          className="rounded-2xl border border-zinc-200/80 bg-white/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-2xs font-bold text-primary-foreground">
            {index + 1}
          </span>
          <span className="mt-1.5 block text-2xs font-semibold text-zinc-800 dark:text-zinc-100">
            {step.title}
          </span>
          <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
            {step.text}
          </span>
        </li>
      ))}
    </ol>

    <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-primary">
      <ArrowDown className="h-3.5 w-3.5" />
      Что стоит знать
    </div>

    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {NOTES.map(note => (
        <div
          key={note.title}
          className="rounded-2xl border border-zinc-200/80 bg-white/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
        >
          <span className="block text-2xs font-semibold text-zinc-800 dark:text-zinc-100">
            {note.title}
          </span>
          <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
            {note.text}
          </span>
        </div>
      ))}
    </div>
  </div>
);

/** Демо-контекст, когда книга не открыта. */
const DEMO_BRIEF_CONTEXT = {
  title: 'Ночной маяк',
  genre: 'Мистика, триллер',
  synopsis: 'Смотритель маяка находит дневник, предсказывающий шторма, и понимает, что писал его он сам.',
  tone: 'Тревожно, кинематографично',
};

const DEMO_STYLE_CONTEXT = {
  name: 'Северный нуар',
  genres: ['Детектив', 'Нуар'],
  tone: 'Холодная ирония, короткие рубленые фразы',
};

/** Демо-контекст промпта жанров: обогащение двух существующих жанров. */
const DEMO_GENRE_CONTEXT = {
  count: 3,
  existing: [
    { name: 'Нуар', description: 'Мрачный криминальный сюжет с обречённым героем.' },
    { name: 'Магический реализм' },
  ],
  tone: 'Сухо и конкретно',
};

/**
 * «Промпт-мастерская» — хаб внешних промптов: обёртка этапа (с пресетами,
 * диффом и переопределениями по чату и агенту), редактируемые шаблоны промпта
 * идей и промпта стиля, проверка разбора и справка. Обёртку собирает тот же
 * `buildExternalPrompt`, что и боевые точки (`runner.runStage` и диалог
 * внешнего этапа), поэтому превью всегда совпадает с реальным промптом.
 */
export const ExternalPromptsPanel: React.FC<{
  /**
   * Deep-link из другого места приложения: под-вкладка и (для «Обёртки этапа»)
   * предвыбранная цель. Приходит командой `open-agent-tab.workshop`.
   */
  request?: PromptWorkshopRequest | null;
  /** Запрос применён: вызывающая сторона сбрасывает его, чтобы он не «залипал». */
  onRequestApplied?: () => void;
}> = ({ request, onRequestApplied }) => {
  const templates = useSettingsStore(s => s.externalPromptTemplate);
  const setExternalPromptGlobal = useSettingsStore(s => s.setExternalPromptGlobal);
  const setExternalPromptForChat = useSettingsStore(s => s.setExternalPromptForChat);
  const resetExternalPromptForChat = useSettingsStore(s => s.resetExternalPromptForChat);
  const setExternalPromptForAgent = useSettingsStore(s => s.setExternalPromptForAgent);
  const resetExternalPromptForAgent = useSettingsStore(s => s.resetExternalPromptForAgent);
  const briefSaved = useSettingsStore(s => s.briefPromptTemplate);
  const setBriefPromptTemplate = useSettingsStore(s => s.setBriefPromptTemplate);
  const resetBriefPromptTemplate = useSettingsStore(s => s.resetBriefPromptTemplate);
  const styleSaved = useSettingsStore(s => s.stylePromptTemplate);
  const setStylePromptTemplate = useSettingsStore(s => s.setStylePromptTemplate);
  const resetStylePromptTemplate = useSettingsStore(s => s.resetStylePromptTemplate);
  const genreSaved = useSettingsStore(s => s.genrePromptTemplate);
  const setGenrePromptTemplate = useSettingsStore(s => s.setGenrePromptTemplate);
  const resetGenrePromptTemplate = useSettingsStore(s => s.resetGenrePromptTemplate);

  const currentBook = useBookStore(s => s.currentBook);
  const configs = useAgentConfigs();

  const [tab, setTab] = useState<WorkshopTab>(request?.tab ?? 'wrapper');

  /* ------------------------- Обёртка этапа ------------------------- */

  const [target, setTarget] = useState<PromptTarget>(request?.target ?? { kind: 'global' });

  // Переход из диалога этапа/пайплайнов/мастера импорта: открываем нужную
  // под-вкладку и цель. Запрос — новый объект на каждый переход, поэтому
  // повторный переход на ту же вкладку тоже срабатывает.
  const onRequestAppliedRef = useRef(onRequestApplied);
  onRequestAppliedRef.current = onRequestApplied;
  useEffect(() => {
    if (!request) return;
    setTab(request.tab);
    if (request.target) setTarget(request.target);
    onRequestAppliedRef.current?.();
    // Обработчик читается через ref: применяем именно новый запрос, не
    // перезапуская эффект из-за новой identity колбэка.
  }, [request]);
  // Черновики живут пер-цель: переключение «Шаблон для» не теряет правку.
  const [wrapperDrafts, setWrapperDrafts] = useState<Record<string, string>>({});
  const targetKey = promptTargetKey(target);

  const resolvedForTarget =
    target.kind === 'global'
      ? templates.global
      : target.kind === 'chat'
        ? templates.perChat[target.chatId] || templates.global
        : templates.perAgent[target.agentId] || templates.global;
  const wrapperDraft = wrapperDrafts[targetKey] ?? resolvedForTarget;
  const wrapperIsDirty = wrapperDraft !== resolvedForTarget;

  const clearWrapperDraft = (key: string) =>
    setWrapperDrafts(prev => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

  const wrapperValidation = validateExternalPromptTemplate(wrapperDraft);
  const wrapperUnknown = useMemo(() => findUnknownPlaceholders(wrapperDraft), [wrapperDraft]);

  // Свои агенты идут после встроенных; служебные не выбираются.
  const agentOptions = useMemo(
    () =>
      Object.values(configs)
        .filter(a => !a.meta)
        .sort((a, b) => (a.builtIn ? 0 : 1) - (b.builtIn ? 0 : 1))
        .map(a => ({ id: a.id, name: a.name, builtIn: a.builtIn === true })),
    [configs]
  );

  const targetLabel = useMemo(() => {
    if (target.kind === 'global') return 'Глобальный шаблон (для всех чатов)';
    if (target.kind === 'chat') return getExternalChat(target.chatId).name;
    return agentOptions.find(a => a.id === target.agentId)?.name ?? target.agentId;
  }, [target, agentOptions]);

  const handleWrapperSave = () => {
    const value = wrapperDraft.trim();
    if (!validateExternalPromptTemplate(value).ok) return;
    if (target.kind === 'global') setExternalPromptGlobal(value);
    else if (target.kind === 'chat') setExternalPromptForChat(target.chatId, value);
    else setExternalPromptForAgent(target.agentId, value);
    clearWrapperDraft(targetKey);
    showSuccess('Шаблон сохранён');
  };

  const handleResetToGlobal = () => {
    if (target.kind === 'chat') resetExternalPromptForChat(target.chatId);
    else if (target.kind === 'agent') resetExternalPromptForAgent(target.agentId);
    else return;
    clearWrapperDraft(targetKey);
    showSuccess('Снова используется глобальный шаблон');
  };

  const handleResetToDefault = () => {
    if (target.kind === 'global') setExternalPromptGlobal(DEFAULT_EXTERNAL_PROMPT_TEMPLATE);
    else if (target.kind === 'chat') {
      setExternalPromptForChat(target.chatId, DEFAULT_EXTERNAL_PROMPT_TEMPLATE);
    } else {
      setExternalPromptForAgent(target.agentId, DEFAULT_EXTERNAL_PROMPT_TEMPLATE);
    }
    clearWrapperDraft(targetKey);
    showSuccess('Шаблон сброшен к стандартному');
  };

  /* --------------------------- Превью ------------------------------ */

  const [previewAgentId, setPreviewAgentId] = useState<string>('writer');
  const effectivePreviewAgentId =
    agentOptions.find(a => a.id === previewAgentId)?.id ?? agentOptions[0]?.id ?? 'writer';

  const sample = useMemo(() => {
    const stage: PipelineStage = {
      id: 'preview',
      agentId: effectivePreviewAgentId,
      kind: 'prose',
      label: 'Превью',
      icon: 'pen',
      enabled: true,
    };
    if (currentBook) {
      const prompt = buildExternalStagePrompt(
        currentBook,
        stage,
        currentBook.chapters[0]?.number ?? 1
      );
      return {
        system: prompt.systemPrompt,
        user: prompt.userPrompt,
        agentName: prompt.agentName,
        responseFormat: prompt.responseFormat,
        real: true,
      };
    }
    return {
      system: 'Ты — виртуозный писатель-прозаик… (системный промпт агента)',
      user: '[ПЛАН ГЛАВЫ]\n…контекст книги и задание…',
      agentName: 'Мастер прозы',
      responseFormat: 'text' as const,
      real: false,
    };
  }, [currentBook, effectivePreviewAgentId]);

  const preview = useMemo(() => {
    const expanded = buildExternalPrompt(sample.system, sample.user, {
      template: wrapperValidation.ok ? wrapperDraft : undefined,
      agentName: sample.agentName,
      // Имя чата, а не id: ровно так же его подставляет боевой путь (runStage).
      chatName: target.kind === 'chat' ? getExternalChat(target.chatId).name : undefined,
    });
    return expanded.length > PREVIEW_LIMIT ? `${expanded.slice(0, PREVIEW_LIMIT)}…` : expanded;
  }, [wrapperDraft, sample, wrapperValidation.ok, target]);

  // Аудит превью: расхождение объёма и подписи интерфейса видны до копирования.
  const previewSystemSource: PromptSystemSource = useMemo(() => {
    const override = currentBook?.pipeline?.stages.find(
      stage => stage.agentId === effectivePreviewAgentId
    )?.systemPromptOverride;
    if (override) return 'override';
    const agent = agentOptions.find(item => item.id === effectivePreviewAgentId);
    if (agent && agent.builtIn === false) return 'custom-agent';
    return 'agent-default';
  }, [currentBook, effectivePreviewAgentId, agentOptions]);

  const previewAudit = useMemo(
    () =>
      auditPrompts({
        system: sample.system,
        user: sample.user,
        book: currentBook,
        systemSource: previewSystemSource,
      }),
    [sample.system, sample.user, currentBook, previewSystemSource]
  );

  /* ------------------------- Промпт идей --------------------------- */

  const [briefDraft, setBriefDraft] = useState<string | null>(null);
  const briefValue = briefDraft ?? briefSaved ?? DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE;
  const briefIsDirty = briefValue !== (briefSaved ?? DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE);
  const briefValidation = validatePromptTemplate(briefValue);
  const briefUnknown = useMemo(
    () => findUnknownPlaceholders(briefValue, BRIEF_IDEA_PROMPT_PLACEHOLDERS.map(p => p.token)),
    [briefValue]
  );

  const briefSample = useMemo(
    () =>
      currentBook
        ? {
            title: currentBook.title,
            genre: currentBook.genre,
            synopsis: currentBook.synopsis,
            tone: currentBook.styleConfig?.customToneInstructions,
          }
        : DEMO_BRIEF_CONTEXT,
    [currentBook]
  );
  const briefPreview = useMemo(
    () => buildBriefIdeaPrompt(briefSample, briefValue),
    [briefSample, briefValue]
  );

  const handleBriefSave = () => {
    if (!briefValidation.ok) return;
    setBriefPromptTemplate(briefValue.trim());
    setBriefDraft(null);
    showSuccess('Шаблон промпта идей сохранён');
  };

  /* -------------------------- Промпт стиля -------------------------- */

  const [styleDraft, setStyleDraft] = useState<string | null>(null);
  const styleValue = styleDraft ?? styleSaved ?? DEFAULT_CUSTOM_STYLE_PROMPT_TEMPLATE;
  const styleIsDirty = styleValue !== (styleSaved ?? DEFAULT_CUSTOM_STYLE_PROMPT_TEMPLATE);
  const styleValidation = validatePromptTemplate(styleValue);
  const styleUnknown = useMemo(
    () => findUnknownPlaceholders(styleValue, STYLE_PROMPT_PLACEHOLDERS.map(p => p.token)),
    [styleValue]
  );

  const styleSample = useMemo(
    () =>
      currentBook
        ? {
            name: currentBook.styleConfig?.selectedGenres?.[0] || currentBook.title,
            genres: currentBook.styleConfig?.selectedGenres ?? [],
            tone: currentBook.styleConfig?.customToneInstructions,
          }
        : DEMO_STYLE_CONTEXT,
    [currentBook]
  );
  const stylePreview = useMemo(
    () => buildCustomStylePrompt(styleSample, styleValue),
    [styleSample, styleValue]
  );

  const handleStyleSave = () => {
    if (!styleValidation.ok) return;
    setStylePromptTemplate(styleValue.trim());
    setStyleDraft(null);
    showSuccess('Шаблон промпта стиля сохранён');
  };

  /* -------------------------- Промпт жанров ------------------------- */

  const [genreDraft, setGenreDraft] = useState<string | null>(null);
  const genreValue = genreDraft ?? genreSaved ?? DEFAULT_GENRE_PROMPT_TEMPLATE;
  const genreIsDirty = genreValue !== (genreSaved ?? DEFAULT_GENRE_PROMPT_TEMPLATE);
  const genreValidation = validatePromptTemplate(genreValue);
  const genreUnknown = useMemo(
    () => findUnknownPlaceholders(genreValue, GENRE_PROMPT_PLACEHOLDERS.map(p => p.token)),
    [genreValue]
  );
  const genrePreview = useMemo(
    () => buildGenresPrompt(DEMO_GENRE_CONTEXT, genreValue),
    [genreValue]
  );

  const handleGenreSave = () => {
    if (!genreValidation.ok) return;
    setGenrePromptTemplate(genreValue.trim());
    setGenreDraft(null);
    showSuccess('Шаблон промпта жанров сохранён');
  };

  return (
    <div className="space-y-5">
      {/* Имя под-вкладки печатает `SegmentedControl` ниже: шапка несёт только
          пояснение, поэтому её можно не повторять в трёх под-вкладках по-своему. */}
      <SubTabHeader
        icon={MessageSquare}
        title={DETAILS_TAB_LABELS.external}
        hint="Обёртка этапа, промпты идей, стиля и жанров, проверка разбора и справка — всё во внешнем контуре"
        testId="prompt-workshop-header"
      />

      {/* Сегментированные под-вкладки */}
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={WORKSHOP_TABS}
        ariaLabel="Под-вкладки «Промпт-мастерской»"
        size="sm"
        scroll
      />

      {tab === 'wrapper' && (
        <>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Редактор обёртки */}
            <div className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 lg:col-span-8">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Шаблон для
                </Label>
                <ChatPicker
                  value={target}
                  onChange={setTarget}
                  agents={agentOptions}
                  label={targetLabel}
                />
                <p className="text-2xs leading-snug text-muted-foreground">
                  Приоритет: агент → чат → глобальный → default.
                </p>
              </div>

              <PromptTemplateEditor
                value={wrapperDraft}
                onChange={value => setWrapperDrafts(prev => ({ ...prev, [targetKey]: value }))}
                placeholders={EXTERNAL_PROMPT_PLACEHOLDERS}
                validation={wrapperValidation}
                unknownPlaceholders={wrapperUnknown}
                isDirty={wrapperIsDirty}
                onSave={handleWrapperSave}
                onResetToGlobal={target.kind === 'global' ? undefined : handleResetToGlobal}
                onResetToDefault={handleResetToDefault}
                defaultTemplate={DEFAULT_EXTERNAL_PROMPT_TEMPLATE}
                presets={EXTERNAL_PROMPT_PRESETS}
                volumePlaceholders
                label="Шаблон (обязателен плейсхолдер {{user}})"
                textareaTestId="external-template-textarea"
                diffTestId="external-template-diff"
              />
            </div>

            {/* Превью */}
            <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-5 dark:border-zinc-800 dark:bg-zinc-900/40 lg:col-span-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  <Eye className="h-3.5 w-3.5 text-primary" /> Превью
                </span>
                {sample.responseFormat === 'json' && (
                  <Badge variant="secondary" className="rounded-lg text-2xs">
                    JSON-ответ
                  </Badge>
                )}
              </div>

              <div className="space-y-1">
                <Label className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Агент
                </Label>
                <Select value={effectivePreviewAgentId} onValueChange={setPreviewAgentId}>
                  <SelectTrigger
                    data-testid="external-preview-agent"
                    className="h-8 rounded-xl text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-72 rounded-xl">
                    {agentOptions.map(agent => (
                      <SelectItem key={agent.id} value={agent.id} className="text-xs">
                        {agent.name}
                        {agent.builtIn ? '' : ' (свой)'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <p className="text-2xs leading-snug text-muted-foreground">
                {sample.real
                  ? `Развёрнуто на книге «${currentBook?.title}» и агенте «${sample.agentName}».`
                  : 'Книга не открыта — показана демо-заготовка.'}
              </p>

              <pre
                data-testid="external-template-preview"
                className="max-h-[360px] overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-white p-3 font-mono text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300"
              >
                {preview}
              </pre>
              <p className="flex items-start gap-1.5 text-2xs leading-snug text-muted-foreground">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                Изменения шаблона сразу влияют на новый промпт в диалоге внешнего этапа.
              </p>

              <PromptAuditBanner
                issues={previewAudit}
                systemSource={previewSystemSource}
                title="Аудит превью"
              />
            </div>
          </div>

          <ExternalStagesUsage />
        </>
      )}

      {tab === 'brief' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 lg:col-span-8">
            <p className="text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
              Этот промпт мастер настройки копирует в чат на шаге «Идея»: чат возвращает замысел книги,
              приложение разбирает его по меткам ниже.
            </p>
            <PromptTemplateEditor
              value={briefValue}
              onChange={setBriefDraft}
              placeholders={BRIEF_IDEA_PROMPT_PLACEHOLDERS}
              validation={briefValidation}
              unknownPlaceholders={briefUnknown}
              isDirty={briefIsDirty}
              onSave={handleBriefSave}
              onResetToDefault={() => {
                resetBriefPromptTemplate();
                setBriefDraft(null);
                showSuccess('Шаблон сброшен к стандартному');
              }}
              defaultTemplate={DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE}
              label="Шаблон промпта идей"
              textareaTestId="brief-template-textarea"
              warningTestId="brief-unknown-placeholders-warning"
              diffTestId="brief-template-diff"
            />
            <BriefFormatHint title="Структура ответа для замысла" />
          </div>

          <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-5 dark:border-zinc-800 dark:bg-zinc-900/40 lg:col-span-4">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              <Eye className="h-3.5 w-3.5 text-primary" /> Превью
            </span>
            <p className="text-2xs leading-snug text-muted-foreground">
              {currentBook
                ? `Развёрнуто на книге «${currentBook.title}».`
                : 'Книга не открыта — показан демо-пример.'}
            </p>
            <pre
              data-testid="brief-template-preview"
              className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-white p-3 font-mono text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300"
            >
              {briefPreview}
            </pre>
          </div>
        </div>
      )}

      {tab === 'style' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 lg:col-span-8">
            <p className="text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
              Промпт мастера «Свой стиль через внешний чат»: чат возвращает профиль стиля по
              формату, приложение проверяет ответ и сохраняет стиль в вашей Библиотеке. Пустой
              шаблон откатывается к встроенному — формат профиля не ломается.
            </p>
            <PromptTemplateEditor
              value={styleValue}
              onChange={setStyleDraft}
              placeholders={STYLE_PROMPT_PLACEHOLDERS}
              validation={styleValidation}
              unknownPlaceholders={styleUnknown}
              isDirty={styleIsDirty}
              onSave={handleStyleSave}
              onResetToDefault={() => {
                resetStylePromptTemplate();
                setStyleDraft(null);
                showSuccess('Шаблон сброшен к стандартному');
              }}
              defaultTemplate={DEFAULT_CUSTOM_STYLE_PROMPT_TEMPLATE}
              label="Шаблон промпта стиля"
              textareaTestId="style-template-textarea"
              warningTestId="style-unknown-placeholders-warning"
              diffTestId="style-template-diff"
            />
          </div>

          <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-5 dark:border-zinc-800 dark:bg-zinc-900/40 lg:col-span-4">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              <Eye className="h-3.5 w-3.5 text-primary" /> Превью
            </span>
            <p className="text-2xs leading-snug text-muted-foreground">
              {currentBook
                ? `Развёрнуто на жанрах книги «${currentBook.title}».`
                : 'Книга не открыта — показан демо-пример.'}
            </p>
            <pre
              data-testid="style-template-preview"
              className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-white p-3 font-mono text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300"
            >
              {stylePreview}
            </pre>
          </div>
        </div>
      )}

      {tab === 'genre' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 lg:col-span-8">
            <p className="text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
              Промпт режима «Жанры» в мастере импорта: создание новых записей и обогащение
              существующих. В режиме обогащения в <code className="font-mono">{'{{existingGenres}}'}</code>{' '}
              подставляется блок «жанр: текущее описание», поэтому ответ дополняет уже известные
              жанры, а не придумывает их заново.
            </p>
            <PromptTemplateEditor
              value={genreValue}
              onChange={setGenreDraft}
              placeholders={GENRE_PROMPT_PLACEHOLDERS}
              validation={genreValidation}
              unknownPlaceholders={genreUnknown}
              isDirty={genreIsDirty}
              onSave={handleGenreSave}
              onResetToDefault={() => {
                resetGenrePromptTemplate();
                setGenreDraft(null);
                showSuccess('Шаблон сброшен к стандартному');
              }}
              defaultTemplate={DEFAULT_GENRE_PROMPT_TEMPLATE}
              label="Шаблон промпта жанров"
              textareaTestId="genre-template-textarea"
              warningTestId="genre-unknown-placeholders-warning"
              diffTestId="genre-template-diff"
            />
          </div>

          <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-5 dark:border-zinc-800 dark:bg-zinc-900/40 lg:col-span-4">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              <Eye className="h-3.5 w-3.5 text-primary" /> Превью
            </span>
            <p className="text-2xs leading-snug text-muted-foreground">
              Демо-пример обогащения: оба существующих жанра подставлены в блок задания.
            </p>
            <pre
              data-testid="genre-template-preview"
              className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-white p-3 font-mono text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300"
            >
              {genrePreview}
            </pre>
          </div>
        </div>
      )}

      {tab === 'sandbox' && <ParseSandbox />}

      {tab === 'how' && <HowItWorks />}
    </div>
  );
};
