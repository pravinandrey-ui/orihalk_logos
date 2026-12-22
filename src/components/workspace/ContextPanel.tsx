import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { cn } from '@/lib/utils';
import { normalizeMetaText } from '../../utils/proseCleaner';
import { ideaKey, ideaSourcesOf, normalizeIdeas } from '../../utils/chapterIdeas';
import { ChapterPlanEditor } from './ChapterPlanEditor';
import { ChapterPovField } from './ChapterPovField';
import { useIdeasToPlan } from './useIdeasToPlan';
import {
  PANEL_COLUMN,
  PANEL_HEADER_BTN,
  PANEL_HEADER_PADDING,
  WORKSPACE_BOTTOM_ROW,
  WORKSPACE_TOP_ROW,
  WORKSPACE_TOP_ROW_BORDER,
} from './workspaceChrome';
import { CreativeBriefCard } from './CreativeBriefCard';
import { FinaleCard } from './FinaleCard';
import { CollectionFrameCard } from './context/CollectionFrameCard';
import { hasBookFinale } from '../../data/workTypes';
import { ContextBridgeSection } from './context/ContextBridgeSection';
import { ContextStyleSection } from './context/ContextStyleSection';
import { ContextIdeasSection } from './context/ContextIdeasSection';
import { SceneListSection } from './context/SceneListSection';
import { ChapterContextRail } from './context/ChapterContextRail';
import { ContextSectionHeading } from './context/ContextSectionHeading';
import { visibleContextSections, type ContextSectionId } from '../../data/contextSections';
import { useContextBadges } from '../../hooks/useContextBadges';
import { EmptyRow } from '../ui/empty-row';
import { launchMetaChannel } from '../../utils/launchChannel';
import { useManualChannelStore } from '../../stores/useManualChannelStore';
import { CLOSE, EXTERNAL_CHAT, PANEL_RIGHT, QUOTE } from '../icons/semantics';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

interface ContextPanelProps {
  /** Открыть диалог финализации книги (раздел «Арки и финал»). */
  onOpenFinale?: () => void;
  /**
   * Закрыть лист (узкий экран) — своя кнопка «Закрыть» в шапке листа
   * (`context-panel-close`). В колонке такого действия нет: раздел сворачивается
   * повторным нажатием на свою пиктограмму.
   */
  onCollapse?: () => void;
  /**
   * Панель приехала листом (`MobilePanels`), а не колонкой: значки стоят
   * полосой сверху, а не колонкой справа, и у панели появляется своя «шапка».
   */
  sheet?: boolean;
  /** Активный раздел снаружи: общий рейл `WorkspaceSidebar` держит выбор. */
  activeSection?: ContextSectionId | null;
  onActiveSectionChange?: (id: ContextSectionId | null) => void;
  /** Встроен в общую левую панель: без своего рейла и шапки, только содержимое. */
  embedded?: boolean;
}

/**
 * Правая область рабочей зоны: **полоса значков** и один открытый раздел.
 *
 * Значков четыре, а не семь: «Замысел» уходит, как только структура из брифа
 * создана, POV — строкой внутри «Плана» (это ограничение того же текста, что и
 * план), иллюстрации — в меню «…» строки действий. Порядок значков — реестр
 * `data/contextSections.ts`.
 *
 * Колонка ведёт себя как дерево глав слева: полоса значков на экране **всегда**
 * (56px, `PANEL_RAIL`), открытый раздел добавляет к ней колонку `PANEL_COLUMN`.
 * «Закрыть раздел» — **повторное нажатие на пиктограмму открытого раздела**;
 * убирается только колонка с содержимым, полоса остаётся на месте. Крестика в
 * полосе нет: одно действие не должно жить в двух местах, а подпись значка
 * («Свернуть раздел» у активного) говорит о намерении словами.
 *
 * Библии здесь нет: у неё свой раздел в шапке приложения, и второй вход в тот
 * же документ только размывал «Контекст главы» до «всего про книгу».
 *
 * Счётчики на значках — прирост содержимого с прошлого просмотра
 * (`useContextBadges`): идеи после генерации, замечания стиля, ориентиры плана.
 * Открытый раздел счётчик не носит.
 */
const ContextPanelComponent: React.FC<ContextPanelProps> = ({
  onOpenFinale,
  onCollapse,
  sheet = false,
  activeSection,
  onActiveSectionChange,
  embedded = false,
}) => {
  const currentBook = useBookStore(state => state.currentBook);
  const activeChapterId = useBookStore(state => state.activeChapterId);
  const setCreativeBriefDismissed = useBookStore(state => state.setCreativeBriefDismissed);

  const [internalActive, setInternalActive] = useState<ContextSectionId | null>(null);
  const active = activeSection !== undefined ? activeSection : internalActive;
  const setActive = useCallback(
    (id: ContextSectionId | null) => {
      if (onActiveSectionChange) onActiveSectionChange(id);
      else setInternalActive(id);
    },
    [onActiveSectionChange]
  );
  // Выбор идей — по тексту, а не по индексу: своя идея добавляется и удаляется
  // в том же списке, и сдвиг индексов увёл бы в работу не те строки.
  const [selectedIdeas, setSelectedIdeas] = useState<Set<string>>(new Set());
  // Подписка на сегмент канала: решение берёт шов (`launchMetaChannel`), но
  // значение приходит подпиской — иначе подпись «Паспорт главы» не обновилась бы
  // при переключении `Пайплайн | API | Чат`. Хук стоит до раннего возврата: число
  // хуков не должно зависеть от «книга открыта / ещё нет».
  const sessionChannel = useManualChannelStore(state => state.channel);

  const activeChapter = useMemo(() => {
    if (!currentBook) return null;
    return (
      currentBook.chapters.find(c => c.id === activeChapterId) || currentBook.chapters[0] || null
    );
  }, [currentBook, activeChapterId]);

  const index = useMemo(
    () =>
      currentBook && activeChapter
        ? currentBook.chapters.findIndex(c => c.id === activeChapter.id)
        : -1,
    [currentBook, activeChapter]
  );

  const prevChapter = currentBook && index > 0 ? currentBook.chapters[index - 1] : null;
  const nextChapter =
    currentBook && index >= 0 && index < currentBook.chapters.length - 1
      ? currentBook.chapters[index + 1]
      : null;

  // Идеи главы из обоих источников — подсказки модели и свои идеи автора.
  const suggestions = activeChapter?.continuationSuggestions;
  const authorIdeas = activeChapter?.authorIdeas;
  const ideas = useMemo(
    () => ideaSourcesOf({ continuationSuggestions: suggestions, authorIdeas }),
    [suggestions, authorIdeas]
  );
  const inWork = useMemo(
    () => new Set(normalizeIdeas(activeChapter?.ideasInWork)),
    [activeChapter?.ideasInWork]
  );
  // «В работе» прошлой главы: мостик не отмечает то, что уже приезжает
  // планировщику блоком `[ИДЕИ В РАБОТУ]`.
  const prevInWork = useMemo(
    () => new Set(normalizeIdeas(prevChapter?.ideasInWork)),
    [prevChapter?.ideasInWork]
  );

  const { showAi } = useInterfaceMode();
  const sections = useMemo(
    () =>
      currentBook && activeChapter
        ? visibleContextSections(currentBook, activeChapter, { showAi, includeNotes: false })
        : [],
    [currentBook, activeChapter, showAi]
  );

  // Счётчики изменений считаются по снимкам разделов; открытый раздел сразу
  // считается просмотренным — счётчик поверх собственного содержимого не нужен.
  const { badges, snapshots } = useContextBadges(currentBook, activeChapter, active);

  const selectedList = ideas
    .filter(idea => selectedIdeas.has(ideaKey(idea.text)))
    .map(idea => idea.text);
  const { planFocusSignal, carryToNextChapter, carryToCurrentPlan, carryBridge } = useIdeasToPlan({
    activeChapter,
    nextChapter,
    selectedIdeas: selectedList,
    onReveal: () => setActive('plan'),
  });

  // При смене главы или подборки идей считаем выбранными все идеи.
  useEffect(() => {
    setSelectedIdeas(new Set(ideas.map(idea => ideaKey(idea.text))));
  }, [activeChapter?.id, ideas]);

  // Раздел, которого у главы больше нет (замысел ушёл после применения
  // структуры), не остаётся «активным невидимым». Пока книга перезагружается
  // (`currentBook` ещё null), выбор не сбрасываем: иначе прогон, обновивший
  // книгу, закрывал бы открытый раздел.
  useEffect(() => {
    if (!currentBook || !activeChapter) return;
    if (active && !sections.some(section => section.id === active)) setActive(null);
  }, [active, sections, currentBook, activeChapter, setActive]);

  if (!currentBook || !activeChapter) {
    return (
      <div className="flex h-full w-full min-w-0 items-center justify-center p-8 text-center text-sm text-muted-foreground">
        Выберите главу, чтобы увидеть контекст.
      </div>
    );
  }

  const toggleIdea = (text: string) => {
    const key = ideaKey(text);
    setSelectedIdeas(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const hasPrevBridge =
    !!prevChapter &&
    ((!!prevChapter.summary && !prevChapter.summaryStale) ||
      (prevChapter.continuationSuggestions?.length || 0) > 0 ||
      !!prevChapter.summaryStale);

  const metaChatEnabled =
    !!activeChapter.content?.trim() &&
    launchMetaChannel(currentBook, 'chapterMeta', sessionChannel) !== 'api';

  // Подсказки значков считаются на рендере, а не хуком: `useMemo` ниже раннего
  // возврата менял бы число хуков между «книга ещё не открыта» и «открыта».
  const notes = (snapshots
    ? Object.fromEntries(sections.map(section => [section.id, snapshots[section.id]?.note]))
    : {}) as Partial<Record<ContextSectionId, string>>;

  const activeMeta = sections.find(section => section.id === active) ?? null;
  const activeNote = active && snapshots ? snapshots[active].note : undefined;

  /** Содержимое открытого раздела — единственное место ветвления по разделам. */
  const renderSection = () => {
    switch (active) {
      case 'brief':
        // Скрытый замысел оставляет строку-кнопку, чтобы не было dead-end.
        return currentBook.creativeBrief && currentBook.creativeBriefDismissed ? (
          <EmptyRow
            icon={EXTERNAL_CHAT}
            onClick={() => setCreativeBriefDismissed(false)}
            action="показать"
            testId="context-brief-row"
          >
            Замысел из чата скрыт
          </EmptyRow>
        ) : (
          <CreativeBriefCard />
        );
      case 'scenes':
        return <SceneListSection book={currentBook} chapter={activeChapter} />;
      case 'style':
        return <ContextStyleSection book={currentBook} chapter={activeChapter} />;
      case 'plan':
        return (
          <div className="space-y-3">
            {/* Точка зрения — ограничение того же текста, что описывает план:
                рядом честнее, чем отдельным значком. */}
            <ChapterPovField book={currentBook} chapter={activeChapter} />
            <ChapterPlanEditor chapter={activeChapter} focusSignal={planFocusSignal} />
            {/* Итог главы живёт рядом с планом: план следующей главы собирается
                из этого итога, и читать их порознь — терять связь. */}
            {activeChapter.summary && (
              <div className="space-y-1.5 border-t border-zinc-200/80 pt-3 dark:border-zinc-800/80">
                <h3 className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <QUOTE className="h-3.5 w-3.5 shrink-0" />
                  Итог главы {activeChapter.number}
                </h3>
                {activeChapter.summaryStale && (
                  <p
                    data-testid="chapter-summary-stale"
                    className="rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-2xs leading-relaxed text-warning"
                  >
                    Итог устарел после разделения главы — обновите его, чтобы он снова попадал в контекст.
                  </p>
                )}
                <p className="break-words rounded-xl bg-zinc-50 p-3 text-xs italic leading-relaxed text-zinc-600 [overflow-wrap:anywhere] dark:bg-zinc-800/40 dark:text-zinc-300">
                  {normalizeMetaText(activeChapter.summary)}
                </p>
              </div>
            )}
            {hasPrevBridge && prevChapter && (
              <ContextBridgeSection
                prevChapter={prevChapter}
                inWork={prevInWork}
                onCarry={carryBridge}
              />
            )}
          </div>
        );
      case 'ideas':
        return (
          <ContextIdeasSection
            chapter={activeChapter}
            nextChapter={nextChapter}
            ideas={ideas}
            selected={selectedIdeas}
            onToggle={toggleIdea}
            inWork={inWork}
            onCarryNext={carryToNextChapter}
            onCarryCurrent={carryToCurrentPlan}
            metaChatEnabled={metaChatEnabled}
          />
        );
      case 'finale':
        return hasBookFinale(currentBook) ? (
          <FinaleCard book={currentBook} onOpenFinale={onOpenFinale} />
        ) : (
          <CollectionFrameCard book={currentBook} />
        );
      default:
        return null;
    }
  };

  const inWorkCount = ideas.filter(idea => inWork.has(idea.text)).length;

  const footer = (
    <div
      data-testid="context-panel-footer"
      className={cn(
        'flex shrink-0 items-center border-t border-zinc-200/80 text-2xs text-muted-foreground dark:border-zinc-800/80',
        WORKSPACE_BOTTOM_ROW,
        activeMeta ? 'justify-between px-4' : 'justify-center px-1'
      )}
    >
      {activeMeta ? (
        <>
          <span>
            Глава {activeChapter.number} из {currentBook.chapters.length}
          </span>
          {inWorkCount > 0 && (
            <span className="font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">
              в работе {inWorkCount}
            </span>
          )}
        </>
      ) : (
        <span className="tabular-nums" title={`Глава ${activeChapter.number} из ${currentBook.chapters.length}`}>
          {activeChapter.number}
        </span>
      )}
    </div>
  );

  /** Открыть раздел — повторное нажатие на значок закрывает его. */
  const openSection = (id: ContextSectionId) => {
    setActive(id);
  };

  // «Граф сюжета» и «Иллюстрации главы» живут в меню «…» строки рабочей зоны:
  // полоса справа — только разделы контекста главы, и действие в ней читалось
  // как ещё один раздел.
  const rail = (
    <ChapterContextRail
      sections={sections}
      active={active}
      badges={badges}
      notes={notes}
      // Открыть раздел — нажатие; **свернуть — повторное нажатие** на его же
      // пиктограмму. Колонка уходит, полоса значков остаётся (как рейл дерева
      // глав). Отдельного крестика нет ни в шапке полосы, ни в шапке раздела:
      // подпись активного значка говорит «Свернуть раздел» словами.
      onSelect={id => (active === id ? setActive(null) : openSection(id))}
      orientation={sheet ? 'horizontal' : 'vertical'}
    />
  );

  // Тело и футер собираются **один раз**: раньше они были продублированы в двух
  // ветках, и правка одной из них (отступы, порядок блоков) разъезжалась с
  // другой — 48px-шапка и нижняя строка переставали совпадать.
  const body = (
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 scrollbar-soft">
      {/* В листе шапка панели называет панель («Контекст главы»), а раздел
          называет этот же компонент — второй мелкий заголовок капсом убран. */}
      {sheet && activeMeta && (
        <ContextSectionHeading section={activeMeta} note={activeNote} className="mb-3" />
      )}
      {sheet && !activeMeta && (
        <p className="text-sm text-muted-foreground" data-testid="context-section-hint">
          Выберите раздел на панели выше: замысел, правки, план, идеи или арки.
        </p>
      )}
      {renderSection()}
    </div>
  );

  if (embedded) {
    return (
      <div className="flex h-full min-w-0 flex-col bg-white dark:bg-zinc-950">
        <div className="flex min-h-0 flex-1">{body}</div>
        {footer}
      </div>
    );
  }

  if (sheet) {
    return (
      <div className="flex h-full w-full min-w-0 flex-col bg-white dark:bg-zinc-950">
        <div
          className={cn(
            'flex shrink-0 items-center gap-2',
            PANEL_HEADER_PADDING,
            WORKSPACE_TOP_ROW,
            WORKSPACE_TOP_ROW_BORDER
          )}
        >
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
            Контекст главы
          </span>
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              aria-label="Закрыть"
              data-testid="context-panel-close"
              className={cn(
                'flex shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
                PANEL_HEADER_BTN
              )}
            >
              <CLOSE className="h-4 w-4" />
            </button>
          )}
        </div>

        {rail}
        {body}
        {footer}
      </div>
    );
  }

  const header = activeMeta ? (
    <div
      data-testid="context-section-header"
      className={cn(
        'flex shrink-0 items-center gap-2',
        PANEL_HEADER_PADDING,
        WORKSPACE_TOP_ROW,
        WORKSPACE_TOP_ROW_BORDER
      )}
    >
      {/* Кнопки закрытия здесь нет: раздел сворачивается повторным нажатием
          на свою пиктограмму в полосе. */}
      <ContextSectionHeading section={activeMeta} note={activeNote} className="min-w-0 flex-1" />
    </div>
  ) : (
    <div
      data-testid="context-rail-header"
      className={cn(
        'flex shrink-0 items-center justify-center',
        WORKSPACE_TOP_ROW,
        WORKSPACE_TOP_ROW_BORDER
      )}
    >
      <button
        type="button"
        onClick={() => {
          const first = sections[0];
          if (first) openSection(first.id);
        }}
        aria-label="Открыть контекст главы"
        title="Контекст главы"
        className={cn(
          'flex items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
          PANEL_HEADER_BTN
        )}
      >
        <PANEL_RIGHT className="h-4 w-4" />
      </button>
    </div>
  );

  return (
    <div className="flex h-full min-w-0 flex-col bg-white dark:bg-zinc-950">
      {header}
      <div className="flex min-h-0 flex-1">
        {activeMeta && (
          <div
            data-testid="context-section-column"
            // Внутренней границы нет: линия «текст ↔ правая область» одна и живёт
            // у полосы значков. В 344px две параллельные линии читались как
            // случайный штрих.
            className={cn('flex min-h-0 min-w-0 flex-1 flex-col', PANEL_COLUMN)}
          >
            {body}
          </div>
        )}
        {rail}
      </div>
      {footer}
    </div>
  );
};

/** Панель контекста: мемоизируем, чтобы открытый раздел не сбрасывался при тогглах шапки. */
export const ContextPanel = React.memo(ContextPanelComponent);
