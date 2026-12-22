import React, { useEffect, useState } from 'react';
import type { Book } from '../../types/book';
import { SegmentedControl } from '../ui/segmented-control';
import { NarrativeGraphPanel } from '../workspace/narrative/NarrativeGraphPanel';
import { WorldMovementTab } from './WorldMovementTab';
import { emitAppCommand } from '../../utils/commandBus';

type StoryView = 'graph' | 'scenes';

/**
 * Раздел «Сюжет» Библии мира: граф книги и доска движения мира по сценам.
 * Вид переключается подвкладками, по умолчанию открыты сцены.
 */
export const StoryMovementSection: React.FC<{
  book: Book;
  viewRequest?: { view: StoryView; seq: number } | null;
}> = ({ book, viewRequest }) => {
  const [view, setView] = useState<StoryView>('scenes');

  useEffect(() => {
    if (viewRequest?.view) setView(viewRequest.view);
  }, [viewRequest?.seq, viewRequest?.view]);

  return (
    <div className="space-y-4" data-testid="story-movement-tab">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={view}
          onChange={setView}
          ariaLabel="Вид раздела «Сюжет»"
          size="xs"
          semantics="tabs"
          testId="story-view"
          options={[
            { id: 'graph', label: 'Граф', testId: 'story-view-graph' },
            { id: 'scenes', label: 'Сцены', testId: 'story-view-scenes' },
          ]}
        />
      </div>

      {view === 'graph' ? (
        <div role="tabpanel" aria-label="Граф">
          <NarrativeGraphPanel
            book={book}
            onGoToChapter={() => emitAppCommand({ type: 'open-workspace' })}
          />
        </div>
      ) : (
        <div role="tabpanel" aria-label="Сцены">
          <WorldMovementTab book={book} />
        </div>
      )}
    </div>
  );
};
