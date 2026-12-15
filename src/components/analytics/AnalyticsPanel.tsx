import React, { useEffect } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { AppErrorBoundary } from '../layout/AppErrorBoundary';
import { useAnalyticsData } from './useAnalyticsData';
import { useDiagnosticsExtra } from './useDiagnosticsExtra';
import { AnalyticsHeader } from './AnalyticsHeader';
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

/**
 * «Аналитика» — слой чтения: ни одного вызова API, ни одной правки текста, ни
 * одного нового ключа хранения. Раздел отвечает на два вопроса: в каких
 * условиях писался текст (условия прогона) и почему глава или книга удалась или
 * просела (реестр причин с уровнем достоверности).
 *
 * Порядок секций — от общего к частному: паспорт → вердикт → следующий шаг →
 * причины → успех → стиль → темп → качество → клише и повторы → арка → объём →
 * расход → ограничения. Один факт называют одни карточки: коридор объёма и число
 * глав живут в «Объёме», расход — в «Расходе по книге», порог качества — в
 * «Качестве», а симптомы прозы — в «Клише и повторах».
 */

/** Секция под собственной границей ошибок: битый массив глав не уносит раздел. */
const Section: React.FC<{ scope: string; index: number; children: React.ReactNode }> = ({
  scope,
  index,
  children,
}) => (
  <AppErrorBoundary variant="panel" scope={scope}>
    <div
      className="animate-in fade-in slide-in-from-bottom-2 duration-300 motion-reduce:animate-none"
      style={{ animationDelay: `${index * 40}ms`, animationFillMode: 'backwards' }}
    >
      {children}
    </div>
  </AppErrorBoundary>
);

export const AnalyticsPanel: React.FC<{ focus?: 'diagnostics' | null }> = ({ focus }) => {
  const currentBook = useBookStore(state => state.currentBook);
  const extra = useDiagnosticsExtra(currentBook);
  const data = useAnalyticsData(currentBook, extra);

  // Deep-link «показать причины» из бейджа рабочей зоны.
  useEffect(() => {
    if (focus !== 'diagnostics') return;
    const timer = window.setTimeout(() => {
      document
        .getElementById('analytics-diagnostics')
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focus]);

  if (!currentBook) {
    return (
      <div className="p-12 text-center text-muted-foreground">
        Выберите книгу в менеджере проектов для просмотра аналитики.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <Section scope="analytics.header" index={0}>
        <AnalyticsHeader book={currentBook} />
      </Section>

      <Section scope="analytics.verdict" index={1}>
        <VerdictCard
          scorecard={data.scorecard}
          verdict={data.verdict}
          verdictText={data.verdictText}
        />
      </Section>

      <Section scope="analytics.next-step" index={2}>
        <NextStepCard step={data.nextStep} />
      </Section>

      <Section scope="analytics.diagnostics" index={3}>
        <DiagnosticsList groups={data.groups} written={data.written} />
      </Section>

      <Section scope="analytics.editorial" index={4}>
        <EditorialCockpitCard book={currentBook} />
      </Section>

      <Section scope="analytics.success" index={5}>
        <SuccessCard book={currentBook} top={data.topChapters} />
      </Section>

      <Section scope="analytics.style" index={6}>
        <StylePassportCard book={currentBook} />
      </Section>

      <Section scope="analytics.pace" index={7}>
        <PaceCard rows={data.tempoRows} metrics={data.metrics} heat={data.heat} />
      </Section>

      <Section scope="analytics.quality" index={8}>
        <QualityCard quality={data.quality} />
      </Section>

      <Section scope="analytics.prose-quality" index={9}>
        <ProseQualityCard report={data.proseQuality} />
      </Section>

      <Section scope="analytics.arc" index={10}>
        <EmotionalArcChart points={data.arcPoints} plateau={data.arcPlateau} />
      </Section>

      <Section scope="analytics.volume" index={11}>
        <VolumeBalanceCard book={currentBook} medianWords={data.medianWords} range={data.range} />
      </Section>

      <Section scope="analytics.spend" index={12}>
        <div className="space-y-4">
          <BookSpendCard book={currentBook} />
          <NextChapterEstimateCard book={currentBook} />
          <ExternalSavingsCard book={currentBook} />
        </div>
      </Section>

      <Section scope="analytics.limitations" index={13}>
        <LimitationsNote lines={data.limitations} />
      </Section>
    </div>
  );
};
