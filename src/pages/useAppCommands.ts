/**
 * Подписка страницы на шину команд.
 *
 * Вынесено из `pages/Index.tsx` по ответственности: каркас страницы держит
 * раскладку и вкладки, а разбор команд шины (deep-link в «Детали», мастер
 * переноса, настройки API, аналитика) — отдельный шов. Благодаря этому
 * `Index` остаётся в бюджете 400 строк при добавлении новых команд.
 *
 * Состояние deep-link тоже живёт здесь: `analyticsFocus` («показать причины»),
 * `settingsFocus` (секция «Настроек») с `settingsEntry` (карточка внутри неё),
 * `newBookRequest` (открыть мастер книги) и
 * `styleSignal` (сигнал для рабочей зоны) — это адреса команд, а не раскладка
 * страницы. Подписка одна на всё время жизни страницы: обработчики читаются из
 * ref, чтобы не переподписываться и не терять накопленную очередь шины.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppTab } from '../components/layout/AppHeader';
import type { ExportKind, TransferTab } from '../components/transfer/TransferWizard';
import type { PromptWorkshopRequest } from '../types/promptWorkshop';
import {
  subscribeAppCommands,
  type BibleDeepLinkTab,
  type DetailsTab,
  type SettingsSection,
} from '../utils/commandBus';

interface AppCommandsHost {
  /** Открыть вкладку раздела «Детали» (пайплайн, мастерская, библиотека…). */
  onOpenDetails: (tab: DetailsTab, workshop: PromptWorkshopRequest | null) => void;
  onMenuTab: (tab: AppTab) => void;
  onOpenTransfer: (tab: TransferTab, kind?: ExportKind) => void;
  onOpenApiSettings: () => void;
  /** Диалог «Статистика токенов» — адрес записи реестра настроек `api-stats`. */
  onOpenApiStats: () => void;
}

interface AppCommandsView {
  /** Секция «Аналитики», к которой надо прокрутить после переключения вкладки. */
  analyticsFocus: 'diagnostics' | null;
  /** Секция «Настроек», к которой надо прокрутить после переключения вкладки. */
  settingsFocus: SettingsSection | null;
  /** Карточка настроек внутри секции (id записи реестра) — адрес из палитры. */
  settingsEntry: string | null;
  /** Счётчик-сигнал «открыть выбор стиля авторов»: диалог живёт в рабочей зоне. */
  styleSignal: number;
  /** Запрос «создать книгу»: мастер живёт в списке книг, открытие — по сигналу. */
  newBookRequest: boolean;
  /** Сигнал отработан: мастер открыт, повторно открывать нечего. */
  consumeNewBookRequest: () => void;
  /** Диалог обложки: один на всё приложение, входы — команды и меню. */
  coverOpen: boolean;
  setCoverOpen: (open: boolean) => void;
  /**
   * Книга, чью обложку правим (`null` — текущая открытая). Приходит из команды
   * карточки в «Проектах»: правка не должна зависеть от открытой книги.
   */
  coverBookId: string | null;
  /** Очередь проб режима отладки: диалог один, входов несколько. */
  debugProbesOpen: boolean;
  setDebugProbesOpen: (open: boolean) => void;
  /** Панель локальных моделей: живёт в каркасе, открывается командой. */
  localModelsOpen: boolean;
  setLocalModelsOpen: (open: boolean) => void;
  /** Deep-link в раздел «Мира» и (необязательно) вид «Сюжета». */
  bibleRequest: {
    tab?: BibleDeepLinkTab;
    storyView?: 'graph' | 'scenes';
    seq: number;
  } | null;
}

export function useAppCommands(host: AppCommandsHost): AppCommandsView {
  const hostRef = useRef(host);
  hostRef.current = host;

  const [analyticsFocus, setAnalyticsFocus] = useState<'diagnostics' | null>(null);
  const [settingsFocus, setSettingsFocus] = useState<SettingsSection | null>(null);
  const [settingsEntry, setSettingsEntry] = useState<string | null>(null);
  const [styleSignal, setStyleSignal] = useState(0);
  const [newBookRequest, setNewBookRequest] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [coverBookId, setCoverBookId] = useState<string | null>(null);
  const [debugProbesOpen, setDebugProbesOpen] = useState(false);
  const [localModelsOpen, setLocalModelsOpen] = useState(false);
  const [bibleRequest, setBibleRequest] = useState<AppCommandsView['bibleRequest']>(null);

  const consumeNewBookRequest = useCallback(() => setNewBookRequest(false), []);

  // Закрытие диалога сбрасывает адрес книги: иначе повторное открытие с меню
  // книги в шапке правила бы не текущую, а прошлую адресованную книгу.
  const setCoverVisibility = useCallback((open: boolean) => {
    setCoverOpen(open);
    if (!open) setCoverBookId(null);
  }, []);

  // Ветки записаны как `command.type === '…'` намеренно: страж
  // `commandBus.test.ts` ищет обработчик команды именно по этой строке.
  useEffect(() => {
    return subscribeAppCommands(command => {
      const current = hostRef.current;
      if (command.type === 'open-agent-tab') {
        // «Для опытных» теперь раздел настроек: сначала открываем его, затем
        // передаём нужную под-вкладку менеджеру помощников.
        setSettingsFocus('advanced');
        setSettingsEntry(null);
        current.onOpenDetails(command.tab, command.workshop ?? null);
      } else if (command.type === 'open-transfer') {
        current.onOpenTransfer(command.tab);
      } else if (command.type === 'open-api-settings') {
        current.onOpenApiSettings();
      } else if (command.type === 'open-api-stats') {
        // Статистика — свой диалог, а не карточка ключей: подпись записи реестра
        // обещает «Запросы, токены и экономия», значит и открываться должно она.
        current.onOpenApiStats();
      } else if (command.type === 'open-workspace') {
        current.onMenuTab('workspace');
      } else if (command.type === 'open-bible') {
        // Фоновая операция закончилась, окно закрыто: «Открыть» приводит туда,
        // где виден результат. Если указан раздел/вид «Сюжета» — открываем его.
        if (command.tab || command.storyView) {
          setBibleRequest(previous => ({
            tab: command.tab,
            storyView: command.storyView,
            seq: (previous?.seq ?? 0) + 1,
          }));
        }
        current.onMenuTab('bible');
      } else if (command.type === 'open-analytics') {
        setAnalyticsFocus(command.focus ?? null);
        current.onMenuTab('analytics');
      } else if (command.type === 'open-style-selector') {
        // Раздел переключаем здесь; сам диалог открывает рабочая зона.
        current.onMenuTab('workspace');
        setStyleSignal(signal => signal + 1);
      } else if (command.type === 'open-settings') {
        // `entry` — карточка внутри раздела: палитра команд ведёт к настройке,
        // а не только к странице.
        setSettingsFocus(command.section ?? null);
        setSettingsEntry(command.entry ?? null);
        current.onMenuTab('settings');
      } else if (command.type === 'open-new-book') {
        // Мастер книги живёт в разделе «Книги»: переключаем раздел и просим
        // список книг открыть мастер, когда он смонтируется.
        setNewBookRequest(true);
        current.onMenuTab('projects');
      } else if (command.type === 'open-cover') {
        // Обложка правится для адресованной книги (`bookId` с карточки в
        // «Проектах») или для текущей. Раздел не переключаем: диалог
        // монтируется в каркасе страницы и открывается поверх любого раздела.
        setCoverBookId(command.bookId ?? null);
        setCoverOpen(true);
      } else if (command.type === 'open-debug-probes') {
        // Пробы — сессия: раздел не переключаем, диалог монтируется в каркасе
        // страницы и открывается поверх любого раздела.
        setDebugProbesOpen(true);
      } else if (command.type === 'open-local-models') {
        // Нативная панель не переключает раздел: она открывается поверх любого,
        // а история тест-чата живёт в её собственном состоянии.
        setLocalModelsOpen(true);
      }
    });
  }, []);

  return {
    analyticsFocus,
    settingsFocus,
    settingsEntry,
    styleSignal,
    newBookRequest,
    consumeNewBookRequest,
    coverOpen,
    setCoverOpen: setCoverVisibility,
    coverBookId,
    debugProbesOpen,
    setDebugProbesOpen,
    localModelsOpen,
    setLocalModelsOpen,
    bibleRequest,
  };
}
