/**
 * «Серия»: тома, общий канон и конфликты.
 *
 * Одна модалка вместо седьмой вкладки: шапка приложения не перестраивается, а
 * вход — бейдж «цикл» или пункт меню на карточке книги.
 *
 * Правка общих сущностей — write-through: автор выбирает книги, а изменение
 * уходит в каждую через адресные действия стора. Отдельного «канона серии» в
 * хранилище нет: источники правды остаются книги, поэтому экспорт и бэкап не
 * получают второй формат.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Book } from '../../types/book';
import type { Character, Item, Location } from '../../types/entities';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { SegmentedControl } from '../ui/segmented-control';
import { useBookStore } from '../../stores/useBookStore';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { readBookById } from '../../utils/storage';
import { buildSeriesOverview } from '../../utils/seriesOverview';
import type { SeriesEntityKind, SeriesEntityState } from '../../utils/seriesBible';
import { generateId } from '../../utils/ids';
import { normalizeKey } from '../../utils/strings';
import { countLabel } from '../../utils/pluralize';
import { askConfirm } from '../../utils/confirmAction';
import { showSuccess } from '../../utils/toast';
import { ChatPromptBlock } from '../external/ChatPromptBlock';
import { buildSeriesCanonExternalPrompt, runSeriesCanon } from '../../agents/runner';
import { parseSeriesCanonSuggestion, type SeriesCanonSuggestion } from '../../utils/bookSeries';
import { seriesContinuityIssues } from '../../utils/seriesContinuity';
import { LIBRARY } from '../icons/semantics';
import { BUSY, WARNING } from '../icons/uiGlyphs';

type SeriesTab = 'volumes' | 'canon' | 'conflicts' | 'continuity';
type EditableKind = Extract<SeriesEntityKind, 'characters' | 'locations' | 'items'>;

const KIND_LABELS: Record<EditableKind, string> = {
  characters: 'Персонажи',
  locations: 'Локации',
  items: 'Предметы',
};

const STATUSES: Record<EditableKind, string[]> = {
  characters: ['active', 'deceased', 'lost'],
  locations: ['active', 'destroyed', 'unknown'],
  items: ['active', 'lost', 'destroyed'],
};

interface EntityDraft {
  name: string;
  description: string;
  status: string;
  voice: string;
}

interface SeriesOverviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Любая книга серии: по её `seriesId` собираются остальные. */
  book: Book | null;
}

function kindOf(book: Book, seriesId: string): boolean {
  return book.seriesId === seriesId;
}

function draftOf(entity: SeriesEntityState): EntityDraft {
  return {
    name: entity.name,
    description: entity.descriptions[0] ?? '',
    status: entity.statuses[0] ?? 'active',
    voice: entity.voices[0] ?? '',
  };
}

function pluralBooks(count: number): string {
  return countLabel(count, ['книге', 'книгах', 'книгах']);
}

export const SeriesOverviewDialog: React.FC<SeriesOverviewDialogProps> = ({
  open,
  onOpenChange,
  book,
}) => {
  const { showAi } = useInterfaceMode();
  const seriesId = book?.seriesId || book?.id || '';
  const [books, setBooks] = useState<Book[]>([]);
  const [tab, setTab] = useState<SeriesTab>('volumes');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SeriesEntityState | null>(null);
  const [draft, setDraft] = useState<EntityDraft | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [creatingKind, setCreatingKind] = useState<EditableKind | null>(null);
  const [createDraft, setCreateDraft] = useState<EntityDraft | null>(null);
  const [canonPanel, setCanonPanel] = useState(false);
  const [canonChannel, setCanonChannel] = useState<'api' | 'chat'>('api');
  const [canonAnswer, setCanonAnswer] = useState('');
  const [canonSuggestion, setCanonSuggestion] = useState<SeriesCanonSuggestion | null>(null);
  const [canonSelected, setCanonSelected] = useState<string[]>([]);
  const [canonBusy, setCanonBusy] = useState(false);
  const [canonError, setCanonError] = useState<string | null>(null);

  const updateCharacterFor = useBookStore(state => state.updateCharacterFor);
  const updateLocationFor = useBookStore(state => state.updateLocationFor);
  const updateItemFor = useBookStore(state => state.updateItemFor);
  const addEntityFor = useBookStore(state => state.addEntityFor);
  const deleteEntityFor = useBookStore(state => state.deleteEntityFor);
  const selectBook = useBookStore(state => state.selectBook);

  const load = useCallback(async () => {
    if (!seriesId) {
      setBooks([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const ids = useBookStore
        .getState()
        .bookList.filter(meta => meta.seriesId === seriesId)
        .map(meta => meta.id);
      const loaded = await Promise.all(ids.map(id => readBookById(id)));
      setBooks(loaded.filter((item): item is Book => item !== null && kindOf(item, seriesId)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось прочитать книги серии.');
    } finally {
      setLoading(false);
    }
  }, [seriesId]);

  useEffect(() => {
    if (!open || !seriesId) return;
    setTab('volumes');
    setEditing(null);
    setCreatingKind(null);
    // Панель предложения канона (ИИ) на открытии всегда закрыта — в том числе
    // без ИИ, когда её кнопки просто нет.
    setCanonPanel(false);
    setCanonSuggestion(null);
    setCanonError(null);
    setError(null);
    void load();
  }, [open, seriesId, load]);

  const overview = useMemo(() => buildSeriesOverview(books, seriesId), [books, seriesId]);
  const continuity = useMemo(() => seriesContinuityIssues(books), [books]);

  const openEditor = (entity: SeriesEntityState) => {
    if (entity.kind === 'plotLines') return;
    setEditing(entity);
    setDraft(draftOf(entity));
    setSelected(entity.books);
  };

  const closeEditor = () => {
    setEditing(null);
    setDraft(null);
    setSelected([]);
  };

  const saveEntity = async () => {
    if (!editing || !draft || draft.name.trim().length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const kind = editing.kind as EditableKind;
      const targetIds = selected.length > 0 ? selected : editing.books;
      for (const bookId of targetIds) {
        const entityId = editing.ids[bookId];
        const sourceBook = books.find(item => item.id === bookId);
        if (!entityId || !sourceBook) continue;
        const current = sourceBook.entities[kind].find(item => item.id === entityId);
        if (!current) continue;
        const duplicate = sourceBook.entities[kind].some(
          item => item.id !== entityId && normalizeKey(item.name) === normalizeKey(draft.name)
        );
        if (duplicate) {
          throw new Error(`В книге «${sourceBook.title}» уже есть сущность «${draft.name.trim()}».`);
        }
        const next = {
          ...current,
          name: draft.name.trim(),
          description: draft.description.trim(),
          status: draft.status,
        } as Character | Location | Item;
        if (kind === 'characters') {
          (next as Character).voice = draft.voice.trim();
          updateCharacterFor(bookId, next as Character);
        } else if (kind === 'locations') {
          updateLocationFor(bookId, next as Location);
        } else {
          updateItemFor(bookId, next as Item);
        }
      }
      await load();
      closeEditor();
      showSuccess('Общий канон обновлён');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить сущность.');
    } finally {
      setSaving(false);
    }
  };

  const saveNew = async () => {
    if (!creatingKind || !createDraft || !createDraft.name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const targetIds = selected.length > 0 ? selected : books.map(item => item.id);
      for (const bookId of targetIds) {
        const sourceBook = books.find(item => item.id === bookId);
        if (
          sourceBook?.entities[creatingKind].some(
            item => normalizeKey(item.name) === normalizeKey(createDraft.name)
          )
        ) {
          continue;
        }
        const base = {
          id: generateId(),
          name: createDraft.name.trim(),
          description: createDraft.description.trim(),
          status: createDraft.status,
        };
        if (creatingKind === 'characters') {
          addEntityFor(bookId, 'characters', {
            ...base,
            voice: createDraft.voice.trim(),
          } as Character);
        } else if (creatingKind === 'locations') {
          addEntityFor(bookId, 'locations', base as Location);
        } else {
          addEntityFor(bookId, 'items', base as Item);
        }
      }
      await load();
      setCreatingKind(null);
      setCreateDraft(null);
      setSelected([]);
      showSuccess('Сущность добавлена в выбранные книги');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось добавить сущность.');
    } finally {
      setSaving(false);
    }
  };

  const deleteEntity = async () => {
    if (!editing) return;
    const kind = editing.kind as EditableKind;
    const targets = selected.length > 0 ? selected : editing.books;
    const confirmed = await askConfirm({
      title: `Удалить «${editing.name}» из ${targets.length} ${countLabel(targets.length, ['книги', 'книг', 'книг'])}?`,
      description: 'Текст книг не меняется; запись исчезнет только из Библии выбранных книг.',
      confirmLabel: 'Удалить',
      danger: true,
    });
    if (!confirmed) return;
    setSaving(true);
    try {
      for (const bookId of targets) {
        const entityId = editing.ids[bookId];
        if (entityId) deleteEntityFor(bookId, kind, entityId);
      }
      await load();
      closeEditor();
      showSuccess('Сущность удалена из выбранных книг');
    } finally {
      setSaving(false);
    }
  };

  const openCanonPanel = () => {
    if (!showAi) return;
    setCanonPanel(true);
    setCanonChannel('api');
    setCanonAnswer('');
    setCanonSuggestion(null);
    setCanonError(null);
    setCanonSelected(books.map(item => item.id));
    setEditing(null);
    setCreatingKind(null);
  };

  const suggestCanon = async () => {
    setCanonBusy(true);
    setCanonError(null);
    try {
      const suggestion = await runSeriesCanon(books);
      if (!suggestion) {
        setCanonError('Модель не вернула канон. Попробуйте ещё раз или вставьте JSON из чата.');
        return;
      }
      setCanonSuggestion(suggestion);
    } catch (e: unknown) {
      setCanonError(e instanceof Error ? e.message : 'Не удалось собрать канон.');
    } finally {
      setCanonBusy(false);
    }
  };

  const parseCanonAnswer = () => {
    const parsed = parseSeriesCanonSuggestion(canonAnswer);
    if (!parsed) {
      setCanonError('Ответ не разобрался: нужен JSON с characters/locations/items.');
      return;
    }
    setCanonError(null);
    setCanonSuggestion(parsed);
  };

  const toggleCanonBook = (id: string) => {
    setCanonSelected(current =>
      current.includes(id) ? current.filter(item => item !== id) : [...current, id]
    );
  };

  const applyCanon = async () => {
    if (!canonSuggestion || canonSelected.length === 0) return;
    setCanonBusy(true);
    setCanonError(null);
    try {
      const groups: Array<[EditableKind, SeriesCanonSuggestion['characters']]> = [
        ['characters', canonSuggestion.characters],
        ['locations', canonSuggestion.locations],
        ['items', canonSuggestion.items],
      ];
      for (const [kind, items] of groups) {
        for (const item of items) {
          const key = normalizeKey(item.name);
          for (const bookId of canonSelected) {
            const sourceBook = books.find(book => book.id === bookId);
            if (!sourceBook) continue;
            const list = sourceBook.entities[kind] as Array<Character | Location | Item>;
            const current = list.find(
              entity =>
                normalizeKey(entity.name) === key ||
                (kind === 'characters' &&
                  normalizeKey((entity as Character).fullName || '') === key)
            );
            if (current) {
              const next = { ...current } as Character | Location | Item;
              if (!next.description.trim()) next.description = item.description;
              if (kind === 'characters' && !(next as Character).voice?.trim() && item.voice) {
                (next as Character).voice = item.voice;
              }
              if (item.facts?.length) {
                next.canonFacts = Array.from(
                  new Set([...(next.canonFacts ?? []), ...item.facts])
                ).slice(0, 12);
              }
              if (kind === 'characters') updateCharacterFor(bookId, next as Character);
              else if (kind === 'locations') updateLocationFor(bookId, next as Location);
              else updateItemFor(bookId, next as Item);
              continue;
            }
            const base = {
              id: generateId(),
              name: item.name,
              description: item.description || 'Новый элемент серии.',
              status: 'active',
            };
            if (kind === 'characters') {
              addEntityFor(bookId, 'characters', {
                ...base,
                voice: item.voice || '',
                ...(item.facts?.length ? { canonFacts: item.facts } : {}),
              } as Character);
            } else if (kind === 'locations') {
              addEntityFor(bookId, 'locations', base as Location);
            } else {
              addEntityFor(bookId, 'items', base as Item);
            }
          }
        }
      }
      await load();
      setCanonPanel(false);
      setCanonSuggestion(null);
      showSuccess('Канон серии обновлён');
    } catch (e: unknown) {
      setCanonError(e instanceof Error ? e.message : 'Не удалось применить канон.');
    } finally {
      setCanonBusy(false);
    }
  };

  const canonPrompt = useMemo(
    () => (books.length > 0 ? buildSeriesCanonExternalPrompt(books).prompt : ''),
    [books]
  );

  const openBook = async (id: string) => {
    await selectBook(id);
    onOpenChange(false);
  };

  const startCreate = (kind: EditableKind) => {
    setCreatingKind(kind);
    setCreateDraft({ name: '', description: '', status: 'active', voice: '' });
    setSelected(books.map(item => item.id));
    setEditing(null);
  };

  const toggleBook = (id: string) => {
    setSelected(current =>
      current.includes(id) ? current.filter(item => item !== id) : [...current, id]
    );
  };

  const canonByKind = (kind: EditableKind) =>
    overview.bible.entities.filter(entity => entity.kind === kind);

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      icon={<LIBRARY className="h-5 w-5" />}
      title={book ? `Серия: ${book.title}` : 'Серия'}
      description="Тома, общий канон и расхождения между книгами"
      testId="series-overview-dialog"
      footer={
        <Button variant="outline" className="rounded-xl text-xs" onClick={() => onOpenChange(false)}>
          Закрыть
        </Button>
      }
    >
      {!seriesId ? (
        <p className="text-xs text-muted-foreground">Книга не входит в серию.</p>
      ) : (
        <div className="space-y-4">
          <SegmentedControl
            value={tab}
            onChange={setTab}
            ariaLabel="Раздел серии"
            size="sm"
            options={[
              { id: 'volumes', label: `Тома (${overview.volumes.length})`, testId: 'series-tab-volumes' },
              { id: 'canon', label: 'Канон', testId: 'series-tab-canon' },
              {
                id: 'conflicts',
                label: `Конфликты (${overview.bible.conflicts.length})`,
                testId: 'series-tab-conflicts',
              },
              {
                id: 'continuity',
                label: `Непрерывность (${continuity.length})`,
                testId: 'series-tab-continuity',
              },
            ]}
          />

          {error ? (
            <p className="flex items-start gap-1.5 rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-2xs text-warning">
              <WARNING className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0">{error}</span>
            </p>
          ) : null}

          {loading ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <BUSY className="h-3.5 w-3.5 animate-spin" /> Читаю книги серии…
            </p>
          ) : null}

          {!loading && tab === 'volumes' ? (
            <div className="space-y-2" data-testid="series-volumes">
              <p className="text-2xs text-muted-foreground">
                {overview.volumes.length} {countLabel(overview.volumes.length, ['том', 'тома', 'томов'])} ·{' '}
                {overview.totalChapters} глав · {overview.totalWords.toLocaleString('ru-RU')} слов
              </p>
              {overview.volumes.map((volume, index) => (
                <div
                  key={volume.book.id}
                  className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3"
                  data-testid={`series-volume-${index}`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {index + 1}. {volume.book.title}
                    </p>
                    <p className="mt-0.5 text-2xs text-muted-foreground">
                      {volume.period ? `${volume.period} · ` : ''}
                      {volume.writtenChapters}/{volume.chapters} глав ·{' '}
                      {volume.words.toLocaleString('ru-RU')} слов
                    </p>
                  </div>
                  {volume.completed ? <Badge variant="success" size="sm">Завершена</Badge> : null}
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 rounded-lg text-2xs"
                    onClick={() => void openBook(volume.book.id)}
                  >
                    Открыть
                  </Button>
                </div>
              ))}
            </div>
          ) : null}

          {!loading && tab === 'canon' ? (
            <div className="space-y-3" data-testid="series-canon">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-2xs text-muted-foreground">
                  Единый канон: имена, описания и голоса для всех томов.
                </p>
                {showAi && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 rounded-lg text-2xs"
                    data-testid="series-canon-suggest"
                    onClick={openCanonPanel}
                  >
                    Предложить канон
                  </Button>
                )}
              </div>
              {(['characters', 'locations', 'items'] as EditableKind[]).map(kind => (
                <section key={kind} className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-foreground">{KIND_LABELS[kind]}</h3>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-lg text-2xs"
                      data-testid={`series-add-${kind}`}
                      onClick={() => startCreate(kind)}
                    >
                      Добавить
                    </Button>
                  </div>
                  {canonByKind(kind).length === 0 ? (
                    <p className="text-2xs text-muted-foreground">Пока пусто.</p>
                  ) : (
                    canonByKind(kind).map(entity => (
                      <button
                        key={`${kind}:${entity.name}`}
                        type="button"
                        data-testid={`series-canon-${kind}-${entity.name}`}
                        onClick={() => openEditor(entity)}
                        className="block w-full rounded-xl border border-border bg-card px-3 py-2 text-left transition-colors hover:border-primary/30"
                      >
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-foreground">{entity.name}</span>
                          <Badge variant="neutral" size="sm">
                            {entity.books.length} {pluralBooks(entity.books.length)}
                          </Badge>
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-2xs text-muted-foreground">
                          {entity.descriptions[0] || 'Без описания'}
                        </span>
                      </button>
                    ))
                  )}
                </section>
              ))}

              {showAi && canonPanel ? (
                <div
                  className="space-y-3 rounded-2xl border border-primary/25 bg-primary/5 p-3"
                  data-testid="series-canon-suggest-panel"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">Предложить канон</p>
                    <SegmentedControl
                      value={canonChannel}
                      onChange={setCanonChannel}
                      ariaLabel="Канал канона серии"
                      size="sm"
                      options={[
                        { id: 'api', label: 'API', testId: 'series-canon-channel-api' },
                        { id: 'chat', label: 'Чат', testId: 'series-canon-channel-chat' },
                      ]}
                    />
                  </div>

                  {canonChannel === 'api' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        className="h-7 rounded-lg text-2xs"
                        disabled={canonBusy}
                        onClick={() => void suggestCanon()}
                        data-testid="series-canon-run-api"
                      >
                        {canonBusy ? <BUSY className="h-3 w-3 animate-spin" /> : null}
                        Собрать с ИИ
                      </Button>
                      <span className="text-2xs text-muted-foreground">
                        Модель предложит новые сущности и заполнит пустые поля.
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <ChatPromptBlock
                        prompt={canonPrompt}
                        label="Промпт для чата"
                        testId="series-canon-prompt"
                        promptTestId="series-canon-prompt-text"
                        copyTestId="series-canon-prompt-copy"
                      />
                      <Textarea
                        value={canonAnswer}
                        onChange={event => setCanonAnswer(event.target.value)}
                        placeholder='{ "characters": [...], "locations": [...], "items": [...] }'
                        className="min-h-[90px] rounded-lg font-mono text-2xs"
                        data-testid="series-canon-answer"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-lg text-2xs"
                        onClick={parseCanonAnswer}
                        data-testid="series-canon-parse"
                      >
                        Разобрать ответ
                      </Button>
                    </div>
                  )}

                  {canonError ? (
                    <p className="rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-2xs text-warning">
                      {canonError}
                    </p>
                  ) : null}

                  {canonSuggestion ? (
                    <div className="space-y-2" data-testid="series-canon-preview">
                      <p className="text-2xs font-semibold text-muted-foreground">
                        Что изменится
                      </p>
                      {(['characters', 'locations', 'items'] as EditableKind[]).map(kind => {
                        const items = canonSuggestion[kind];
                        if (!items || items.length === 0) return null;
                        return (
                          <div key={kind} className="space-y-1">
                            <p className="text-2xs font-semibold text-foreground">{KIND_LABELS[kind]}</p>
                            {items.map(item => {
                              const key = normalizeKey(item.name);
                              const existing = books.some(book =>
                                (book.entities[kind] as Array<Character | Location | Item>).some(
                                  entity =>
                                    normalizeKey(entity.name) === key ||
                                    (kind === 'characters' &&
                                      normalizeKey((entity as Character).fullName || '') === key)
                                )
                              );
                              return (
                                <p key={`${kind}:${item.name}`} className="text-2xs text-muted-foreground">
                                  · {item.name} — {existing ? 'дополнит пустые поля' : 'новый'}
                                </p>
                              );
                            })}
                          </div>
                        );
                      })}
                      <div className="flex flex-wrap gap-1.5">
                        {books.map(item => (
                          <label
                            key={item.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-2xs"
                          >
                            <input
                              type="checkbox"
                              checked={canonSelected.includes(item.id)}
                              onChange={() => toggleCanonBook(item.id)}
                            />
                            <span className="max-w-[180px] truncate">{item.title}</span>
                          </label>
                        ))}
                      </div>
                      <div className="flex gap-1.5">
                        <Button
                          size="sm"
                          className="h-7 rounded-lg text-2xs"
                          disabled={canonBusy || canonSelected.length === 0}
                          onClick={() => void applyCanon()}
                          data-testid="series-canon-apply"
                        >
                          Применить
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 rounded-lg text-2xs"
                          onClick={() => {
                            setCanonPanel(false);
                            setCanonSuggestion(null);
                            setCanonError(null);
                          }}
                        >
                          Отмена
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {!loading && tab === 'conflicts' ? (
            <div className="space-y-2" data-testid="series-conflicts">
              {overview.bible.conflicts.length === 0 ? (
                <p className="text-xs text-muted-foreground">Расхождений нет.</p>
              ) : (
                overview.bible.conflicts.map(conflict => {
                  const entity = overview.bible.entities.find(
                    item => item.kind === conflict.kind && item.name === conflict.name
                  );
                  return (
                    <div
                      key={`${conflict.kind}:${conflict.name}:${conflict.field}`}
                      className="rounded-2xl border border-warning/40 bg-warning/5 p-3"
                      data-testid={`series-conflict-${conflict.kind}-${conflict.name}`}
                    >
                      <p className="text-xs font-semibold text-foreground">
                        {conflict.name} · {conflict.field}
                      </p>
                      <ul className="mt-1 space-y-0.5 text-2xs text-muted-foreground">
                        {conflict.values.map(value => (
                          <li key={value}>· {value}</li>
                        ))}
                      </ul>
                      {entity ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-2 h-7 rounded-lg text-2xs"
                          onClick={() => openEditor(entity)}
                        >
                          Исправить
                        </Button>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          ) : null}

          {!loading && tab === 'continuity' ? (
            <div className="space-y-2" data-testid="series-continuity">
              {continuity.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Сквозных противоречий нет: имена и фактура между томами согласованы.
                </p>
              ) : (
                continuity.map((issue, index) => (
                  <div
                    key={`${issue.kind}:${index}`}
                    className="rounded-2xl border border-warning/40 bg-warning/5 p-3"
                    data-testid={`series-continuity-${issue.kind}`}
                  >
                    <p className="text-xs font-semibold text-foreground">
                      {issue.kind === 'name-drift'
                        ? 'Дрейф имени'
                        : issue.kind === 'orphan-series-arc'
                          ? 'Потерянная сквозная арка'
                          : issue.kind === 'cross-volume-cliche'
                            ? 'Канцелярщина между томами'
                            : 'Непрерывность'}
                    </p>
                    <p className="mt-1 text-2xs text-muted-foreground">{issue.message}</p>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {editing && draft ? (
            <div className="space-y-3 rounded-2xl border border-primary/25 bg-primary/5 p-3" data-testid="series-entity-editor">
              <p className="text-xs font-semibold text-foreground">
                {editing.name} · {KIND_LABELS[editing.kind as EditableKind]}
              </p>
              <label className="block space-y-1">
                <Label className="text-2xs">Имя</Label>
                <Input
                  value={draft.name}
                  onChange={event => setDraft({ ...draft, name: event.target.value })}
                  data-testid="series-entity-name"
                  className="h-8 rounded-lg text-xs"
                />
              </label>
              <label className="block space-y-1">
                <Label className="text-2xs">Описание</Label>
                <Textarea
                  value={draft.description}
                  onChange={event => setDraft({ ...draft, description: event.target.value })}
                  data-testid="series-entity-description"
                  className="min-h-[64px] rounded-lg text-xs"
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block space-y-1">
                  <Label className="text-2xs">Статус</Label>
                  <select
                    value={draft.status}
                    onChange={event => setDraft({ ...draft, status: event.target.value })}
                    className="h-8 w-full rounded-lg border border-border bg-card px-2 text-xs"
                  >
                    {STATUSES[editing.kind as EditableKind].map(status => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </label>
                {editing.kind === 'characters' ? (
                  <label className="block space-y-1">
                    <Label className="text-2xs">Голос и лексикон</Label>
                    <Input
                      value={draft.voice}
                      onChange={event => setDraft({ ...draft, voice: event.target.value })}
                      data-testid="series-entity-voice"
                      className="h-8 rounded-lg text-xs"
                    />
                  </label>
                ) : null}
              </div>
              <div className="space-y-1">
                <p className="text-2xs font-semibold text-muted-foreground">Применить к книгам</p>
                <div className="flex flex-wrap gap-1.5">
                  {editing.books.map(bookId => {
                    const title = books.find(item => item.id === bookId)?.title || bookId;
                    return (
                      <label
                        key={bookId}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-2xs"
                      >
                        <input
                          type="checkbox"
                          checked={selected.includes(bookId)}
                          onChange={() => toggleBook(bookId)}
                        />
                        <span className="max-w-[180px] truncate">{title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  className="h-7 rounded-lg text-2xs"
                  disabled={saving || draft.name.trim().length === 0 || selected.length === 0}
                  onClick={() => void saveEntity()}
                  data-testid="series-entity-save"
                >
                  Сохранить
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-lg text-2xs"
                  onClick={closeEditor}
                >
                  Отмена
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-lg text-2xs text-danger"
                  disabled={saving}
                  onClick={() => void deleteEntity()}
                >
                  Удалить из выбранных
                </Button>
              </div>
            </div>
          ) : null}

          {creatingKind && createDraft ? (
            <div className="space-y-3 rounded-2xl border border-primary/25 bg-primary/5 p-3" data-testid="series-entity-create">
              <p className="text-xs font-semibold text-foreground">
                Новый элемент · {KIND_LABELS[creatingKind]}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  placeholder="Имя"
                  value={createDraft.name}
                  onChange={event => setCreateDraft({ ...createDraft, name: event.target.value })}
                  className="h-8 rounded-lg text-xs"
                />
                <Input
                  placeholder="Роль или описание"
                  value={createDraft.description}
                  onChange={event =>
                    setCreateDraft({ ...createDraft, description: event.target.value })
                  }
                  className="h-8 rounded-lg text-xs"
                />
              </div>
              {creatingKind === 'characters' ? (
                <Input
                  placeholder="Голос и лексикон"
                  value={createDraft.voice}
                  onChange={event => setCreateDraft({ ...createDraft, voice: event.target.value })}
                  className="h-8 rounded-lg text-xs"
                />
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                {books.map(item => (
                  <label
                    key={item.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-2xs"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(item.id)}
                      onChange={() => toggleBook(item.id)}
                    />
                    <span className="max-w-[180px] truncate">{item.title}</span>
                  </label>
                ))}
              </div>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  className="h-7 rounded-lg text-2xs"
                  disabled={saving || !createDraft.name.trim() || selected.length === 0}
                  onClick={() => void saveNew()}
                >
                  Добавить
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-lg text-2xs"
                  onClick={() => {
                    setCreatingKind(null);
                    setCreateDraft(null);
                    setSelected([]);
                  }}
                >
                  Отмена
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </ModalShell>
  );
};
