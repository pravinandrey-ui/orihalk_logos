import {
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type FC,
  type SetStateAction,
} from 'react';
import { ListChecks, Rocket, Sparkles, Wand2 } from 'lucide-react';
import { Note, NoteList } from '../../ui/note';
import { selectableCardClass } from '../../ui/selection';
import { BookForm, BookKind, GenerationStepId } from '../../../types/book';
import { LLMProvider } from '../../../types/api';
import {
  BRIEF_COMPONENT_LABELS,
  CreativeBrief,
  countRecognizedComponents,
  missingBriefComponents,
  parseCreativeBrief,
} from '../../../types/creativeBrief';
import { PROVIDER_LABELS } from '../setupWizardConfig';
import { STEP_LABELS } from '../../../data/generationSteps';
import { countLabel } from '../../../utils/pluralize';
import { ExternalChatAssist } from '../ExternalChatAssist';
import { BriefSeedPanel } from '../../workspace/BriefSeedPanel';
import { BriefSourcePanel, type BriefSource } from './BriefSourcePanel';
import { BriefHealthCard } from '../../workspace/BriefHealthCard';
import { BriefDoctorDialog } from '../../workspace/BriefDoctorDialog';
import { buildBriefSeed } from '../../../utils/briefSeed';
import { applyBriefDoctorAnswers, buildBriefDoctor } from '../../../utils/briefDoctor';
import type { BriefDoctorGap } from '../../../utils/briefDoctor';
import { CheckboxRow } from './CheckboxRow';
import { WizardAdapterOption, type WizardAdapterOptionProps } from './WizardAdapterOption';
import {
  WizardStructureOption,
  type WizardStructureOptionProps,
} from './WizardStructureOption';
import { WizardTile, WizardTileGrid } from './WizardTile';
import { WizardSection } from './WizardSection';
import { WizardBookPreview } from './WizardBookPreview';
import { WizardCreateProgress } from './WizardCreateProgress';
import type { PromptSetId } from '../../../agents/prompts/sets/types';
import type { ChapterTokenEstimate } from '../../../utils/tokenEstimate';
import type { Book } from '../../../types/book';
import type { BriefSeed } from '../../../utils/briefSeed';
import { resolveStructureFact, type StructureFact } from './buildWizardStructure';

interface WizardStepLaunchProps {
  externalPrompt: string;
  briefRaw: string;
  setBriefRaw: Dispatch<SetStateAction<string>>;
  setCreativeBrief: Dispatch<SetStateAction<CreativeBrief | null>>;
  /** Источник проработки замысла: модель через API или внешний чат. */
  briefSource: BriefSource;
  onBriefSourceChange: (source: BriefSource) => void;
  /** Идёт запрос к модели «Проработчик замысла». */
  briefLoading: boolean;
  /** Инлайн-ошибка запроса (уже отправлена в журнал через `reportError`). */
  briefError: string | null;
  /** Проработать замысел через API по текущим настройкам провайдера. */
  onDevelopBrief: () => void;
  /** Уточнить вопросы доктора моделью (Q14c); нет — только детерминированный проход. */
  onGrillWithAi?: () => Promise<BriefDoctorGap[]>;
  grillLoading?: boolean;
  grillError?: string | null;
  /** Промпт «Следователя» для внешнего чата. */
  grillChatPrompt?: string;
  /** Разбор ответа внешнего чата в вопросы по ключам брифа; `null` — не распознан. */
  onParseGrillChat?: (raw: string) => BriefDoctorGap[] | null;
  /** Замысел пришёл из «Придумать с ИИ»: блок проработки свёрнут в строку. */
  briefFromIdea: boolean;
  onBriefFromIdeaChange: (value: boolean) => void;
  /** Уточнять структуру из брифа через ИИ («Сеятель») при создании книги. */
  refineSeedWithAi: boolean;
  setRefineSeedWithAi: Dispatch<SetStateAction<boolean>>;
  outlineMode: 'agent' | 'manual';
  startNow: boolean;
  setStartNow: Dispatch<SetStateAction<boolean>>;
  /** Мета-агент адаптирует промпты под книгу до первой генерации. */
  adaptPrompts: boolean;
  setAdaptPrompts: Dispatch<SetStateAction<boolean>>;
  isAdapting: boolean;
  adaptationMessage: string | null;
  /** Канал Адаптера и его чат: API или внешний чат. */
  adapter: Omit<
    WizardAdapterOptionProps,
    'adaptPrompts' | 'setAdaptPrompts' | 'isAdapting' | 'hasKey'
  >;
  /** Канал «Архитектора» и разобранная в чате структура. */
  structure: Omit<
    WizardStructureOptionProps,
    'hasKey' | 'creativeBrief' | 'book' | 'chapterCount'
  >;
  pauseBetweenChapters: boolean;
  setPauseBetweenChapters: Dispatch<SetStateAction<boolean>>;
  title: string;
  genre: string;
  targetChapterCount: number;
  orderedSteps: GenerationStepId[];
  defaultProvider: LLMProvider;
  fallbackProvider: LLMProvider | 'none';
  creativeBrief: CreativeBrief | null;
  /** Книга-заготовка для промпта «Сеятеля» в чате. */
  book: Book;
  /** Сид, разобранный из ответа чата (мастер применит его при создании). */
  onChatSeedChange: (seed: BriefSeed | null) => void;
  error: string | null;
  hasKeyForProvider: (provider: LLMProvider) => boolean;
  /** Название выбранной манеры (для сводки запуска); `null` — стиль пуст. */
  styleMannerName: string | null;
  /** Жанровые ориентиры книги (для сводки запуска и мини-карточки). */
  styleGenres: string[];
  /** Набор промптов новой книги — то, что автор видит перед созданием. */
  promptSetId: PromptSetId;
  /** Канал прогона: внешний чат бесплатен, API требует ключ. */
  generationChannel: 'api' | 'external';
  /** Оценка расхода на одну главу (`estimateChapterTokens`), без новых формул. */
  tokenEstimate: ChapterTokenEstimate;
  /** Тип произведения — для мини-карточки книги. */
  kind: BookKind;
  /** Авторский тип — для подписи в мини-карточке. */
  form?: BookForm;
  /** Идёт создание произведения — показываем прогресс-панель. */
  isCreating: boolean;
  /** Текущий подшаг создания (для прогресс-панели). */
  creatingSubstep: string | null;
  /** Инлайн-подсказка создания: сколько названий глав дала модель. */
  creatingNote: string | null;
  /** Мягкая отмена: прерывание между подшагами. */
  onCancelCreate: () => void;
  /** Создание остановлено автором: пометка вместо ошибки. */
  createCancelled: boolean;
}

/**
 * Финальный шаг — замысел, подготовка книги (промпты и структура) и запуск.
 *
 * Та же сетка плиток, что на первых трёх шагах: замысел, подготовка и «Запуск»
 * занимают строку целиком (два решения читаются как два, а не как половина
 * строки), «Итог» стоит отдельной колонкой справа. Подразделы внутри плитки —
 * `WizardSection`: вложенная карточка рисовала бы вторую рамку.
 */
export const WizardStepLaunch: FC<WizardStepLaunchProps> = ({
  externalPrompt,
  briefRaw,
  setBriefRaw,
  setCreativeBrief,
  briefSource,
  onBriefSourceChange,
  briefLoading,
  briefError,
  onDevelopBrief,
  onGrillWithAi,
  grillLoading,
  grillError,
  grillChatPrompt,
  onParseGrillChat,
  briefFromIdea,
  onBriefFromIdeaChange,
  refineSeedWithAi,
  setRefineSeedWithAi,
  outlineMode,
  startNow,
  setStartNow,
  adaptPrompts,
  setAdaptPrompts,
  isAdapting,
  adaptationMessage,
  adapter,
  structure,
  pauseBetweenChapters,
  setPauseBetweenChapters,
  title,
  genre,
  targetChapterCount,
  orderedSteps,
  defaultProvider,
  fallbackProvider,
  creativeBrief,
  book,
  onChatSeedChange,
  error,
  hasKeyForProvider,
  styleMannerName,
  styleGenres,
  promptSetId,
  generationChannel,
  tokenEstimate,
  kind,
  form,
  isCreating,
  creatingSubstep,
  creatingNote,
  onCancelCreate,
  createCancelled,
}) => {
  // «Посмотреть» у свёрнутого замысла разворачивает блок проработки на месте.
  const [briefOpen, setBriefOpen] = useState(false);
  const [doctorOpen, setDoctorOpen] = useState(false);
  const doctorGaps = useMemo(() => buildBriefDoctor(creativeBrief).gaps, [creativeBrief]);
  const recognized = countRecognizedComponents(creativeBrief);
  const missing = missingBriefComponents(creativeBrief);
  const showBriefPanel = !briefFromIdea || briefOpen;
  // Галочка «старт сразу» не должна обещать запуск, которого не будет:
  // API-канал без ключа создаёт книгу, но не начинает генерацию.
  const startBlocked = generationChannel === 'api' && !hasKeyForProvider(defaultProvider);
  // Заблокированная галочка не должна оставаться включённой: иначе итог
  // обещает старт, а `finishWizard` молча создаёт книгу без генерации.
  useEffect(() => {
    if (startBlocked && startNow) setStartNow(false);
  }, [startBlocked, startNow, setStartNow]);
  const launchSummary = `${startNow ? 'Старт сразу' : 'Старт вручную'} · ${
    pauseBetweenChapters ? 'с остановкой на главе' : 'без остановок'
  }`;

  // Разобранный ответ чата применяется только при выбранном канале «Чат»;
  // при API архитектор собирает структуру лишь с ключом. Сводка обязана говорить
  // то же, что сделает сценарий создания, а не обещать неиспользованный ответ.
  const chatOutlineCount = structure.chatResult
    ? (structure.chatResult.outline?.length ?? structure.chatResult.collection?.length ?? 0)
    : 0;
  const structureFromChat = structure.channel === 'external' ? chatOutlineCount : 0;
  /**
   * Даёт ли замысел каркас глав. Это тот же `buildBriefSeed`, которым
   * `buildWizardStructure` собирает сид при создании: подпись «каркас соберём из
   * замысла» появляется только тогда, когда главы действительно есть.
   */
  const briefChapterCount = useMemo(
    () =>
      creativeBrief
        ? buildBriefSeed(creativeBrief, Math.max(1, targetChapterCount)).chapters.length
        : 0,
    [creativeBrief, targetChapterCount]
  );

  /**
   * Подпись обязана называть то, что сделает `buildWizardStructure`: факт идёт
   * из того же предиката, что управляет вызовом архитектора. Иначе внешний канал
   * без ответа чата обещал структуру, которой не будет.
   */
  const structureFact = resolveStructureFact({
    outlineMode,
    structureChannel: structure.channel,
    hasKey: hasKeyForProvider(defaultProvider),
    appliedChatCount: structureFromChat,
    parsedChatCount: chatOutlineCount,
    kind,
  });
  const planUnit: [string, string, string] =
    kind === 'collection'
      ? ['рассказ', 'рассказа', 'рассказов']
      : ['глава', 'главы', 'глав'];
  const createWithout = kind === 'collection'
    ? 'создайте сборник с заготовками рассказов'
    : 'создайте книгу без структуры — планы глав построятся по ходу генерации';
  const structureText: Record<StructureFact, string> = {
    chat: `Структура из чата: ${countLabel(structureFromChat, planUnit)} — применится при создании.`,
    'chat-unused': `Структура из чата (${countLabel(chatOutlineCount, planUnit)}) не применится: выбран канал «API». Переключите канал на «Чат», чтобы использовать её.`,
    architect: 'Структуру соберёт «Архитектор книги» при создании: названия и планы всех глав.',
    'collection-architect':
      'Рассказы соберёт «Архитектор сборника» при создании: названия и планы всех рассказов.',
    'external-pending':
      kind === 'collection'
        ? 'Структура не соберётся: выбран «Внешний чат», но ответ архитектора ещё не разобран. Вставьте ответ в поле ниже и нажмите «Разобрать» — или создайте сборник с заготовками рассказов.'
        : `Структура не соберётся: выбран «Внешний чат», но ответ архитектора ещё не разобран. Вставьте ответ в поле ниже и нажмите «Разобрать» — или ${createWithout}.`,
    'no-key':
      kind === 'collection'
        ? 'Структура не соберётся: для «Архитектора сборника» нет API-ключа. Выберите «Внешний чат» и вставьте ответ — или создайте сборник с заготовками рассказов.'
        : `Структура не соберётся: для «Архитектора книги» нет API-ключа. Выберите «Внешний чат» и вставьте ответ — или ${createWithout}.`,
    manual:
      briefChapterCount > 0
        ? 'Каркас глав соберём из замысла; планы глав — по одной во время генерации.'
        : 'Главы планируются по одной: общего плана не будет.',
  };

  return (
    <div className="space-y-2.5">
      {/* Прогресс создания: текущий подшаг + мягкая отмена (между подшагами). */}
      <WizardCreateProgress
        isCreating={isCreating}
        creatingSubstep={creatingSubstep}
        creatingNote={creatingNote}
        onCancelCreate={onCancelCreate}
        createCancelled={createCancelled}
      />

      {/* Замысел из «Придумать с ИИ»: он уже разобран, поэтому блок проработки
          свёрнут в одну строку — «Проработка замысла» остаётся запасным путём. */}
      {briefFromIdea && creativeBrief && !briefOpen && (
        <div
          data-testid="wizard-brief-from-idea"
          className="flex flex-wrap items-center gap-2 rounded-2xl bg-zinc-50 px-3 py-2 text-2xs dark:bg-zinc-800/40"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="min-w-0 font-medium text-zinc-700 dark:text-zinc-200">
            {/* Цифры — только когда чего-то не хватает: полный замысел читается
                спокойной строкой без «7 из 7». */}
            {missing.length > 0
              ? `Замысел получен из «Придумать с ИИ» · распознано ${recognized} из ${BRIEF_COMPONENT_LABELS.length}`
              : 'Замысел распознан — пойдёт в структуру книги'}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setBriefOpen(true)}
              data-testid="wizard-brief-review"
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Посмотреть
            </button>
            <button
              type="button"
              onClick={() => {
                onBriefFromIdeaChange(false);
                onBriefSourceChange('external');
              }}
              data-testid="wizard-brief-replace"
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Заменить в чате
            </button>
            <button
              type="button"
              onClick={() => {
                onBriefFromIdeaChange(false);
                onBriefSourceChange('api');
                onDevelopBrief();
              }}
              data-testid="wizard-brief-develop"
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Проработать через API
            </button>
          </span>
        </div>
      )}

      {/* Две колонки: слева решения, справа «Итог». На мобильном сначала
          решения — сводка не должна стоять между автором и кнопками создания. */}
      <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-3">
        <div className="order-1 min-w-0 lg:order-1">
          <WizardTileGrid>
        {/* 1. Замысел: источник (API/чат), ответ и структура из брифа — вся строка. */}
        {showBriefPanel && (
          <WizardTile
            icon={Sparkles}
            title="Замысел"
            summary={
              creativeBrief
                ? `Распознано ${recognized} из ${BRIEF_COMPONENT_LABELS.length} блоков`
                : 'Соберём из ответа модели или чата'
            }
            span={2}
            collapsible={false}
            testId="wizard-tile-brief"
          >
            <BriefSourcePanel
              source={briefSource}
              onSourceChange={onBriefSourceChange}
              apiAvailable={hasKeyForProvider(defaultProvider)}
              loading={briefLoading}
              error={briefError}
              onDevelop={onDevelopBrief}
            >
              <ExternalChatAssist
                prompt={briefSource === 'external' ? externalPrompt : undefined}
                value={briefRaw}
                onValueChange={setBriefRaw}
                onParse={setCreativeBrief}
                // Шаблон копируется под черновик из состояния шага, а не под книгу
                // по умолчанию: мастер ещё ничего не сохранил.
                briefContext={{ title, genre: genre || styleGenres[0] }}
              />
            </BriefSourcePanel>

            <BriefHealthCard
              brief={creativeBrief}
              onGrill={
                creativeBrief && doctorGaps.length > 0 ? () => setDoctorOpen(true) : undefined
              }
            />

            {doctorOpen && (
              <BriefDoctorDialog
                open={doctorOpen}
                onOpenChange={setDoctorOpen}
                gaps={doctorGaps}
                onRequestLlm={onGrillWithAi}
                llmLoading={grillLoading}
                llmError={grillError}
                chatPrompt={grillChatPrompt}
                onParseChat={onParseGrillChat}
                onApply={answers => {
                  const next = applyBriefDoctorAnswers(briefRaw, answers);
                  setBriefRaw(next);
                  setCreativeBrief(parseCreativeBrief(next));
                  setDoctorOpen(false);
                }}
              />
            )}

            {/* Чего в замысле не хватает: спокойная заметка со списком, а не плашка. */}
            {creativeBrief && missing.length > 0 && (
              <NoteList
                tone="attention"
                title="Не распознано в замысле"
                items={missing}
                hint="— допишите раздел в ответе чата и разберите заново, если он важен."
                testId="wizard-missing-brief-sections"
              />
            )}

            {creativeBrief && (
              <BriefSeedPanel
                brief={creativeBrief}
                targetChapterCount={targetChapterCount}
                book={book}
                onSeedChange={onChatSeedChange}
                allowAiRefine
                hasApiKey={hasKeyForProvider(defaultProvider)}
                refineWithAi={refineSeedWithAi}
                onRefineWithAiChange={setRefineSeedWithAi}
              />
            )}
          </WizardTile>
        )}

        {/* 2. Подготовка книги: промпты под книгу и структура из брифа. */}
        <WizardTile
          icon={Wand2}
          title="Подготовка книги"
          summary={
            [
              adaptPrompts ? 'Промпты под книгу' : null,
              outlineMode === 'agent' ? 'структура при создании' : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Оба шага выключены'
          }
          span={2}
          defaultOpen
          testId="wizard-tile-prepare"
        >
          <WizardSection title="Промпты под книгу">
            <WizardAdapterOption
              adaptPrompts={adaptPrompts}
              setAdaptPrompts={setAdaptPrompts}
              isAdapting={isAdapting}
              hasKey={hasKeyForProvider(defaultProvider)}
              {...adapter}
            />
          </WizardSection>

          {/* Структура — фактами, без ссылки назад: решение принимается на шаге
              «Объём и план», а здесь экран говорит только то, что произойдёт при
              создании. Раньше «не собирается» печаталось по режиму, даже когда
              структура уже была разобрана в чате — и молча выбрасывалась. */}
          <WizardSection title="Структура книги">
            <div
              data-testid="wizard-structure-fact"
              className="rounded-xl bg-zinc-50 px-2.5 py-2 text-2xs leading-snug text-zinc-600 dark:bg-zinc-900/60 dark:text-zinc-300"
            >
              {structureText[structureFact]}
            </div>

            {outlineMode === 'agent' && (
              <WizardStructureOption
                book={book}
                creativeBrief={creativeBrief}
                chapterCount={targetChapterCount}
                hasKey={hasKeyForProvider(defaultProvider)}
                {...structure}
              />
            )}
          </WizardSection>
        </WizardTile>

        {/* 3. Запуск: два решения о том, что случится сразу после создания.
            Плитка занимает строку целиком, а галочки стоят в два столбца: раньше
            рядом с ней была пустая половина строки, и два решения читались как
            одно. */}
        <WizardTile
          icon={Rocket}
          title="Запуск"
          summary={launchSummary}
          span={2}
          collapsible={false}
          testId="wizard-tile-launch"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${selectableCardClass(startNow)}`}
            >
              <CheckboxRow
                checked={startNow}
                onChange={v => setStartNow(v)}
                disabled={startBlocked}
                label="Запустить генерацию сразу после создания"
                hint={
                  startBlocked
                    ? 'Без ключа старт не произойдёт — выберите внешний чат или добавьте ключ.'
                    : undefined
                }
              />
            </label>
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${selectableCardClass(pauseBetweenChapters)}`}
            >
              <CheckboxRow
                checked={pauseBetweenChapters}
                onChange={v => setPauseBetweenChapters(v)}
                label="Останавливаться на каждой главе для проверки"
              />
            </label>
          </div>
        </WizardTile>

          </WizardTileGrid>
        </div>

        {/* «Итог» — правая колонка: sticky на десктопе, первый блок на мобильном. */}
        <div className="order-2 min-w-0 lg:order-2 lg:sticky lg:top-0">
        {/* «Итог» объясняет последствия, а не называет предмет: тип, название,
            жанры и объём печатает мини-карточка книги ниже. */}
        <WizardTile
          icon={ListChecks}
          title="Итог"
          span={1}
          collapsible={false}
          testId="wizard-tile-summary"
        >
          <WizardBookPreview
            kind={kind}
            form={form}
            title={title}
            genres={styleGenres}
            targetChapterCount={targetChapterCount}
            promptSetId={promptSetId}
            channel={generationChannel}
          />

          {/* Токены одной строкой: цифру даёт тот же `estimateChapterTokens`, что
              и оценка объёма прогона, — новых формул здесь нет. */}
          <div
            data-testid="wizard-launch-cost"
            className="text-2xs leading-snug text-muted-foreground"
          >
            ≈ {Math.round(tokenEstimate.total).toLocaleString('ru-RU')} токенов на главу ·{' '}
            {countLabel(targetChapterCount, ['глава', 'главы', 'глав'])} · канал:{' '}
            {generationChannel === 'external' ? 'внешний чат' : 'API'}
          </div>

          <div className="space-y-1 text-2xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">Стиль:</span>{' '}
              {/* Манера одна: сводка называет её, а не считает авторов. */}
              <span
                data-testid="wizard-summary-style-manner"
                className="inline-flex items-center rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
              >
                {styleMannerName ? `«${styleMannerName}»` : 'не выбрана'}
              </span>
              {/* Ссылки «Изменить» здесь нет: вперёд и назад ведут «Далее»,
                  стрелка степпера и «Назад». Подпись называет место правки. */}
              <span data-testid="wizard-summary-style-note">
                — стиль и жанры на шаге «Идея и стиль»
              </span>
            </div>
            <div>
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">Шаги:</span>{' '}
              {orderedSteps.map(s => STEP_LABELS[s]).join(' → ') || '—'}
            </div>
            <div>
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">Провайдер:</span>{' '}
              {PROVIDER_LABELS[defaultProvider]}
              {fallbackProvider !== 'none' ? ` · резерв: ${PROVIDER_LABELS[fallbackProvider]}` : ''}
            </div>
          </div>
        </WizardTile>

        {/* Ключ и канал: единственное предупреждение шага, и оно под кнопкой
            предмета, а не над всем экраном. */}
        {generationChannel === 'api' && !hasKeyForProvider(defaultProvider) && (
          <Note tone="attention" testId="wizard-launch-key-warning" className="mt-2">
            Ключа для {PROVIDER_LABELS[defaultProvider]} нет — этапы API не выполнятся. Выберите
            внешний чат на шаге «Как работают агенты».
          </Note>
        )}
        </div>
      </div>

      {adaptationMessage && <Note tone="note">{adaptationMessage}</Note>}

      {error && (
        <Note tone="problem" testId="wizard-create-error">
          {error}
        </Note>
      )}
    </div>
  );
};
