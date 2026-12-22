import React, { useEffect, useMemo, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { AppErrorBoundary } from '../layout/AppErrorBoundary';
import { useAnalyticsData } from './useAnalyticsData';
import { useDiagnosticsExtra } from './useDiagnosticsExtra';
import { AnalyticsHeader } from './AnalyticsHeader';
import { AnalyticsNav } from './AnalyticsNav';
import {
  visibleAnalyticsSections,
  type AnalyticsSectionId,
} from '../../data/analyticsSections';
import { WritingProgressCard } from './WritingProgressCard';
import { VerdictCard } from './VerdictCard';
import { NextStepCard } from './NextStepCard';
import { DiagnosticsList } from './DiagnosticsList';
import { EditorialCockpitCard } from './EditorialCockpitCard';
import { SuccessCard } from './SuccessCard';
import { StylePassportCard } from './StylePassportCard';
import { PaceCard } from './PaceCard';
import { QualityCard } from './QualityCard';
import { ProseQualityCard } from './ProseQualityCard';
import { EmotionalArcChart } from './EmotionalArcChart';
import { VolumeBalanceCard } from './VolumeBalanceCard';
import { BookSpendCard } from './BookSpendCard';
import { NextChapterEstimateCard } from './NextChapterEstimateCard';
import { ExternalSavingsCard } from './ExternalSavingsCard';
import { LimitationsNote } from './LimitationsNote';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { SECTION_CONTAINER, SECTION_STACK } from '../layout/sectionChrome';
import { cn } from '@/lib/utils';

/**
 * «Аналитика» — слой чтения: ни одного вызова API, ни одной правки текста, ни
 * одного нового ключа хранения. Раздел отвечает на два вопроса: в каких
 * условиях писался текст (условия прогона) и почему глава или книга удалась или
 * просела (реестр причин с уровнем достоверности).
 *
 * Внутри — вертикальный навигатор и одна активная секция, как в «Мире» и
 * «Настройках». Один факт называют одни карточки: коридор объёма и число глав
 * живут в «Обзоре», расход — в «Расходе», причины — в «Причинах уведомлений».
 */

/** Секция под собственной границей ошибок: битый массив глав не уносит раздел. */
const Section: React.FC<{ scope: string; children: React.ReactNode }> = ({ scope, children }) => (
  <AppErrorBoundary variant="panel" scope={scope}>
    <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 motion-reduce:animate-none">
      {children}
    </div>
  </AppErrorBoundary>
);

export const AnalyticsPanel: React.FC<{ focus?: 'diagnostics' | null }> = ({ focus }) => {
  const currentBook = useBookStore(state => state.currentBook);
  const { showAi } = useInterfaceMode();
  const extra = useDiagnosticsExtra(currentBook);
  const data = useAnalyticsData(currentBook, extra);
  const sections = useMemo(() => visibleAnalyticsSections(showAi), [showAi]);
  const [active, setActive] = useState<AnalyticsSectionId>('overview');

  // Deep-link «показать причины» из бейджа уведомлений ведёт сразу в нужную
  // под-вкладку, а не прокручивает длинную страницу.
  useEffect(() => {
    if (focus === 'diagnostics' && showAi) setActive('notifications');
  }, [focus, showAi]);

  // Секция могла стать недоступной при смене режима интерфейса.
  useEffect(() => {
    if (!sections.some(section => section.id === active)) setActive('overview');
  }, [active, sections]);

  if (!currentBook) {
    return (
      <div className="p-12 text-center text-muted-foreground">
        Выберите книгу в менеджере проектов для просмотра аналитики.
      </div>
    );
  }

  const reasonCount = data.groups.reduce((sum, group) => sum + group.issues.length, 0);

  const renderOverview = () => (
    <>
      <Section scope="analytics.progress">
        <WritingProgressCard book={currentBook} />
      </Section>
      <Section scope="analytics.volume">
        <VolumeBalanceCard book={currentBook} medianWords={data.medianWords} range={data.range} />
      </Section>
      <Section scope="analytics.pace">
        <PaceCard rows={data.tempoRows} metrics={data.metrics} heat={data.heat} />
      </Section>
      {showAi && data.limitations.length > 0 && (
        <Section scope="analytics.limitations">
          <LimitationsNote lines={data.limitations} />
        </Section>
      )}
    </>
  );

  const renderNotifications = () => (
    <>
      {data.written > 0 && (
        <Section scope="analytics.verdict">
          <VerdictCard
            scorecard={data.scorecard}
            verdict={data.verdict}
            verdictText={data.verdictText}
          />
        </Section>
      )}
      {data.nextStep && (
        <Section scope="analytics.next-step">
          <NextStepCard step={data.nextStep} />
        </Section>
      )}
      <Section scope="analytics.diagnostics">
        <details
          id="analytics-diagnostics"
          data-testid="analytics-diagnostics"
          className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-zinc-900 marker:content-none dark:text-zinc-100">
            <span>Причины уведомлений</span>
            <span className="text-2xs font-normal tabular-nums text-muted-foreground">
              {reasonCount}
            </span>
          </summary>
          <div className="mt-4">
            <DiagnosticsList groups={data.groups} written={data.written} bare />
          </div>
        </details>
      </Section>
    </>
  );

  const renderQuality = () => (
    <>
      {data.written > 0 && (
        <Section scope="analytics.editorial">
          <EditorialCockpitCard book={currentBook} />
        </Section>
      )}
      {data.topChapters.length > 0 && (
        <Section scope="analytics.success">
          <SuccessCard book={currentBook} top={data.topChapters} />
        </Section>
      )}
      <Section scope="analytics.style">
        <StylePassportCard book={currentBook} />
      </Section>
      {data.quality.points.length > 0 && (
        <Section scope="analytics.quality">
          <QualityCard quality={data.quality} />
        </Section>
      )}
      {data.written > 0 && (
        <Section scope="analytics.prose-quality">
          <ProseQualityCard report={data.proseQuality} />
        </Section>
      )}
      {data.arcPoints.length > 0 && (
        <Section scope="analytics.arc">
          <EmotionalArcChart points={data.arcPoints} plateau={data.arcPlateau} />
        </Section>
      )}
    </>
  );

  const renderSpend = () => (
    <div className="space-y-4">
      <BookSpendCard book={currentBook} />
      <NextChapterEstimateCard book={currentBook} />
      <ExternalSavingsCard book={currentBook} />
    </div>
  );

  return (
    <div className={cn(SECTION_CONTAINER, 'space-y-4')}>
      <Section scope="analytics.header">
        <AnalyticsHeader book={currentBook} />
      </Section>

      <div className="flex min-w-0 flex-col gap-5 xl:flex-row xl:items-start">
        <AnalyticsNav active={active} onSelect={setActive} sections={sections} />
        <div className={cn('min-w-0 flex-1', SECTION_STACK)}>
          {active === 'overview' && renderOverview()}
          {active === 'notifications' && renderNotifications()}
          {active === 'quality' && renderQuality()}
          {active === 'spend' && renderSpend()}
        </div>
      </div>
    </div>
  );
};
