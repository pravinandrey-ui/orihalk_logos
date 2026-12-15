import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Info, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import { Book } from '../../types/book';
import { PipelineStage } from '../../types/pipeline';
import {
  PipelineIssue,
  PipelineIssueSeverity,
  validatePipeline,
} from '../../utils/pipelineValidation';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { auditPromptQuality, type QualityIssue } from '../../utils/promptQualityGate';
import { emitAppCommand } from '../../utils/commandBus';

const SEVERITY_ORDER: PipelineIssueSeverity[] = ['error', 'warning', 'info'];

const SEVERITY_META: Record<
  PipelineIssueSeverity,
  { label: string; tone: string; Icon: typeof AlertTriangle }
> = {
  error: {
    label: 'Ошибки',
    tone: 'text-danger',
    Icon: ShieldAlert,
  },
  warning: {
    label: 'Предупреждения',
    tone: 'text-warning',
    Icon: AlertTriangle,
  },
  info: {
    label: 'Подсказки',
    tone: 'text-info',
    Icon: Info,
  },
};

/**
 * Панель ничего не блокирует: кнопки запуска остаются активными, а текст
 * замечания объясняет последствие. Список раскрывается, каждое замечание можно
 * подсветить в списке этапов кнопкой «Показать этап».
 *
 * Подсветка — атрибут `data-highlight`, а не классы на месте: правило живёт в
 * `globals.css`, поэтому рамка и её затухание описаны один раз, а
 * `prefers-reduced-motion` решает, двигать ли строку к центру плавно.
 */
function focusStageRow(stageId: string) {
  const row = document.getElementById(`pipe-stage-${stageId}`);
  if (!row) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  row.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
  row.dataset.highlight = 'true';
  window.setTimeout(() => {
    delete row.dataset.highlight;
  }, 1600);
}

/** Одна формулировка на все места: строка о качестве в шапке и в раскрытии. */
function qualityLine(failed: number, total: number): string {
  return `качество промптов: ${failed} из ${total}`;
}

/**
 * «Здоровье пайплайна»: **один** статус вместо двух.
 *
 * Раньше при здоровом пайплайне сверху висела зелёная плашка «Пайплайн
 * согласован…», а под ней — отдельный блок «Качество промптов» со своим бейджем
 * и семью строками: два голоса об одном состоянии. Теперь три состояния и один
 * раскрыватель:
 *
 *  - всё в порядке — **ничего**. Тихо = хорошо: девять строк служебного текста
 *    уступают место этапам;
 *  - замечания пайплайна — плашка со счётчиками и один шеврон; качество
 *    промптов, если оно не в порядке, живёт **внутри** того же раскрытия своей
 *    строкой, без второго заголовка и второго раскрывателя;
 *  - пайплайн в порядке, качество — нет — одна строка «Пайплайн согласован ·
 *    качество промптов: N из 7» и её проваленные пункты в раскрытии.
 */
export function PipelineHealthPanel({
  stages,
  book,
  onResetRunChannel,
}: {
  stages: PipelineStage[];
  book: Book | null;
  /** Сброс сохранённого канала прогона книги — «Вернуть режимы этапов». */
  onResetRunChannel?: () => void;
}) {
  const configs = useAgentConfigs(book);
  const [expanded, setExpanded] = useState(false);

  // Override-промпты: книга важнее пресета; проверяем и то и другое.
  const overrides = useMemo(() => {
    const map: Record<string, string> = {};
    for (const stage of book?.pipeline?.stages || []) {
      if (stage.systemPromptOverride) map[stage.id] = stage.systemPromptOverride;
    }
    for (const stage of stages) {
      if (!map[stage.id] && stage.systemPromptOverride) {
        map[stage.id] = stage.systemPromptOverride;
      }
    }
    return map;
  }, [book, stages]);

  const health = useMemo(
    () => validatePipeline(stages, configs, book, overrides),
    [stages, configs, book, overrides]
  );

  // Качество промптов смотрит тексты агентов действующего набора, а не этапы:
  // в раскрытие попадают только проваленные пункты.
  const quality = useMemo(() => auditPromptQuality(configs, book), [configs, book]);
  const failedQuality = useMemo(() => quality.filter(issue => !issue.ok), [quality]);

  // Здоровый пайплайн и полное качество — молчим. Подсказки (info) сами по
  // себе поводом занимать панель не являются: они видны, когда панель уже
  // раскрыта из-за настоящего замечания или провала качества промптов.
  const healthy = health.errors === 0 && health.warnings === 0;
  if (healthy && failedQuality.length === 0) return null;

  const grouped = SEVERITY_ORDER.map(severity => ({
    severity,
    items: health.issues.filter(issue => issue.severity === severity),
  })).filter(group => group.items.length > 0);

  return (
    <div
      // Панель — поверхность, а не ещё одна карточка: рамка принадлежит строкам
      // замечаний, иначе внутри области редактирования их было три уровня.
      className="space-y-2 rounded-xl bg-zinc-50/70 p-3 dark:bg-zinc-800/30"
      data-testid="pipeline-health"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-2xs">
          {healthy ? (
            <span className="flex min-w-0 items-center gap-1.5 text-zinc-700 dark:text-zinc-200">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-success" />
              <span className="min-w-0">
                Пайплайн согласован · {qualityLine(failedQuality.length, quality.length)}
              </span>
            </span>
          ) : (
            <>
              <Badge size="sm" variant={health.errors > 0 ? 'danger' : 'muted'}>
                Ошибок: {health.errors}
              </Badge>
              <Badge size="sm" variant={health.warnings > 0 ? 'warning' : 'muted'}>
                Предупреждений: {health.warnings}
              </Badge>
              <Badge size="sm" variant="info">
                Подсказок: {health.infos}
              </Badge>
            </>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setExpanded(value => !value)}
          aria-expanded={expanded}
          className="h-7 gap-1 rounded-lg px-2 text-2xs text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          {expanded ? 'Свернуть' : 'Показать'}
        </Button>
      </div>

      {expanded && (
        <div className="space-y-2.5">
          {grouped.map(group => {
            const meta = SEVERITY_META[group.severity];
            const Icon = meta.Icon;
            return (
              <div key={group.severity} className="space-y-1.5">
                <div className={`flex items-center gap-1.5 text-2xs font-semibold ${meta.tone}`}>
                  <Icon className="h-3.5 w-3.5" />
                  <span>
                    {meta.label}: {group.items.length}
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {group.items.map((issue, index) => (
                    <HealthRow
                      key={`${issue.code}-${issue.stageId ?? 'pipeline'}-${index}`}
                      issue={issue}
                      onResetRunChannel={
                        issue.code === 'run-channel-overrides-stages'
                          ? onResetRunChannel
                          : undefined
                      }
                    />
                  ))}
                </ul>
              </div>
            );
          })}

          {/* Качество промптов — та же строка, что в шапке, и только проваленные
              пункты: «всё в порядке» повторов не заслуживает. */}
          {failedQuality.length > 0 && (
            <div className="space-y-1.5">
              {!healthy && (
                <div className="flex items-center gap-1.5 text-2xs font-semibold text-warning">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>
                    Качество промптов: {failedQuality.length} из {quality.length}
                  </span>
                </div>
              )}
              <PromptQualityIssues issues={failedQuality} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Проваленные пункты качества промптов: только `!issue.ok`.
 *
 * Своего заголовка и своего бейджа у блока нет — их место заняла строка в
 * «Здоровье пайплайна». Каждый пункт уводит к своему агенту: правило живёт в его
 * тексте, и править его нужно там, а не в панели.
 */
function PromptQualityIssues({ issues }: { issues: QualityIssue[] }) {
  return (
    <ul className="space-y-1" data-testid="prompt-quality-issues">
      {issues.map(issue => (
        <li
          key={issue.id}
          data-testid={`prompt-quality-${issue.id}`}
          className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-white px-2 py-1.5 dark:bg-zinc-900/60"
        >
          <div className="flex min-w-0 flex-1 items-start gap-1.5">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-2xs font-semibold text-zinc-700 dark:text-zinc-200">{issue.label}</p>
              <p className="text-2xs leading-snug text-muted-foreground">{issue.hint}</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              emitAppCommand({ type: 'open-agent-tab', tab: 'agents', agentId: issue.agentId })
            }
            data-testid={`prompt-quality-open-${issue.id}`}
            className="h-6 shrink-0 rounded-lg px-2 text-2xs"
          >
            Показать у агента
          </Button>
        </li>
      ))}
    </ul>
  );
}

function HealthRow({
  issue,
  onResetRunChannel,
}: {
  issue: PipelineIssue;
  onResetRunChannel?: () => void;
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-white p-2 dark:bg-zinc-900/60">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-2xs leading-snug text-zinc-700 dark:text-zinc-200">{issue.message}</p>
        {issue.stageLabel && (
          <p className="text-2xs text-muted-foreground">Этап: «{issue.stageLabel}»</p>
        )}
      </div>
      {issue.stageId && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => focusStageRow(issue.stageId!)}
          className="h-6 shrink-0 rounded-lg px-2 text-2xs"
        >
          Показать этап
        </Button>
      )}
      {onResetRunChannel && (
        <Button
          variant="outline"
          size="sm"
          onClick={onResetRunChannel}
          data-testid="pipeline-reset-run-channel"
          className="h-6 shrink-0 rounded-lg px-2 text-2xs"
        >
          Вернуть режимы этапов
        </Button>
      )}
    </li>
  );
}
