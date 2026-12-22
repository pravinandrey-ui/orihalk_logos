import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  KeyRound,
  Loader2,
  Save,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';
import { TooltipProvider } from '../ui/tooltip';
import { SegmentedControl } from '../ui/segmented-control';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { AuthorStyleProfileSchema, type AuthorStylePreset } from '../../data/schemas';
import { renderGenreGuidance } from '../../data/styleInstruction';
import { canonicalizeGenres } from '../../data/genreAliases';
import { useGenreInfo } from '../../hooks/useGenreInfo';
import { StyleOperatorsEditor, type StyleOperatorsValue } from './StyleOperatorTable';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat, isChatLink } from '../../data/externalChats';
import { ChatPromptBlock } from '../external/ChatPromptBlock';
import { ExternalChatSelect } from '../external/ExternalChatSelect';
import { generateJsonCompletion } from '../../agents/runner';
import { emitApiSettings } from '../../utils/libraryImportLauncher';
import {
  buildCustomStylePrompt,
  estimateTokensForExternal,
  parseExternalResponse,
  type CustomStylePromptContext,
} from '../../utils/externalPrompt';
import { getErrorMessage } from '../../utils/errors';
import { showError, showSuccess } from '../../utils/toast';

export interface CustomStyleWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Контекст для сборки промпта (название, жанры, тон). */
  context: CustomStylePromptContext;
  /** Манера сохранена в Библиотеке — вызывающий слой применяет её к книге. */
  onCreated: (preset: AuthorStylePreset) => void;
}

type MannerChannel = 'external' | 'api';

/** Системная инструкция API-вызова: роль + требование строгого JSON. */
const MANNER_SYSTEM_PROMPT =
  'Ты — литературный редактор и стилист. Отвечай строго валидным JSON без пояснений и markdown-обёрток.';

/**
 * «Своя манера» — **один** диалог с двумя каналами.
 *
 * Имена авторов вводит пользователь («На кого опираться и что важно»): каталога
 * авторов в приложении больше нет, поэтому модель опирается на слова автора
 * («Кинг и Стругацкие, примерно поровну; короткая фраза»), а не на курируемый
 * список. Ответ проходит через **редактор операторов** — правка обязательна:
 * модель может ошибиться в малоизвестном авторе, и сохранять это без проверки
 * нельзя. Образец фраз — обычное поле: у модели это чаще пересказ сюжета, его
 * можно стереть.
 *
 * Сохранение идёт в `stylePresets` (`addPreset`), а применение к книге делает
 * вызывающий слой (`applyPresetToBookStyle` → `updateBookStyle`) — один путь
 * записи для ручного пресета, пресета модели и жанровой манеры.
 */
export const CustomStyleWizard: React.FC<CustomStyleWizardProps> = ({
  open,
  onOpenChange,
  context,
  onCreated,
}) => {
  const addPreset = useLibraryStore(state => state.addPreset);
  // Шаблон промпта стиля редактируется в «Промпт-мастерской»; `null` — дефолт.
  const stylePromptTemplate = useSettingsStore(state => state.stylePromptTemplate);
  const activeConfig = useSettingsStore(state => state.getActiveConfig)();
  const hasKey = useSettingsStore(state => state.hasKeyForProvider)(activeConfig.provider);

  const [name, setName] = useState('');
  const [relyOn, setRelyOn] = useState('');
  const [channel, setChannel] = useState<MannerChannel>('external');
  const [chatId, setChatId] = useState(DEFAULT_EXTERNAL_CHAT_ID);
  const [response, setResponse] = useState('');
  const [draft, setDraft] = useState<StyleOperatorsValue | null>(null);
  const [draftName, setDraftName] = useState('');
  const [generating, setGenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  // Имя из контекста и поле имени читаются в момент открытия/разбора ответа:
  // набор текста в полях не должен перезапускать сброс формы.
  const contextNameRef = useRef(context.name);
  contextNameRef.current = context.name;
  const nameRef = useRef(name);
  nameRef.current = name;

  // Синхронизируем поля при открытии: имя приходит из контекста мастера.
  React.useEffect(() => {
    if (!open) return;
    const contextName = contextNameRef.current;
    setName(contextName);
    setRelyOn('');
    setResponse('');
    setDraft(null);
    setDraftName(contextName);
    setError(null);
    setChannel('external');
    setChatId(DEFAULT_EXTERNAL_CHAT_ID);
  }, [open]);

  // Жанровое руководство: описания и ориентиры выбранных жанров — тот же блок,
  // что уходит стилевым агентам (`renderGenreGuidance`).
  const genreInfo = useGenreInfo();
  const genres = useMemo(() => {
    const list =
      context.genres && context.genres.length > 0
        ? context.genres
        : context.genre
          ? context.genre.split(/[,;/]+/)
          : [];
    return canonicalizeGenres(list);
  }, [context.genres, context.genre]);
  const genreGuidance = useMemo(() => renderGenreGuidance(genres, genreInfo), [genres, genreInfo]);

  const prompt = useMemo(
    () =>
      buildCustomStylePrompt(
        {
          name: name.trim() || context.name,
          genres,
          tone: context.tone,
          description: relyOn,
          genreGuidance,
        },
        stylePromptTemplate ?? undefined
      ),
    [name, context.name, context.tone, genres, relyOn, genreGuidance, stylePromptTemplate]
  );

  const tokens = useMemo(() => estimateTokensForExternal(prompt), [prompt]);
  const selectedChat = getExternalChat(chatId);

  // Разбор ответа модели: схема v5 (манера — не запись каталога, `rank` не нужен).
  const { parsedProfile, parseError } = useMemo(() => {
    const value = response.trim();
    if (!value) {
      return {
        parsedProfile: null as ReturnType<typeof AuthorStyleProfileSchema.parse> | null,
        parseError: null as string | null,
      };
    }
    try {
      const parsed = parseExternalResponse(response, 'json');
      const result = AuthorStyleProfileSchema.safeParse(parsed.json);
      if (!result.success) {
        return {
          parsedProfile: null,
          parseError: result.error.issues
            .map(issue => `${issue.path.join('.')} — ${issue.message}`)
            .join('; '),
        };
      }
      return { parsedProfile: result.data, parseError: null };
    } catch (err) {
      return { parsedProfile: null, parseError: getErrorMessage(err) || 'Не удалось разобрать ответ' };
    }
  }, [response]);

  // Разбор ответа заполняет редактор операторов: дальше автор правит их руками.
  React.useEffect(() => {
    if (!parsedProfile) return;
    setDraft(parsedProfile.style);
    setDraftName(parsedProfile.name.trim() || nameRef.current.trim() || contextNameRef.current);
  }, [parsedProfile]);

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
        systemPrompt: MANNER_SYSTEM_PROMPT,
        userPrompt: prompt,
        agentName: 'Своя манера',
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

  const canSave = !!draft && !!draftName.trim();

  const handleSave = () => {
    if (!draft) return;
    const result = AuthorStyleProfileSchema.safeParse({
      name: draftName.trim() || name.trim() || context.name,
      genres: { primary: genres[0] ?? 'Манера', market: [], techniques: [] },
      style: draft,
      notable_works: [],
    });
    if (!result.success) {
      showError('Проверьте операторы: не все поля заполнены');
      return;
    }
    const created = addPreset({
      name: result.data.name,
      genre: genres[0] || undefined,
      style: result.data.style,
    });
    showSuccess(`Манера «${created.name}» сохранена в Библиотеке`);
    onCreated(created);
    onOpenChange(false);
  };

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 [&>button]:shrink-0">
      <Button
        variant="ghost"
        onClick={() => onOpenChange(false)}
        className="rounded-xl text-xs text-muted-foreground"
      >
        Отмена
      </Button>
      <Button
        onClick={handleSave}
        disabled={!canSave}
        data-testid="custom-manner-apply"
        className="gap-1.5 rounded-xl bg-primary px-5 text-xs font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
      >
        <Save className="h-3.5 w-3.5" /> Сохранить и выбрать
      </Button>
    </div>
  );

  return (
    <TooltipProvider delayDuration={150}>
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        size="2xl"
        icon={<Wand2 className="h-5 w-5" />}
        title="Своя манера"
        description="Опишите, на кого опираться, — модель соберёт операторы, вы их проверите и примените к книге"
        footer={footer}
        bodyClassName="space-y-5 p-6"
      >
        {/* Шаг 1. Что собираем */}
        <section className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Название манеры *</Label>
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Например: Северный нуар"
              data-testid="custom-manner-name"
              className="rounded-xl text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold">На кого опираться и что важно</Label>
            <Textarea
              value={relyOn}
              onChange={e => setRelyOn(e.target.value)}
              rows={3}
              data-testid="custom-manner-rely-on"
              placeholder="Например: Кинг и Стругацкие, примерно поровну; короткая фраза, бытовые детали, без пафоса"
              className="rounded-xl text-xs leading-relaxed"
            />
            {genres.length > 0 && (
              <p className="text-2xs text-muted-foreground">
                Жанровые ориентиры книги: {genres.join(', ')}
                {context.tone ? ` · тон: ${context.tone}` : ''}
              </p>
            )}
          </div>
        </section>

        {/* Шаг 2. Канал сборки: внешний чат или API */}
        <section className="space-y-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <SegmentedControl<MannerChannel>
            value={channel}
            onChange={setChannel}
            ariaLabel="Канал сборки манеры"
            options={[
              { id: 'external', label: 'Внешний чат' },
              { id: 'api', label: 'API' },
            ]}
          />

          {channel === 'external' ? (
            <ChatPromptBlock
              prompt={prompt}
              tokens={tokens}
              testId="custom-style-prompt-block"
              promptTestId="custom-style-prompt"
              actions={
                <>
                  <div className="w-[200px]">
                    <ExternalChatSelect
                      value={chatId}
                      onValueChange={setChatId}
                      title="Чат для сборки манеры"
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
                        Открыть {selectedChat.name}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </Button>
                  )}
                </>
              }
            />
          ) : (
            <div className="space-y-2 rounded-2xl border border-zinc-200/80 p-3 dark:border-zinc-800">
              {!hasKey ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-2xs text-warning dark:border-warning/35 dark:bg-warning/15">
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 shrink-0" />
                    Нет ключа API провайдера «{activeConfig.provider}» — сборка моделью недоступна.
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={emitApiSettings}
                    data-testid="custom-manner-api-settings"
                    className="h-7 rounded-lg text-2xs"
                  >
                    Настроить ключ API
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    onClick={() => void handleGenerate()}
                    disabled={generating}
                    data-testid="custom-manner-generate"
                    className="gap-1.5 rounded-xl text-xs"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Собираю…{' '}
                        {Math.round(elapsed / 1000)} с
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" /> Собрать
                      </>
                    )}
                  </Button>
                  {generating && (
                    <Button
                      variant="outline"
                      onClick={() => useApiStatsStore.getState().abortActiveRequest()}
                      data-testid="custom-manner-abort"
                      className="gap-1.5 rounded-xl text-xs"
                    >
                      <Square className="h-3 w-3" /> Прервать
                    </Button>
                  )}
                  <span className="text-2xs text-muted-foreground">
                    Провайдер: {activeConfig.provider} · модель {activeConfig.config.model}
                  </span>
                </div>
              )}
              {error && (
                <p className="text-2xs text-danger" data-testid="custom-manner-error">
                  {error}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Шаг 3. Ответ и правка операторов */}
        <section className="space-y-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
            <Sparkles className="h-3.5 w-3.5 text-primary" /> Ответ модели
            <span className="font-mono text-2xs text-muted-foreground">{response.length} симв.</span>
          </span>
          <Textarea
            value={response}
            onChange={e => setResponse(e.target.value)}
            rows={channel === 'api' ? 3 : 5}
            placeholder="Вставьте сюда JSON-профиль манеры из чата…"
            data-testid="custom-manner-response"
            className="resize-y rounded-2xl font-mono text-2xs leading-relaxed"
          />
          {parseError && (
            <div className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-3 text-2xs text-danger dark:border-danger/35 dark:bg-danger/15">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Не удалось разобрать манеру: {parseError}</span>
            </div>
          )}
        </section>

        {/* Шаг 4. Операторы — правит автор, до сохранения */}
        {draft && (
          <section
            className="space-y-3 border-t border-zinc-100 pt-4 dark:border-zinc-800"
            data-testid="custom-manner-editor"
          >
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Название</Label>
              <Input
                value={draftName}
                onChange={e => setDraftName(e.target.value)}
                className="h-8 rounded-lg text-xs"
              />
            </div>
            <p className="text-2xs text-muted-foreground">
              Проверьте операторы: модель могла ошибиться в малоизвестном авторе. Образец фраз —
              обычное поле, его можно стереть.
            </p>
            <StyleOperatorsEditor value={draft} onChange={setDraft} />
          </section>
        )}
      </ModalShell>
    </TooltipProvider>
  );
};
