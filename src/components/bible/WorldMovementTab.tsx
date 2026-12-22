import React, { useMemo, useState } from 'react';
import type { Book } from '../../types/book';
import type { SceneLink } from '../../types/chapter';
import { useBookStore } from '../../stores/useBookStore';
import { buildWorldMovement, type MovementScene } from '../../utils/worldMovement';
import { emitAppCommand } from '../../utils/commandBus';
import { showError } from '../../utils/toast';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ARROW_LEFT, ARROW_RIGHT, PLAN, UNDO } from '../icons/semantics';
import { cn } from '@/lib/utils';

type LinkKind = 'character' | 'location' | 'plotLine';

interface DragPayload {
  type: 'item';
  kind: LinkKind;
  id: string;
  fromChapterId?: string;
  fromSceneIndex?: number;
}

/** Сцену перетаскивают и из дерева глав, и из самой вкладки движения. */
interface SceneDropPayload {
  type: 'scene';
  chapterId?: string;
  fromChapterId?: string;
  fromIndex?: number;
  fromSceneIndex?: number;
}

const SCENE_MIME = 'application/x-orichalc-scene';

const KIND_FIELD: Record<LinkKind, keyof SceneLink> = {
  character: 'characterIds',
  location: 'locationIds',
  plotLine: 'plotLineIds',
};

const KIND_LABEL: Record<LinkKind, string> = {
  character: 'персонаж',
  location: 'локация',
  plotLine: 'сюжетная линия',
};

function idsOf(scene: MovementScene, kind: LinkKind): string[] {
  if (kind === 'character') return scene.characterIds;
  if (kind === 'location') return scene.locationIds;
  return scene.plotLineIds;
}

function chapterHeading(number: number, title: string): string {
  const fallback = `Глава ${number}`;
  const trimmed = title.trim();
  if (!trimmed) return fallback;
  // Название может уже начинаться с «Глава N:» — не повторяем номер дважды.
  const duplicatePrefix = new RegExp(
    `^Глава\\s*${number}(?!\\d)(?:\\s*[:.\\-—–]\\s*|\\s+|$)`,
    'i'
  );
  const shortTitle = trimmed.replace(duplicatePrefix, '').trim();
  return shortTitle ? `${fallback} · ${shortTitle}` : fallback;
}

function linkFromScene(scene: MovementScene, patch?: { kind: LinkKind; ids: string[] }): SceneLink {
  const next: SceneLink = {
    characterIds: [...scene.characterIds],
    locationIds: [...scene.locationIds],
    plotLineIds: [...scene.plotLineIds],
  };
  if (patch) next[KIND_FIELD[patch.kind]] = [...new Set(patch.ids)];
  return next;
}

/** Сцены для перемещения: все главы книги в порядке чтения. */
interface SceneRef {
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  sceneIndex: number;
  label: string;
}

export const WorldMovementTab: React.FC<{ book: Book }> = ({ book }) => {
  const setSceneLink = useBookStore(state => state.setSceneLink);
  const moveScene = useBookStore(state => state.moveScene);
  const movement = useMemo(() => buildWorldMovement(book), [book]);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const hasWorld =
    book.entities.characters.length > 0 ||
    book.entities.locations.length > 0 ||
    book.entities.plotLines.length > 0;
  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const character of book.entities.characters) map.set(character.id, character.name);
    for (const location of book.entities.locations) map.set(location.id, location.name);
    for (const line of book.entities.plotLines) map.set(line.id, line.name);
    return map;
  }, [book.entities]);

  const sceneRefs: SceneRef[] = useMemo(
    () =>
      movement.chapters.flatMap(chapter =>
        chapter.scenes.map(scene => ({
          chapterId: chapter.chapterId,
          chapterNumber: chapter.number,
          chapterTitle: chapter.title,
          sceneIndex: scene.index,
          label: `Глава ${chapter.number} · сцена ${scene.index + 1}`,
        }))
      ),
    [movement]
  );

  const commitLink = (
    chapterId: string,
    sceneIndex: number,
    link: SceneLink | null,
    failMessage: string
  ): boolean => {
    const ok = setSceneLink(chapterId, sceneIndex, link);
    if (!ok) showError(`${failMessage}: не удалось сохранить книгу`);
    return ok;
  };

  const applyRemove = (
    chapterId: string,
    scene: MovementScene,
    kind: LinkKind,
    id: string
  ): boolean => {
    const remaining = idsOf(scene, kind).filter(value => value !== id);
    return commitLink(
      chapterId,
      scene.index,
      linkFromScene(scene, { kind, ids: remaining }),
      `Не удалось убрать ${KIND_LABEL[kind]} из сцены`
    );
  };

  const applyAdd = (
    chapterId: string,
    scene: MovementScene,
    kind: LinkKind,
    id: string
  ): boolean => {
    const current = idsOf(scene, kind);
    if (current.includes(id)) return true;
    return commitLink(
      chapterId,
      scene.index,
      linkFromScene(scene, { kind, ids: [...current, id] }),
      `Не удалось добавить ${KIND_LABEL[kind]} в сцену`
    );
  };

  const moveItem = (payload: DragPayload, toChapterId: string, toSceneIndex: number) => {
    const targetChapter = movement.chapters.find(ch => ch.chapterId === toChapterId);
    const targetScene = targetChapter?.scenes.find(scene => scene.index === toSceneIndex);
    if (!targetChapter || !targetScene) return;
    const sourceChapter = payload.fromChapterId
      ? movement.chapters.find(ch => ch.chapterId === payload.fromChapterId)
      : undefined;
    const sourceScene =
      payload.fromChapterId !== undefined && payload.fromSceneIndex !== undefined
        ? sourceChapter?.scenes.find(scene => scene.index === payload.fromSceneIndex)
        : undefined;

    if (sourceChapter && sourceScene) {
      if (sourceChapter.chapterId === toChapterId && sourceScene.index === toSceneIndex) return;
      if (!applyRemove(sourceChapter.chapterId, sourceScene, payload.kind, payload.id)) return;
    }
    if (!applyAdd(toChapterId, targetScene, payload.kind, payload.id) && sourceChapter && sourceScene) {
      // Откат: не оставляем элемент удалённым из исходной сцены без добавления.
      const rollback: SceneLink | null = sourceScene.manual
        ? {
            characterIds: [...sourceScene.characterIds],
            locationIds: [...sourceScene.locationIds],
            plotLineIds: [...sourceScene.plotLineIds],
          }
        : null;
      setSceneLink(sourceChapter.chapterId, sourceScene.index, rollback);
    }
  };

  /** Перенос сцены: текст, POV и связи едут вместе (showSuccess/showError — в сторе). */
  const applySceneDrop = (
    event: React.DragEvent,
    chapterId: string,
    sceneIndex: number
  ): boolean => {
    const raw =
      event.dataTransfer.getData('application/x-orichalc-world') ||
      event.dataTransfer.getData(SCENE_MIME) ||
      event.dataTransfer.getData('text/plain');
    if (!raw) return false;
    let payload: DragPayload | SceneDropPayload;
    try {
      payload = JSON.parse(raw) as DragPayload | SceneDropPayload;
    } catch {
      return false;
    }
    if (payload.type !== 'scene') return false;
    const fromChapterId = payload.chapterId ?? payload.fromChapterId;
    const fromIndex = payload.fromIndex ?? payload.fromSceneIndex;
    if (!fromChapterId || typeof fromIndex !== 'number' || !Number.isInteger(fromIndex)) return false;
    if (fromChapterId === chapterId && fromIndex === sceneIndex) return true;
    moveScene(fromChapterId, fromIndex, chapterId, sceneIndex);
    return true;
  };

  const handleDrop = (event: React.DragEvent, chapterId: string, sceneIndex: number) => {
    event.preventDefault();
    // Иначе дроп дойдёт до карточки главы и перенесёт сцену ещё и в её конец.
    event.stopPropagation();
    setDragOver(null);
    if (applySceneDrop(event, chapterId, sceneIndex)) return;
    const raw =
      event.dataTransfer.getData('application/x-orichalc-world') ||
      event.dataTransfer.getData('text/plain');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as DragPayload;
      if (payload.type === 'item') moveItem(payload, chapterId, sceneIndex);
    } catch {
      // Чужой формат перетаскивания игнорируем: это не действие автора.
    }
  };

  /** Дроп на шапку главы — в конец главы (включая сцены из других глав). */
  const handleChapterDrop = (event: React.DragEvent, chapter: { chapterId: string; scenes: unknown[] }) => {
    event.preventDefault();
    event.stopPropagation();
    setDragOver(null);
    applySceneDrop(event, chapter.chapterId, chapter.scenes.length);
  };

  const setDragData = (event: React.DragEvent, payload: DragPayload | { type: 'scene'; chapterId: string; fromIndex: number }) => {
    const raw = JSON.stringify(payload);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-orichalc-world', raw);
    event.dataTransfer.setData('text/plain', raw);
  };

  return (
    <div className="space-y-4" data-testid="world-movement-tab">
      <p className="text-2xs leading-relaxed text-muted-foreground">
        Перетаскивайте элементы мира на сцены; сцены можно менять местами и переносить
        между главами.
      </p>

      {!hasWorld && (
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
          Добавьте персонажей, локации или сюжетные линии в «Мире», и здесь появится их путь
          по главам.
        </div>
      )}

      {hasWorld && (
        <section
          className="rounded-2xl border border-border bg-card p-3.5 shadow-sm"
          data-testid="movement-pool"
        >
          <div className="mb-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Элементы мира
          </div>
          <div className="flex flex-wrap gap-1.5">
            {book.entities.characters.map(character => (
              <PoolChip
                key={character.id}
                kind="character"
                id={character.id}
                name={character.name}
                onDragStart={event =>
                  setDragData(event, { type: 'item', kind: 'character', id: character.id })
                }
              />
            ))}
            {book.entities.locations.map(location => (
              <PoolChip
                key={location.id}
                kind="location"
                id={location.id}
                name={location.name}
                onDragStart={event =>
                  setDragData(event, { type: 'item', kind: 'location', id: location.id })
                }
              />
            ))}
            {book.entities.plotLines.map(line => (
              <PoolChip
                key={line.id}
                kind="plotLine"
                id={line.id}
                name={line.name}
                onDragStart={event =>
                  setDragData(event, { type: 'item', kind: 'plotLine', id: line.id })
                }
              />
            ))}
          </div>

          {/* Быстрое добавление из пула без перетаскивания (клавиатура/телефон):
              выбираем сцену, элемент уже в ней. */}
          <div className="mt-3">
            <AddElementRow
              book={book}
              scenes={sceneRefs}
              onAdd={(kind, id, chapterId, sceneIndex) => {
                const chapter = movement.chapters.find(ch => ch.chapterId === chapterId);
                const scene = chapter?.scenes.find(item => item.index === sceneIndex);
                if (scene) applyAdd(chapterId, scene, kind, id);
              }}
            />
          </div>
        </section>
      )}

      <div className="space-y-4" data-testid="world-movement-board">
        {movement.chapters.map(chapter => (
          <article
            key={chapter.chapterId}
            data-testid={`movement-chapter-${chapter.number}`}
            onDragOver={event => {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              const key = `chapter:${chapter.chapterId}`;
              if (dragOver !== key) setDragOver(key);
            }}
            onDragLeave={() => setDragOver(prev => (prev === `chapter:${chapter.chapterId}` ? null : prev))}
            onDrop={event => handleChapterDrop(event, chapter)}
            className={cn(
              'rounded-2xl border bg-card p-4 shadow-sm transition-colors',
              dragOver === `chapter:${chapter.chapterId}`
                ? 'border-primary/60 bg-zinc-50 dark:bg-zinc-900/60'
                : 'border-border'
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-foreground">
                {chapterHeading(chapter.number, chapter.title)}
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() =>
                  emitAppCommand({ type: 'switch-chapter', chapterId: chapter.chapterId })
                }
                data-testid={`movement-open-chapter-${chapter.number}`}
                className="rounded-lg text-2xs"
              >
                К главе
              </Button>
            </div>

            <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {chapter.scenes.map(scene => {
                const hasAny =
                  scene.characters.length > 0 ||
                  scene.locations.length > 0 ||
                  scene.plotLines.length > 0;
                const dropKey = `${chapter.chapterId}:${scene.index}`;
                return (
                  <div
                    key={scene.index}
                    data-testid={`movement-scene-${chapter.number}-${scene.index}`}
                    onDragOver={event => {
                      event.preventDefault();
                      event.stopPropagation();
                      event.dataTransfer.dropEffect = 'move';
                      if (dragOver !== dropKey) setDragOver(dropKey);
                    }}
                    onDragLeave={event => {
                      event.stopPropagation();
                      setDragOver(prev => (prev === dropKey ? null : prev));
                    }}
                    onDrop={event => handleDrop(event, chapter.chapterId, scene.index)}
                    className={cn(
                      'flex flex-col gap-2 rounded-xl border p-2.5 transition-colors',
                      dragOver === dropKey
                        ? 'border-primary/60 bg-zinc-50 dark:bg-zinc-900/60'
                        : 'border-border/70 bg-muted/25'
                    )}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span
                        draggable
                        onDragStart={event =>
                          setDragData(event, {
                            type: 'scene',
                            chapterId: chapter.chapterId,
                            fromIndex: scene.index,
                          })
                        }
                        title="Перетащить сцену"
                        aria-label="Перетащить сцену"
                        className="mt-0.5 cursor-grab select-none text-2xs leading-none tracking-[-0.15em] text-muted-foreground"
                      >
                        ⋮⋮
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 text-2xs">
                          <span className="font-semibold text-foreground">
                            Сцена {scene.index + 1}
                          </span>
                          <span className="min-w-0 truncate text-muted-foreground">
                            {scene.preview}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
                          <span>Место: {scene.place || 'не указано'}</span>
                          {scene.pov && <span>POV: {scene.pov}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={`Сцену ${scene.index + 1} левее`}
                          disabled={scene.index === 0}
                          onClick={() =>
                            moveScene(chapter.chapterId, scene.index, chapter.chapterId, scene.index - 1)
                          }
                          className="rounded-lg p-1 text-muted-foreground hover:bg-white disabled:opacity-30 dark:hover:bg-zinc-800"
                        >
                          <ARROW_LEFT className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Сцену ${scene.index + 1} правее`}
                          disabled={scene.index === chapter.scenes.length - 1}
                          onClick={() =>
                            moveScene(chapter.chapterId, scene.index, chapter.chapterId, scene.index + 1)
                          }
                          className="rounded-lg p-1 text-muted-foreground hover:bg-white disabled:opacity-30 dark:hover:bg-zinc-800"
                        >
                          <ARROW_RIGHT className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {!hasAny ? (
                      <p className="text-2xs text-muted-foreground">
                        персонажи не распознаны — перетащите карточку сюда
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {(['character', 'location', 'plotLine'] as LinkKind[]).map(kind => {
                          const ids = idsOf(scene, kind);
                          if (ids.length === 0) return null;
                          return (
                            <div key={kind} className="flex flex-wrap gap-1">
                              {ids.map(id => (
                                <SceneChip
                                  key={`${kind}-${id}`}
                                  kind={kind}
                                  id={id}
                                  name={nameById.get(id) ?? id}
                                  chapterId={chapter.chapterId}
                                  scene={scene}
                                  sceneRefs={sceneRefs}
                                  onDragStart={event =>
                                    setDragData(event, {
                                      type: 'item',
                                      kind,
                                      id,
                                      fromChapterId: chapter.chapterId,
                                      fromSceneIndex: scene.index,
                                    })
                                  }
                                  onRemove={() => applyRemove(chapter.chapterId, scene, kind, id)}
                                  onMoveTo={(toChapterId, toSceneIndex) =>
                                    moveItem(
                                      {
                                        type: 'item',
                                        kind,
                                        id,
                                        fromChapterId: chapter.chapterId,
                                        fromSceneIndex: scene.index,
                                      },
                                      toChapterId,
                                      toSceneIndex
                                    )
                                  }
                                />
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {scene.manual && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            !commitLink(
                              chapter.chapterId,
                              scene.index,
                              null,
                              'Не удалось вернуть автоподсказки'
                            )
                          )
                            return;
                        }}
                        data-testid={`movement-reset-${chapter.number}-${scene.index}`}
                        className="inline-flex w-fit items-center gap-1 rounded-lg text-2xs font-medium text-muted-foreground hover:text-primary"
                      >
                        <UNDO className="h-3 w-3" />
                        Сбросить к тексту
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </article>
        ))}
      </div>

      {hasWorld && (
        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h3 className="text-xs font-semibold text-foreground">Персонажи: где сейчас</h3>
            <div className="mt-2 space-y-1.5" data-testid="movement-characters">
              {movement.characters.map(character => (
                <div
                  key={character.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-xl bg-muted/40 px-2.5 py-1.5 text-2xs"
                >
                  <span className="font-semibold text-foreground">{character.name}</span>
                  <span className="text-muted-foreground">
                    {character.location}
                    {character.chapters.length > 0
                      ? ` · главы ${character.chapters.join(', ')}`
                      : ''}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h3 className="text-xs font-semibold text-foreground">Локации и предметы</h3>
            <div className="mt-2 space-y-1.5" data-testid="movement-locations">
              {movement.locations.map(location => (
                <div
                  key={location.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-xl bg-muted/40 px-2.5 py-1.5 text-2xs"
                >
                  <span className="font-semibold text-foreground">{location.name}</span>
                  <span className="text-muted-foreground">
                    {location.inhabitants.length > 0
                      ? location.inhabitants.join(', ')
                      : 'жители не указаны'}
                    {location.chapters.length > 0
                      ? ` · главы ${location.chapters.join(', ')}`
                      : ''}
                  </span>
                </div>
              ))}
              {movement.items.map(item => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-xl bg-muted/40 px-2.5 py-1.5 text-2xs"
                >
                  <span className="font-semibold text-foreground">{item.name}</span>
                  <span className="text-muted-foreground">
                    {item.location} · владелец: {item.owner}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

const KIND_BADGE_VARIANT: Record<LinkKind, 'accent' | 'neutral' | 'outline'> = {
  character: 'accent',
  location: 'neutral',
  plotLine: 'outline',
};

const PoolChip: React.FC<{
  kind: LinkKind;
  id: string;
  name: string;
  onDragStart: (event: React.DragEvent) => void;
}> = ({ kind, id, name, onDragStart }) => (
  <span
    draggable
    onDragStart={onDragStart}
    data-testid={`movement-pool-${kind}-${id}`}
    title={`Перетащите на сцену: ${KIND_LABEL[kind]}`}
    className="cursor-grab active:cursor-grabbing"
  >
    <Badge variant={KIND_BADGE_VARIANT[kind]} size="sm">
      {name}
    </Badge>
  </span>
);

const SceneChip: React.FC<{
  kind: LinkKind;
  id: string;
  name: string;
  chapterId: string;
  scene: MovementScene;
  sceneRefs: SceneRef[];
  onDragStart: (event: React.DragEvent) => void;
  onRemove: () => boolean;
  onMoveTo: (chapterId: string, sceneIndex: number) => void;
}> = ({ kind, id, name, chapterId, scene, sceneRefs, onDragStart, onRemove, onMoveTo }) => {
  const [menuOpen, setMenuOpen] = React.useState(false);
  return (
    <span
      data-testid={`movement-chip-${kind}-${id}`}
      className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-card py-0.5 pl-1 pr-0.5 text-2xs"
    >
      <span
        draggable
        onDragStart={onDragStart}
        title={`Перетащите: ${KIND_LABEL[kind]}`}
        className="cursor-grab truncate active:cursor-grabbing"
      >
        {name}
      </span>
      <button
        type="button"
        aria-label={`Убрать ${name} из сцены`}
        data-testid={`movement-remove-${kind}-${id}`}
        onClick={() => {
          if (!onRemove()) return;
        }}
        className="rounded px-1 text-muted-foreground hover:text-danger"
        title="Убрать из сцены"
      >
        ×
      </button>
      <details
        className="relative"
        open={menuOpen}
        onToggle={event => setMenuOpen((event.target as HTMLDetailsElement).open)}
      >
        <summary
          aria-label={`Переместить ${name} в другую сцену`}
          data-testid={`movement-move-menu-${kind}-${id}`}
          className="cursor-pointer list-none rounded px-1 text-muted-foreground hover:text-primary [&::-webkit-details-marker]:hidden"
        >
          ⋯
        </summary>
        <div className="absolute right-0 z-20 mt-1 max-h-52 w-48 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg">
          {sceneRefs
            .filter(
              ref => !(ref.chapterId === chapterId && ref.sceneIndex === scene.index)
            )
            .map(ref => (
              <button
                key={`${ref.chapterId}-${ref.sceneIndex}`}
                type="button"
                onClick={() => {
                  onMoveTo(ref.chapterId, ref.sceneIndex);
                  setMenuOpen(false);
                }}
                className="block w-full rounded-lg px-2 py-1 text-left text-2xs hover:bg-muted"
              >
                {ref.label}
              </button>
            ))}
        </div>
      </details>
    </span>
  );
};

const ADD_KIND_LABEL: Record<LinkKind, string> = {
  character: 'Персонаж',
  location: 'Место',
  plotLine: 'Линия',
};

const AddElementRow: React.FC<{
  book: Book;
  scenes: SceneRef[];
  onAdd: (kind: LinkKind, id: string, chapterId: string, sceneIndex: number) => void;
}> = ({ book, scenes, onAdd }) => {
  const allGroups: Array<{ kind: LinkKind; items: Array<{ id: string; name: string }> }> = [
    {
      kind: 'character',
      items: book.entities.characters.map(el => ({ id: el.id, name: el.name })),
    },
    {
      kind: 'location',
      items: book.entities.locations.map(el => ({ id: el.id, name: el.name })),
    },
    {
      kind: 'plotLine',
      items: book.entities.plotLines.map(el => ({ id: el.id, name: el.name })),
    },
  ];
  const groups = allGroups.filter(group => group.items.length > 0);
  const [kind, setKind] = React.useState<LinkKind>(() => groups[0]?.kind ?? 'character');
  const activeGroup = groups.find(group => group.kind === kind) ?? groups[0];
  const [elementId, setElementId] = React.useState('');
  const [scene, setScene] = React.useState('');
  if (groups.length === 0 || scenes.length === 0 || !activeGroup) return null;
  const tile = (active: boolean) =>
    cn(
      'rounded-lg border px-2 py-1 text-2xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
      active
        ? 'border-primary/45 bg-primary/10 text-primary'
        : 'border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground'
    );
  return (
    <div className="space-y-2 text-2xs">
      <span className="flex items-center gap-1 text-muted-foreground">
        <PLAN className="h-3 w-3" /> Добавить в сцену:
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <div role="tablist" aria-label="Тип элемента мира" className="flex flex-wrap gap-1">
          {groups.map(group => (
            <button
              key={group.kind}
              type="button"
              role="tab"
              aria-selected={group.kind === activeGroup.kind}
              data-testid={`movement-add-kind-${group.kind}`}
              onClick={() => {
                setKind(group.kind);
                setElementId('');
              }}
              className={tile(group.kind === activeGroup.kind)}
            >
              {ADD_KIND_LABEL[group.kind]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Элемент мира" className="flex flex-wrap gap-1">
          {activeGroup.items.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={elementId === item.id}
              data-testid={`movement-add-element-${item.id}`}
              onClick={() => setElementId(item.id)}
              className={tile(elementId === item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <div
          role="tablist"
          aria-label="Сцена"
          className="flex max-h-24 min-w-0 flex-1 flex-wrap gap-1 overflow-y-auto"
        >
          {scenes.map(ref => {
            const value = `${ref.chapterId}:${ref.sceneIndex}`;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={scene === value}
                data-testid={`movement-add-scene-${ref.chapterId}-${ref.sceneIndex}`}
                onClick={() => setScene(value)}
                className={tile(scene === value)}
              >
                {ref.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          data-testid="movement-add-submit"
          disabled={!elementId || !scene}
          onClick={() => {
            const [chapterId, indexRaw] = scene.split(':');
            onAdd(activeGroup.kind, elementId, chapterId, Number(indexRaw));
            setElementId('');
          }}
          className="shrink-0 rounded-lg border border-primary/30 bg-primary/10 px-2 py-1 font-semibold text-primary disabled:opacity-40"
        >
          Добавить
        </button>
      </div>
    </div>
  );
};
