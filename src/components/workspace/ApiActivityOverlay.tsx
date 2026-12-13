import React, { useState, useEffect, useRef } from 'react';
import { useApiStatsStore, API_PHASE_LABELS, ApiPhase } from '../../stores/useApiStatsStore';
import { Button } from '../ui/button';
// icon-allow-file: спиннер, «стоп», крестик и шеврон повторяются осознанно — в
// свёрнутой пилюле, в чипе над модалом и в карточке идёт один и тот же запрос,
// то есть один смысл на трёх состояниях одной поверхности.
import { BUSY, CLOSE, COLLAPSE, CPU, ENERGY, LOG, STOP, ZOOM_IN } from '../icons/semantics';
import { cn } from '@/lib/utils';
import { DIALOG_GUARD_ATTR } from '../../utils/dialogGuard';
import { useDialogPresence } from '../../utils/dialogPresence';
import { ExpertOnly } from '../layout/ExpertOnly';
import { activityDetailText } from './apiActivityText';
import {
  ACTIVITY_CARD_WIDTH,
  ACTIVITY_CORNER_BOTTOM,
  ACTIVITY_CORNER_RIGHT,
  ACTIVITY_MODAL_CORNER,
} from './workspaceChrome';

/**
 * Цвет бейджа фазы: ожидание/получение/разбор заметно различаются. Фон — не
 * тот же тон, что текст, а заливка в 15–20%: плотный `/70` делал подпись
 * нечитаемой на собственной подложке.
 */
const PHASE_BADGE_STYLES: Record<ApiPhase, string> = {
  prepare: 'bg-zinc-700/40 text-zinc-100 border-zinc-600/60',
  request: 'bg-zinc-700/40 text-zinc-100 border-zinc-600/60',
  awaiting: 'bg-warning/20 text-warning border-warning/35',
  receiving: 'bg-success/20 text-success border-success/35',
  parsing: 'bg-primary/20 text-primary border-primary/35',
  done: 'bg-success/20 text-success border-success/35',
  error: 'bg-danger/20 text-danger border-danger/35',
  aborted: 'bg-warning/20 text-warning border-warning/35',
};

interface ApiActivityOverlayProps {
  /** Открыть журнал вызовов (окно «Расход токенов и мониторинг API»). */
  onOpenApiStats?: () => void;
}

/**
 * Плашка «Генерация ИИ» — глобальная поверхность вызова: смонтирована и в
 * рабочей зоне (`WorkspaceBody`), и на остальных вкладках (`Index`), поднимается
 * над диалогами (`layer-activity`, 60).
 *
 * **Один угол на все состояния — правый низ, 12px от кромок** (`right-3`,
 * `ACTIVITY_CORNER_BOTTOM`). Плашка больше не «продолжает» колонку контекста:
 * прежние `right-0 xl:right-14` и скругление только слева делали из неё вторую
 * колонку панели, а в 288px строка статуса не уживалась с тремя кнопками.
 * Четыре состояния — свёрнутая пилюля, карточка, чип над модалом, карточка над
 * модалом — стоят в одной точке окна.
 *
 * **Карточка читается пятью рядами**, у каждого своя строка: шапка, агент,
 * живой текст, статус, действия. Общих `justify-between`-строк, где текст и
 * кнопки делили ширину, больше нет — именно они наезжали друг на друга.
 */
export const ApiActivityOverlay: React.FC<ApiActivityOverlayProps> = ({ onOpenApiStats }) => {
  const activeRequest = useApiStatsStore(state => state.activeRequest);
  const abortActiveRequest = useApiStatsStore(state => state.abortActiveRequest);
  const streamBuffer = useApiStatsStore(state => state.streamBuffer);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showStream, setShowStream] = useState(true);
  // Свёрнутая плашка — пилюля: она не закрывает контекст правой панели.
  const [collapsed, setCollapsed] = useState(false);
  // Модальный режим: по умолчанию — компактный чип в том же правом низу.
  // Развёрнутая карточка остаётся доступной по «Развернуть».
  const [modalExpanded, setModalExpanded] = useState(false);
  // «Скрыть» — состояние **сессии** на текущий запрос: в книгу и настройки не
  // пишется, новый запрос показывает плашку снова.
  const [hidden, setHidden] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  // Открытый диалог или лист больше не прячет плашку: вместо этого она
  // становится компактным чипом (см. `ACTIVITY_MODAL_CORNER`). Так автор видит,
  // что запрос идёт, даже когда сам открыл окно стилевых правил.
  const dialogOpen = useDialogPresence();

  // Секундомер идёт от момента старта: `startedAt` — единственное значение из
  // запроса, которое нужно эффекту. Сам объект запроса меняется на каждом чанке
  // стрима, и зависимость от него пересоздавала бы интервал без пользы.
  const startedAt = activeRequest?.startedAt;
  useEffect(() => {
    if (startedAt === undefined) {
      setElapsedSeconds(0);
      return;
    }

    const interval = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);

    return () => clearInterval(interval);
  }, [startedAt]);

  // Новый запрос — снова видимая плашка: «Скрыть» и «Свернуть» относятся к
  // конкретному вызову, а не к приложению.
  const requestId = activeRequest?.id;
  useEffect(() => {
    if (requestId === undefined) return;
    setCollapsed(false);
    setModalExpanded(false);
    setHidden(false);
  }, [requestId]);

  // Живой текст над модалом свёрнут по умолчанию: развёрнутая карточка поверх
  // открытого окна не должна занимать пол-экрана. В рабочей зоне — наоборот,
  // поток виден сразу: ради него плашку и открывают.
  useEffect(() => {
    setShowStream(!dialogOpen);
  }, [dialogOpen]);

  // Автопрокрутка превью стрима вниз
  useEffect(() => {
    if (previewRef.current) {
      previewRef.current.scrollTop = previewRef.current.scrollHeight;
    }
  }, [streamBuffer]);

  if (!activeRequest) return null;
  if (hidden) return null;

  /**
   * Клик по плашке не должен доходить до `DismissableLayer` диалога. Одного
   * `data-dialog-guard` мало: под нагрузкой React успевает заменить узел
   * (свёрнутая пилюля ↔ карточка), и `closest` у отсоединённой цели уже не
   * находит охраняемый слой. Остановка `pointerdown` здесь не зависит от
   * идентичности узла.
   */
  const stopPointer = (event: React.PointerEvent) => event.stopPropagation();

  const formatTimer = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // JSON-агенты стримятся для индикатора прогресса, но сырой JSON в буфер не пишут.
  const isJson = activeRequest.streamFormat === 'json';
  const hasStream = !isJson && activeRequest.isStreaming && streamBuffer.trim().length > 0;
  const preview = streamBuffer.length > 600 ? `…${streamBuffer.slice(-600)}` : streamBuffer;

  const phase: ApiPhase = activeRequest.phase ?? 'prepare';
  const phaseLabel = API_PHASE_LABELS[phase] ?? phase;
  // Единственное место, где сказано «что происходит»: бейдж называет фазу,
  // пояснение — действие. Устаревший `activeRequest.stage` UI не читает.
  const detailText = activityDetailText({
    phase,
    provider: activeRequest.provider,
    responseChars: activeRequest.responseChars,
  });

  /** Свёрнутое состояние рабочей зоны: пилюля в правом нижнем углу. */
  if (collapsed && !dialogOpen) {
    return (
      <div
        className={cn(
          'fixed layer-activity pointer-events-auto animate-in fade-in duration-300',
          ACTIVITY_CORNER_RIGHT,
          ACTIVITY_CORNER_BOTTOM
        )}
        {...{ [DIALOG_GUARD_ATTR]: '' }}
        onPointerDown={stopPointer}
        data-testid="api-activity-overlay"
        data-collapsed="true"
        role="status"
        aria-live="polite"
      >
        <div className="flex h-8 max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-full border border-zinc-700/50 bg-zinc-900/90 pl-2.5 pr-1.5 text-2xs text-white shadow-lg backdrop-blur-md">
          <BUSY className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
          <span className="shrink-0 font-semibold">{phaseLabel}</span>
          <span aria-hidden="true" className="shrink-0 font-mono tabular-nums text-white/70">
            {formatTimer(elapsedSeconds)}
          </span>
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            data-testid="api-activity-expand"
            className="ml-1 h-6 shrink-0 rounded-full px-2 font-medium text-white/90 transition-colors hover:bg-white/10"
          >
            Развернуть
          </button>
        </div>
      </div>
    );
  }

  /**
   * Модальный режим: компактный чип в правом нижнем углу окна — там же, где
   * стоит карточка. По умолчанию над диалогом показывается именно чип: подвал
   * открытого окна занят действиями, и развёрнутая карточка закрыла бы их
   * правую часть. Один клик «Развернуть» открывает карточку, «Свернуть»
   * возвращает чип.
   */
  if (dialogOpen && !modalExpanded) {
    return (
      <div
        className={cn(
          'fixed layer-activity pointer-events-auto animate-in fade-in duration-300',
          ACTIVITY_MODAL_CORNER
        )}
        {...{ [DIALOG_GUARD_ATTR]: '' }}
        onPointerDown={stopPointer}
        data-testid="api-activity-overlay"
        data-compact="true"
        data-modal="true"
        role="status"
        aria-live="polite"
      >
        <div className="flex h-8 max-w-[calc(100vw-1.5rem)] items-center gap-1.5 rounded-full border border-zinc-700/60 bg-zinc-900/95 pl-2.5 pr-1 text-2xs text-white shadow-lg backdrop-blur-md">
          <BUSY className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
          <span className="shrink-0 font-semibold text-primary">Генерация ИИ</span>
          <span className="shrink-0 text-white/40">·</span>
          <span className="min-w-0 truncate text-white/80">{phaseLabel}</span>
          <span aria-hidden="true" className="shrink-0 font-mono tabular-nums text-white/70">
            {formatTimer(elapsedSeconds)}
          </span>
          <button
            type="button"
            onClick={() => setModalExpanded(true)}
            aria-label="Развернуть плашку запроса"
            data-testid="api-activity-expand"
            className="ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <ZOOM_IN className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={abortActiveRequest}
            aria-label="Прервать запрос"
            data-testid="api-activity-abort"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-danger transition-colors hover:bg-danger/15"
          >
            <STOP className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setHidden(true)}
            aria-label="Скрыть плашку до конца запроса"
            data-testid="api-activity-hide"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <CLOSE className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      // `pointer-events-auto` возвращает кликабельность: модальный Radix `Dialog`
      // ставит `body { pointer-events: none }`, и без этого класса кнопки плашки
      // были видны, но не нажимались (клик проваливался в `html`).
      // `data-dialog-guard` гасит этот клик для `DismissableLayer` — иначе он
      // считался бы «кликом снаружи» и закрывал открытый диалог вместе с его
      // локальным состоянием.
      className={cn(
        'fixed layer-activity pointer-events-auto animate-in fade-in slide-in-from-bottom-4 duration-300',
        dialogOpen
          ? ACTIVITY_MODAL_CORNER
          : cn(ACTIVITY_CORNER_RIGHT, ACTIVITY_CORNER_BOTTOM)
      )}
      {...{ [DIALOG_GUARD_ATTR]: '' }}
      onPointerDown={stopPointer}
      data-testid="api-activity-overlay"
      role="status"
      aria-live="polite"
    >
      {/* «Стекло»: полупрозрачная тёмная поверхность с блюром. Она не спорит с
          содержимым под ней, но и не сливается с ним.
          `overflow-x-hidden` — не украшение: вместе с `overflow-y: auto` браузер
          превращает вторую ось в `auto`, и любая строка шире карточки получала
          горизонтальный скролл. Теперь переполнение по ширине невозможно: дети
          ужимаются (`min-w-0`, `truncate`), а высокий живой текст ограничен
          `max-h-40` у собственного блока. */}
      <div
        data-testid="api-activity-card"
        className={cn(
          'flex max-h-[min(60vh,32rem)] flex-col gap-2.5 overflow-y-auto overflow-x-hidden rounded-2xl border border-zinc-700/50 bg-zinc-900/90 p-3 text-white shadow-lg backdrop-blur-md scrollbar-soft',
          ACTIVITY_CARD_WIDTH
        )}
      >
        {/* 1. Шапка: название, таймер, «Свернуть». Точка-пульс и иконка
            `AI_GENERATE` убраны — «запрос идёт» уже показывают спиннер пилюли и
            бейдж фазы, а два индикатора одного состояния спорили друг с другом. */}
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wider text-primary">
            Генерация ИИ
          </span>
          <span aria-hidden="true" className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-mono text-xs font-bold text-primary">
            {formatTimer(elapsedSeconds)}
          </span>
          {/* Смысл один — `COLLAPSE`; поворот задаёт состояние (развёрнута
              плашка или нет), а не второй глиф. В рабочей зоне «Свернуть» уводит
              карточку в пилюлю (во время длинного запроса автору нужен контекст
              главы), над модалом — обратно в чип. */}
          <button
            type="button"
            onClick={() => (dialogOpen ? setModalExpanded(false) : setCollapsed(true))}
            aria-label="Свернуть плашку запроса"
            data-testid="api-activity-collapse"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <COLLAPSE className={cn('h-3.5 w-3.5', !dialogOpen && 'rotate-180')} />
          </button>
        </div>

        {/* 2. Агент и модель: длинные имена ужимаются, а не выталкивают строку. */}
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-white">
            <CPU className="w-4 h-4 shrink-0 text-primary" />
            <span className="min-w-0 truncate">{activeRequest.agentName}</span>
          </div>

          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 font-mono text-2xs text-white/70">
            <ENERGY className="w-3.5 h-3.5 shrink-0 text-warning" />
            <span className="shrink-0 font-semibold uppercase text-white/80">
              {activeRequest.provider}
            </span>
            <span className="shrink-0">•</span>
            <span className="min-w-0 truncate text-white/70">{activeRequest.model}</span>
          </div>
        </div>

        {/* 3. Живой стриминг текста. В модальном режиме свёрнут по умолчанию: над
            диалогом важен статус, а не поток. На узких экранах скрыт совсем —
            карточка не должна закрывать футер открытого диалога.
            Ни спиннера, ни пульсирующей каретки здесь нет: «идёт» говорит бейдж
            фазы, а второй индикатор в том же блоке — это второй ответ на один
            вопрос. */}
        {hasStream && (
          <div className="hidden min-w-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/70 sm:block">
            <button
              onClick={() => setShowStream(v => !v)}
              className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-wider text-primary transition-colors hover:bg-zinc-800/50"
            >
              <span className="min-w-0 truncate">
                Живой текст · {activeRequest.responseChars.toLocaleString()} симв.
              </span>
              <COLLAPSE
                className={cn(
                  'h-3.5 w-3.5 shrink-0 transition-transform',
                  !showStream && '-rotate-90'
                )}
              />
            </button>
            {showStream && (
              <div
                ref={previewRef}
                className="max-h-40 overflow-y-auto overflow-x-hidden px-2.5 pb-2.5 text-2xs leading-relaxed text-zinc-200 whitespace-pre-wrap break-words scrollbar-soft"
              >
                {preview}
              </div>
            )}
          </div>
        )}

        {/* 4. Статус — свой ряд: бейдж фазы (единственное слово фазы на экране) и
            пояснение в одну строку. Именно здесь раньше стояли рядом бейдж,
            устаревший `stage` и кнопки. */}
        <div className="flex min-w-0 items-center gap-1.5 border-t border-zinc-700/50 pt-2">
          <span
            data-testid="api-activity-phase"
            className={cn(
              'shrink-0 rounded-md border px-1.5 py-0.5 text-2xs font-bold uppercase tracking-wider',
              PHASE_BADGE_STYLES[phase] ?? PHASE_BADGE_STYLES.prepare
            )}
          >
            {phaseLabel}
          </span>
          <span className="min-w-0 truncate text-2xs text-white/70" title={detailText}>
            {detailText}
          </span>
        </div>

        {/* 5. Действия — свой ряд, прижатый вправо: кнопки больше не делят ширину
            с текстом статуса, поэтому наложение невозможно. */}
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {/* Журнал вызовов — статистика и стоимость. Над модалом кнопки нет
              вовсе: журнал — второй модал поверх первого. */}
          {onOpenApiStats && !dialogOpen && (
            <ExpertOnly>
              <Button
                size="sm"
                variant="outline"
                onClick={onOpenApiStats}
                className="h-7 gap-1 rounded-xl border-zinc-700 bg-zinc-800/60 px-2.5 text-2xs text-zinc-200 hover:bg-zinc-700 hover:text-white"
              >
                <LOG className="w-3.5 h-3.5" />
                <span>Открыть журнал</span>
              </Button>
            </ExpertOnly>
          )}
          {/* Сплошной красный — только для критических действий вроде удаления.
              Прерывание запроса — обратимое, поэтому outline. */}
          <Button
            size="sm"
            variant="outline"
            onClick={abortActiveRequest}
            data-testid="api-activity-abort"
            className="h-7 gap-1 rounded-xl border-danger/30 px-2.5 text-xs text-danger hover:bg-danger/10 hover:text-danger"
          >
            <STOP className="w-3.5 h-3.5" />
            <span>Прервать</span>
          </Button>
          {dialogOpen && (
            <button
              type="button"
              onClick={() => setHidden(true)}
              aria-label="Скрыть плашку до конца запроса"
              data-testid="api-activity-hide"
              className="flex h-7 w-7 items-center justify-center rounded-xl text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            >
              <CLOSE className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
