import { Chapter } from '../../types/book';
import { ChapterEditor } from './ChapterEditor';
import { ApiActivityOverlay } from './ApiActivityOverlay';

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
  zenMode,
  onOpenApiStats,
}: {
  activeChapter: Chapter | undefined;
  zenMode: boolean;
  onOpenApiStats?: () => void;
}) {
  return (
    <>
      {activeChapter ? (
        <ChapterEditor chapter={activeChapter} zenMode={zenMode} />
      ) : (
        <div className="p-12 text-center text-sm text-muted-foreground">Глава не выбрана</div>
      )}

      {/* Оверлей реального времени для активного запроса: единственный плавающий
          элемент в правом нижнем углу. Низ угла считает `ACTIVITY_CORNER_BOTTOM`:
          на `lg` плашка продолжает колонку контекста, до `lg` — поднимается над
          пилюлей форматирования. */}
      <ApiActivityOverlay onOpenApiStats={onOpenApiStats} />
    </>
  );
}
