import React, { useMemo, useState } from 'react';
import {
  useApiStatsStore,
  ApiCallRecord,
  API_PHASE_LABELS,
} from '../../stores/useApiStatsStore';
import { formatExactTokens, formatTokens, sourceLabel, tokenTitle } from '../../utils/tokenFormat';
import { extractJsonObject } from '../../utils/jsonExtract';
import { showSuccess } from '../../utils/toast';
import { apiJournalFilename, buildApiJournalCsv } from '../../utils/apiStatsCsv';
import { downloadArtifact } from '../../utils/exportHelpers';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { SegmentedControl } from '../ui/segmented-control';
import { cn } from '@/lib/utils';
import {
  Zap,
  Cpu,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Trash2,
  RotateCcw,
  Sparkles,
  ChevronRight,
  FileSpreadsheet,
  ScrollText,
  Braces,
  ListTree,
  ExternalLink,
} from 'lucide-react';

interface ApiStatsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type DetailTab = 'request' | 'response' | 'meta';

const DETAIL_TABS: Array<{ id: DetailTab; label: string; icon: React.ReactNode }> = [
  { id: 'request', label: 'Запрос', icon: <ScrollText className="h-3.5 w-3.5" /> },
  { id: 'response', label: 'Ответ', icon: <Braces className="h-3.5 w-3.5" /> },
  { id: 'meta', label: 'Метаданные', icon: <ListTree className="h-3.5 w-3.5" /> },
];

/** Плашка для старых записей, сохранённых до появления тел запроса/ответа. */
const MissingBodyNotice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
 <div className="rounded-xl bg-zinc-50 p-3 text-2xs text-muted-foreground dark:bg-zinc-800/40 dark:text-muted-foreground">
    {children}
  </div>
);

/** Собирает запрос в моноширинный текст для копирования. */
function requestToText(record: ApiCallRecord): string {
  const r = record.request;
  if (!r) return '';
  const header = [
    `provider: ${r.provider}`,
    `model: ${r.model}`,
    `jsonMode: ${r.jsonMode}`,
    `temperature: ${r.temperature ?? 'не задана'}`,
    `maxTokens: ${r.maxTokens ?? 'без лимита'}`,
    `stream: ${r.stream}`,
  ].join('\n');

  if (r.messages && r.messages.length > 0) {
    const body = r.messages
      .map(m => `--- ${m.role.toUpperCase()} ---\n${m.content}`)
      .join('\n\n');
    return `${header}\n\n${body}`;
  }

  const parts = [header];
  if (r.systemPrompt) parts.push(`--- SYSTEM ---\n${r.systemPrompt}`);
  if (r.userPrompt) parts.push(`--- USER ---\n${r.userPrompt}`);
  return parts.join('\n\n');
}

/** Pretty-JSON, если ответ парсится как JSON-объект. */
function prettyJson(text: string | undefined): { pretty: string; isJson: boolean } {
  if (!text) return { pretty: '', isJson: false };
  const extracted = extractJsonObject(text);
  try {
    return { pretty: JSON.stringify(JSON.parse(extracted), null, 2), isJson: true };
  } catch {
    return { pretty: text, isJson: false };
  }
}

const ParamChip: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <span className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono text-2xs text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300">
    <span className="text-muted-foreground">{label}</span>
    <span className="font-semibold">{value}</span>
  </span>
);

/** Скроллируемый моноширинный блок тела (запрос/ответ). */
const BodyBlock: React.FC<{ text: string; maxHeight?: string }> = ({ text, maxHeight = 'max-h-52' }) => (
  <pre
    className={cn(
      'overflow-auto rounded-xl border border-zinc-200 bg-zinc-50 p-3 font-mono text-2xs leading-relaxed whitespace-pre-wrap break-words text-zinc-700 scrollbar-soft dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300',
      maxHeight
    )}
  >
    {text}
  </pre>
);

const RequestDetails: React.FC<{ record: ApiCallRecord }> = ({ record }) => {
  const r = record.request;
  if (!r) {
    return <MissingBodyNotice>Тело не сохранено (старая запись).</MissingBodyNotice>;
  }

  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Параметры
          </span>
          <CopyButton text={requestToText(record)} variant="ghost" className="text-primary" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <ParamChip label="provider" value={String(r.provider)} />
          <ParamChip label="model" value={r.model} />
          <ParamChip label="jsonMode" value={String(r.jsonMode)} />
          <ParamChip label="temperature" value={r.temperature != null ? String(r.temperature) : '—'} />
          <ParamChip label="maxTokens" value={r.maxTokens != null ? String(r.maxTokens) : 'без лимита'} />
          <ParamChip label="stream" value={String(r.stream)} />
        </div>
      </div>

      {r.messages && r.messages.length > 0 ? (
        <div className="space-y-2">
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Messages ({r.messages.length})
          </span>
          {r.messages.map((m, i) => (
            <div key={i} className="space-y-1">
              <span className="font-mono text-2xs font-bold uppercase text-primary dark:text-primary">
                {m.role}
              </span>
              <BodyBlock text={m.content} maxHeight="max-h-40" />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {r.systemPrompt ? (
            <div className="space-y-1">
              <span className="font-mono text-2xs font-bold uppercase text-primary dark:text-primary">
                System
              </span>
              <BodyBlock text={r.systemPrompt} />
            </div>
          ) : null}
          <div className="space-y-1">
            <span className="font-mono text-2xs font-bold uppercase text-primary dark:text-primary">
              User
            </span>
            <BodyBlock text={r.userPrompt || '—'} />
          </div>
        </div>
      )}
    </div>
  );
};

const ResponseDetails: React.FC<{ record: ApiCallRecord }> = ({ record }) => {
  const parsed = useMemo(() => prettyJson(record.responseText), [record.responseText]);
  const [view, setView] = useState<'text' | 'json'>('text');

  if (!record.responseText) {
    return <MissingBodyNotice>Тело не сохранено (старая запись).</MissingBodyNotice>;
  }

  const body = view === 'json' ? parsed.pretty : record.responseText;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
          <button
            onClick={() => setView('text')}
            className={cn(
              'rounded-lg px-2.5 py-1 text-2xs font-medium transition-colors',
              view === 'text'
                ? 'bg-white text-zinc-800 shadow-sm dark:bg-zinc-950 dark:text-zinc-100'
                : 'text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-300'
            )}
          >
            Текст
          </button>
          <button
            onClick={() => setView('json')}
            disabled={!parsed.isJson}
            title={parsed.isJson ? 'Pretty-print JSON' : 'Ответ не является JSON'}
            className={cn(
              'rounded-lg px-2.5 py-1 text-2xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              view === 'json'
                ? 'bg-white text-zinc-800 shadow-sm dark:bg-zinc-950 dark:text-zinc-100'
                : 'text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-300'
            )}
          >
            JSON
          </button>
        </div>
        <div className="flex items-center gap-2">
          {record.responseTruncated && (
            <span className="rounded-lg bg-warning/10 px-1.5 py-0.5 text-2xs font-semibold text-warning dark:bg-warning/15 dark:text-warning">
              обрезано при сохранении
            </span>
          )}
          <CopyButton text={record.responseText} variant="ghost" className="text-primary" />
        </div>
      </div>
      <BodyBlock text={body} maxHeight="max-h-64" />
    </div>
  );
};

const MetaDetails: React.FC<{ record: ApiCallRecord }> = ({ record }) => {
  const baseAt = record.phases?.[0]?.at ?? record.timestamp;
  return (
    <div className="space-y-3">
      <div>
        <span className="mb-1.5 block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Фазы вызова
        </span>
        {record.phases && record.phases.length > 0 ? (
          <div className="space-y-1">
            {record.phases.map((p, i) => (
              <div
                key={`${p.phase}-${i}`}
                className="flex items-center justify-between rounded-lg bg-zinc-50 px-2.5 py-1.5 text-2xs dark:bg-zinc-800/50"
              >
                <span className="font-medium text-zinc-600 dark:text-zinc-300">
                  {API_PHASE_LABELS[p.phase] ?? p.phase}
                </span>
                <span className="font-mono text-muted-foreground">
                  +{((p.at - baseAt) / 1000).toFixed(2)} сек ·{' '}
                  {new Date(p.at).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <MissingBodyNotice>Фазы не фиксировались (старая запись).</MissingBodyNotice>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-800/50">
          <div className="text-2xs text-muted-foreground">Длительность</div>
          <div className="font-mono text-xs font-bold text-zinc-700 dark:text-zinc-200">
            {(record.durationMs / 1000).toFixed(2)} сек
          </div>
        </div>
        <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-800/50">
          <div className="text-2xs text-muted-foreground">
            {sourceLabel('input')} / {sourceLabel('output')}
          </div>
          <div className="font-mono text-xs font-bold text-zinc-700 dark:text-zinc-200">
            {formatExactTokens(record.promptTokens)} / {formatExactTokens(record.completionTokens)}
          </div>
        </div>
        <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-800/50">
          <div className="text-2xs text-muted-foreground">Токены, {sourceLabel('cache')}</div>
          <div className="font-mono text-xs font-bold text-primary dark:text-primary">
            {record.cachedPromptTokens ? formatExactTokens(record.cachedPromptTokens) : '—'}
          </div>
        </div>
        <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-800/50">
          <div className="text-2xs text-muted-foreground">Всего токенов</div>
          <div className="font-mono text-xs font-bold text-success dark:text-success">
            {formatExactTokens(record.totalTokens)}
          </div>
        </div>
      </div>

      {record.errorMessage && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/10 p-2.5 text-2xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{record.errorMessage}</span>
        </div>
      )}
    </div>
  );
};

const HistoryRow: React.FC<{ record: ApiCallRecord }> = ({ record }) => {
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<DetailTab>('request');

  // Внешний вызов: у него нет ни запроса, ни фаз — показываем компактную строку
  // с агентом, временем и сэкономленными токенами/деньгами.
  if (record.source === 'external') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-success/25 bg-success/10 p-3 text-xs dark:border-success/30 dark:bg-success/15">
        <div className="flex min-w-0 items-center gap-3">
          <ExternalLink className="h-4 w-4 shrink-0 text-success" />
          <div className="min-w-0">
            <div className="truncate font-semibold text-zinc-800 dark:text-zinc-200">
              {record.agentName}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
              {record.chapterNumber != null && (
                <>
                  <span>Глава {record.chapterNumber}</span>
                  <span>•</span>
                </>
              )}
              <Clock className="inline h-3.5 w-3.5" />
              <span>{(record.durationMs / 1000).toFixed(1)} сек</span>
              <span>•</span>
              <span>{new Date(record.timestamp).toLocaleTimeString()}</span>
            </div>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div
            className="font-mono font-bold text-success dark:text-success"
            title={tokenTitle(record.savedTokens ?? record.totalTokens)}
          >
            +{formatTokens(record.savedTokens ?? record.totalTokens)} токенов
          </div>
          <div className="mt-0.5 text-2xs font-semibold text-success dark:text-success">
            мимо API
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/70">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 p-3 text-left text-xs transition-colors hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
      >
        <div className="flex min-w-0 items-center gap-3">
          <ChevronRight
            className={cn(
              'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
              expanded && 'rotate-90'
            )}
          />
          <div className="shrink-0">
            {record.status === 'success' && <CheckCircle2 className="w-4 h-4 text-success" />}
            {record.status === 'aborted' && <XCircle className="w-4 h-4 text-warning" />}
            {record.status === 'error' && <AlertCircle className="w-4 h-4 text-danger" />}
          </div>

          <div className="min-w-0">
            <div className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
              {record.agentName}
            </div>
            <div className="text-2xs text-muted-foreground flex items-center gap-1.5 truncate mt-0.5">
              <span className="font-mono uppercase font-bold text-muted-foreground">{record.provider}</span>
              <span>•</span>
              <span className="truncate">{record.model}</span>
              <span>•</span>
              <Clock className="w-3.5 h-3.5 ml-0.5 inline" />
              <span>{(record.durationMs / 1000).toFixed(1)} сек</span>
            </div>
            {record.errorMessage && !expanded && (
              <div className="text-2xs text-danger dark:text-danger truncate mt-0.5">
                {record.errorMessage}
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0 text-right">
          <div
            className="font-mono font-bold text-zinc-700 dark:text-zinc-300"
            title={record.totalTokens > 0 ? tokenTitle(record.totalTokens) : undefined}
          >
            {record.totalTokens > 0 ? `${formatTokens(record.totalTokens)} токенов` : '—'}
          </div>
          {record.totalTokens > 0 && (
            <div className="text-2xs font-semibold text-muted-foreground mt-0.5 tabular-nums">
              {sourceLabel('input')} {formatTokens(record.promptTokens)} ·{' '}
              {sourceLabel('output')} {formatTokens(record.completionTokens)}
            </div>
          )}
          {record.cachedPromptTokens ? (
            <div className="text-2xs font-semibold text-primary dark:text-primary mt-0.5">
              {sourceLabel('cache')} {formatTokens(record.cachedPromptTokens)}
            </div>
          ) : null}
          <div className="text-2xs text-muted-foreground mt-0.5">
            {new Date(record.timestamp).toLocaleTimeString()}
          </div>
        </div>
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-zinc-200/80 p-3 dark:border-zinc-800">
          <SegmentedControl
            value={tab}
            onChange={setTab}
            ariaLabel="Детали записи"
            size="sm"
            semantics="tabs"
            fill
            options={DETAIL_TABS.map(t => ({ id: t.id, label: t.label, icon: t.icon }))}
          />

          {tab === 'request' && <RequestDetails record={record} />}
          {tab === 'response' && <ResponseDetails record={record} />}
          {tab === 'meta' && <MetaDetails record={record} />}
        </div>
      )}
    </div>
  );
};

export const ApiStatsDialog: React.FC<ApiStatsDialogProps> = ({ open, onOpenChange }) => {
  const totalRequests = useApiStatsStore(state => state.totalRequests);
  const successfulRequests = useApiStatsStore(state => state.successfulRequests);
  const failedRequests = useApiStatsStore(state => state.failedRequests);
  const promptTokens = useApiStatsStore(state => state.promptTokens);
  const completionTokens = useApiStatsStore(state => state.completionTokens);
  const totalTokens = useApiStatsStore(state => state.totalTokens);
  const cachedPromptTokens = useApiStatsStore(state => state.cachedPromptTokens);
  const savedTokens = useApiStatsStore(state => state.savedTokens);
  const history = useApiStatsStore(state => state.history);
  const externalRequests = useApiStatsStore(state => state.externalRequests);
  const externalTokens = useApiStatsStore(state => state.externalTokens);
  const externalSavedTokens = useApiStatsStore(state => state.externalSavedTokens);
  const clearHistory = useApiStatsStore(state => state.clearHistory);
  const resetStats = useApiStatsStore(state => state.resetStats);

  const [sourceFilter, setSourceFilter] = useState<'all' | 'api' | 'external'>('all');
  const filteredHistory = history.filter(
    entry => sourceFilter === 'all' || (entry.source ?? 'api') === sourceFilter
  );
  // «Всего сэкономлено» = кэш префикса + этапы, выполненные во внешних чатах.
  // Обе части и так в токенах: денег в статистике больше нет.
  const totalSavedTokens = savedTokens + externalSavedTokens;
  const sourceTabs: Array<{ id: 'all' | 'api' | 'external'; label: string; count: number }> = [
    { id: 'all', label: 'Все', count: history.length },
    { id: 'api', label: 'API', count: history.filter(r => (r.source ?? 'api') === 'api').length },
    {
      id: 'external',
      label: 'Внешние чаты',
      count: history.filter(r => r.source === 'external').length,
    },
  ];

  /** Выгрузка текущего среза журнала: CSV с `;` и BOM открывается в Excel как есть. */
  const exportCsv = () => {
    downloadArtifact({
      content: buildApiJournalCsv(filteredHistory),
      filename: apiJournalFilename(),
      mime: 'text/csv',
    });
    showSuccess(
      filteredHistory.length > 0
        ? `Выгружено записей: ${filteredHistory.length}`
        : 'Журнал пуст — в файл попала только шапка'
    );
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      title={
        <span className="flex items-center gap-2">
          <Zap className="w-5 h-5 text-warning fill-warning" />
          <span>Расход ИИ</span>
        </span>
      }
      description="Токены — это единицы, в которых поставщик ИИ считает объём запроса и ответа; деньги списывает ваш провайдер по своему тарифу. Здесь видно, сколько ушло на вход, ответ и кэш."
      headerActions={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={resetStats}
            className="h-8 rounded-xl text-xs gap-1 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Сбросить счетчики</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={clearHistory}
            className="h-8 rounded-xl text-xs gap-1 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <Trash2 className="w-3.5 h-3.5 text-danger" />
            <span>Очистить лог</span>
          </Button>
        </>
      }
    >
      {/* Сводные карточки метрик: только токены — вход, ответ, всего, кэш.
          Денег нет: разные модели стоят по-разному, и любая сумма в валюте была
          бы оценкой, которая врёт в обе стороны. */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
        <div className="p-3.5 rounded-2xl bg-primary/10 dark:bg-primary/15 border border-primary/25 dark:border-primary/30">
          <div className="text-2xs font-medium text-primary dark:text-primary flex items-center gap-1">
            <Zap className="w-3.5 h-3.5" />
            <span>Токены {sourceLabel('input')}а</span>
          </div>
          <div
            className="text-xl font-black text-primary dark:text-primary mt-1"
            title={tokenTitle(promptTokens)}
          >
            {formatTokens(promptTokens)}
          </div>
          <div className="text-2xs text-primary/80 dark:text-primary mt-0.5">
            контекст, план, замечания
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-success/10 dark:bg-success/15 border border-success/25 dark:border-success/30">
          <div className="text-2xs font-medium text-success dark:text-success flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Токены {sourceLabel('output')}а</span>
          </div>
          <div
            className="text-xl font-black text-success dark:text-success mt-1"
            title={tokenTitle(completionTokens)}
          >
            {formatTokens(completionTokens)}
          </div>
          <div className="text-2xs text-success/80 dark:text-success mt-0.5">
            проза и JSON-ответы
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-800">
          <div className="text-2xs font-medium text-zinc-600 dark:text-muted-foreground flex items-center gap-1">
            <Cpu className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Всего токенов</span>
          </div>
          <div
            className="text-xl font-black text-zinc-900 dark:text-zinc-100 mt-1"
            title={tokenTitle(totalTokens)}
          >
            {formatTokens(totalTokens)}
          </div>
          <div className="text-2xs text-muted-foreground mt-0.5">
            ср. токенов на запрос:{' '}
            {successfulRequests > 0 ? formatTokens(totalTokens / successfulRequests) : 0}
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-primary/5 dark:bg-primary/10 border border-primary/20 dark:border-primary/25">
          <div className="text-2xs font-medium text-primary dark:text-primary flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Попало в {sourceLabel('cache')}</span>
          </div>
          <div
            className="text-xl font-black text-primary dark:text-primary mt-1"
            title={tokenTitle(cachedPromptTokens)}
          >
            {formatTokens(cachedPromptTokens)}
          </div>
          <div className="text-2xs text-primary/80 dark:text-primary mt-0.5">
            запросов: {successfulRequests} из {totalRequests} · сбоев: {failedRequests}
          </div>
        </div>
      </div>

      {/* Экономия токенов: кэш префикса + этапы во внешних бесплатных чатах */}
      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-success/25 bg-success/10 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-success/30 dark:bg-success/15">
        <div className="flex items-center gap-2 text-2xs font-medium text-success dark:text-success">
          <Sparkles className="w-3.5 h-3.5" />
          <span title={tokenTitle(totalSavedTokens)}>
            Всего сэкономлено: {formatTokens(totalSavedTokens)} токенов
          </span>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-2xs text-success/80 dark:text-success">
              {sourceLabel('cache')} префикса
            </div>
            <div
              className="font-mono text-sm font-bold text-success dark:text-success"
              title={tokenTitle(cachedPromptTokens)}
            >
              {formatTokens(cachedPromptTokens)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-2xs text-success/80 dark:text-success">
              Внешние чаты · {externalRequests}
            </div>
            <div
              className="font-mono text-sm font-bold text-success dark:text-success"
              title={tokenTitle(externalTokens)}
            >
              {formatTokens(externalTokens)}
            </div>
          </div>
        </div>
      </div>

      {/* История недавних запросов */}
      <div className="flex flex-1 flex-col min-h-0 border-t border-zinc-200/80 dark:border-zinc-800 pt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-zinc-700 dark:text-zinc-300">
          <span>Журнал последних вызовов ({history.length})</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-zinc-100 p-0.5 dark:bg-zinc-800/60">
            {sourceTabs.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSourceFilter(t.id)}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-2xs font-semibold transition-colors',
                  sourceFilter === t.id
                    ? 'bg-white text-zinc-800 shadow-sm dark:bg-zinc-950 dark:text-zinc-100'
                    : 'text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-300'
                )}
              >
                {t.label}
                <span className="ml-1 text-2xs font-normal text-muted-foreground">{t.count}</span>
              </button>
            ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              data-testid="api-journal-csv"
              title="Выгрузить текущий срез журнала в CSV (Excel)"
              className="h-7 gap-1 rounded-lg border-zinc-200 text-2xs dark:border-zinc-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-success" />
              CSV
            </Button>
          </div>
        </div>

        <div className="max-h-[48vh] flex-1 space-y-2 overflow-y-auto pr-1 scrollbar-soft">
          {filteredHistory.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              {history.length === 0
                ? 'Запросов к нейросетям пока не совершалось. Запустите любого агента для тестирования.'
                : 'В этой вкладке пока нет записей.'}
            </div>
          ) : (
            filteredHistory.map(rec => <HistoryRow key={rec.id} record={rec} />)
          )}
        </div>
        <div className="mt-2 text-2xs font-normal text-muted-foreground">
          Клик по строке API раскрывает запрос, ответ и фазы. Внешние этапы показаны компактно.
        </div>
      </div>
    </ModalShell>
  );
};
