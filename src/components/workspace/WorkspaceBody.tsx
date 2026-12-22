import type React from 'react';
import { Chapter } from '../../types/book';
import { ChapterEditor } from './ChapterEditor';
import { TwoChaptersView } from './TwoChaptersView';
import type { EditorToolbarActions } from './FormatRail';
import { ApiActivityOverlay } from './ApiActivityOverlay';
import { Button } from '../ui/button';
import { ADD } from '../icons/semantics';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

/**
 * Тело рабочей зоны: редактор главы и плашка активности запроса.
 *
 * Пайплайна здесь больше нет: чипсы этапов живут в `ActionBar` (верхняя строка),
 * а название главы — в самом редакторе. Статусы, режимы и текущий этап считает
 * `usePipelineView`; в этом компоненте нет ни своего состояния, ни второго
 * правила «какой этап текущий».
 *
 * **Плавающей кнопки «Контекст» здесь больше нет.** На планшете (768–1279) она
 * стояла в том же правом нижнем углу, что и пилюля форматирования, и в
 * диапазоне 768–1023 два контрола оказывались практически в одной точке. Вход в
 * контекст остался один на каждом слое: иконка `PanelRight` в шапке приложения
 * (когда панели нет) и нижняя вкладка «Мир» на телефоне.
 */
export function WorkspaceBody({
  activeChapter,
  secondaryChapter,
  compareOpen = false,
  chapters = [],
  zenMode,
  onOpenApiStats,
  onCreateChapter,
  onSelectPrimary,
  onSelectSecondary,
  onSwapChapters,
  onCloseCompare,
  editorActionsRef,
  toolbarInBar = false,
}: {
  activeChapter: Chapter | undefined;
  secondaryChapter?: Chapter;
  compareOpen?: boolean;
  chapters?: Chapter[];
  zenMode: boolean;
  onOpenApiStats?: () => void;
  onCreateChapter?: () => void;
  onSelectPrimary?: (chapterId: string) => void;
  onSelectSecondary?: (chapterId: string) => void;
  onSwapChapters?: () => void;
  onCloseCompare?: () => void;
  editorActionsRef?: React.MutableRefObject<EditorToolbarActions | null>;
  toolbarInBar?: boolean;
}) {
  const { showAi } = useInterfaceMode();
  return (
    <>
      {activeChapter && compareOpen ? (
        <TwoChaptersView
          primary={activeChapter}
          secondary={secondaryChapter}
          chapters={chapters.length > 0 ? chapters : [activeChapter]}
          onSelectPrimary={onSelectPrimary ?? (() => {})}
          onSelectSecondary={onSelectSecondary ?? (() => {})}
          onSwap={onSwapChapters ?? (() => {})}
          onClose={onCloseCompare ?? (() => {})}
        />
      ) : activeChapter ? (
        <ChapterEditor
          chapter={activeChapter}
          zenMode={zenMode}
          editorActionsRef={editorActionsRef}
          toolbarInBar={toolbarInBar}
        />
      ) : (
        <div
          data-testid="workspace-no-chapter"
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center"
        >
          <p className="text-sm text-muted-foreground">
            В произведении пока нет главы — создайте первую и начинайте писать.
          </p>
          <Button onClick={onCreateChapter} className="gap-2" data-testid="workspace-create-first-chapter">
            <ADD className="h-4 w-4" /> Создать первую главу и писать
          </Button>
        </div>
      )}

      {/* Оверлей реального времени для активного запроса: единственный плавающий
          элемент в правом нижнем углу. Низ угла считает `ACTIVITY_CORNER_BOTTOM`:
          на `lg` плашка продолжает колонку контекста, до `lg` — поднимается над
          пилюлей форматирования. */}
      {showAi && <ApiActivityOverlay onOpenApiStats={onOpenApiStats} />}
    </>
  );
}
