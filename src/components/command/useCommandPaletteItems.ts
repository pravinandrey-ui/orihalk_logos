import { useMemo } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Bot,
  Check,
  CheckCheck,
  FileText,
  ListTodo,
  MessageSquare,
  PenTool,
  RefreshCw,
  ShieldCheck,
  Star,
  Wand2,
} from 'lucide-react';
import { useBookStore } from '../../stores/useBookStore';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useThemeStore } from '../../stores/useThemeStore';
import { useEditorPrefs } from '../../hooks/useEditorPrefs';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { setEditorPref } from '../../utils/uiPrefs';
import { confirmForgetKeys } from '../settings/forgetKeysAction';
import { emitAppCommand } from '../../utils/commandBus';
import type { AppTab } from '../layout/AppHeader';
import type { Chapter } from '../../types/book';
import type { ExportKind, TransferTab } from '../transfer/TransferWizard';
import {
  buildActionItems,
  buildSectionItems,
  buildSettingsItems,
  type PaletteItem,
} from './paletteActions';

interface UseCommandPaletteItemsOptions {
  activeTab: AppTab;
  zenMode: boolean;
  onSelectTab: (tab: AppTab) => void;
  onOpenApiSettings: () => void;
  onOpenApiStats: () => void;
  /** Открыть мастер «Импорт и экспорт» на нужной вкладке (и типе выгрузки). */
  onOpenTransfer: (tab: TransferTab, kind?: ExportKind) => void;
  onToggleZen: () => void;
}

/**
 * Стабильная пустая ссылка для селектора zustand (v5): `getSnapshot` обязан
 * возвращать одну и ту же ссылку между вызовами, поэтому нельзя использовать
 * литерал `[]` внутри селектора.
 */
const EMPTY_CHAPTERS: Chapter[] = [];

/** Иконки и цвет встроенных агентов в палитре. */
const BUILT_IN_AGENT_LOOK: Record<string, { icon: LucideIcon; className: string }> = {
  outliner: {
    icon: ListTodo,
    className: 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary',
  },
  writer: {
    icon: PenTool,
    className: 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary',
  },
  editor: {
    icon: CheckCheck,
    className: 'border-info/25 bg-info/10 text-info dark:border-info/30 dark:bg-info/15 dark:text-info',
  },
  entityExtractor: {
    icon: RefreshCw,
    className: 'border-success/25 bg-success/10 text-success dark:border-success/30 dark:bg-success/15 dark:text-success',
  },
  continuityChecker: {
    icon: ShieldCheck,
    className: 'border-warning/25 bg-warning/10 text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning',
  },
  betaReader: {
    icon: MessageSquare,
    className: 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary',
  },
  critic: {
    icon: Star,
    className: 'border-danger/25 bg-danger/10 text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger',
  },
  reviser: {
    icon: Wand2,
    className: 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary',
  },
};

/**
 * Собирает плоский список команд палитры из сторов: главы, разделы, агенты
 * (встроенные и свои), действия с книгой и настройки приложения.
 *
 * Разделы, действия и сервисные входы живут в `paletteActions.ts` — там же, где
 * импорт `TABS` из шапки: один реестр разделов на два входа. Состояние (тема,
 * режим редактора, наличие книги и ключа) читается здесь и передаётся в карту
 * готовыми значениями.
 */
export function useCommandPaletteItems(options: UseCommandPaletteItemsOptions): PaletteItem[] {
  const {
    activeTab,
    zenMode,
    onSelectTab,
    onOpenApiSettings,
    onOpenApiStats,
    onOpenTransfer,
    onToggleZen,
  } = options;

  const chapters = useBookStore(state => state.currentBook?.chapters ?? EMPTY_CHAPTERS);
  const currentBookId = useBookStore(state => state.currentBook?.id ?? null);
  const activeChapterId = useBookStore(state => state.activeChapterId);
  const agentConfigs = useAgentConfigs(useBookStore(state => state.currentBook));
  const hasKey = useSettingsStore(state => state.hasKeyForProvider(state.getActiveConfig().provider));
  // Состояние приложения для группы «Настройки и сервис»: подпись тумблера
  // называет текущее значение, поэтому читаем его здесь, а не в `paletteActions`.
  const theme = useThemeStore(state => state.theme);
  const toggleTheme = useThemeStore(state => state.toggleTheme);
  const editorMode = useEditorPrefs().mode;
  const { showAi, allowAiConfig, showExpert } = useInterfaceMode();

  const activeChapter = chapters.find(ch => ch.id === activeChapterId) ?? chapters[0];
  const hasBook = !!currentBookId;
  const hasContent = !!activeChapter?.content?.trim();
  const hasPlan = !!activeChapter?.plan?.trim();

  return useMemo(() => {
    const items: PaletteItem[] = [];
    // Карта навигации собирается внутри мемо: обработчики стабильны, а объект
    // не попадает в зависимости (иначе мемо бесполезно).
    const navigation = {
      activeTab,
      onSelectTab,
      onOpenApiSettings,
      onOpenApiStats,
      onOpenTransfer,
      onToggleZen,
      zenMode,
      hasKey,
      hasBook,
      onOpenNewBook: () => emitAppCommand({ type: 'open-new-book' }),
      onCreateChapter: () => {
        // Глава добавляется тем же путём, что кнопка в дереве глав: стор сам
        // сохраняет книгу и делает новую главу активной.
        onSelectTab('workspace');
        useBookStore.getState().addChapter();
      },
      onForgetKeys: () => void confirmForgetKeys(),
      theme,
      onToggleTheme: toggleTheme,
      editorMode,
      showAi,
      allowAiConfig,
      showExpert,
      onToggleEditorMode: () =>
        setEditorPref('mode', editorMode === 'rich' ? 'markup' : 'rich'),
    };

    // 1. Главы
    for (const chapter of chapters) {
      const isActive = chapter.id === activeChapter?.id;
      items.push({
        id: `chapter:${chapter.id}`,
        group: 'chapters',
        label: chapter.title || `Глава ${chapter.number}`,
        detail: isActive ? 'Текущая глава' : `переключить главу · ${chapter.number}`,
        icon: isActive ? Check : FileText,
        iconClassName: isActive
          ? 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary'
          : undefined,
        keywords: `глава ${chapter.number} ${chapter.title}`,
        run: () => {
          onSelectTab('workspace');
          emitAppCommand({ type: 'switch-chapter', chapterId: chapter.id });
        },
      });
    }

    // 2. Разделы шапки и под-вкладки «Деталей».
    items.push(...buildSectionItems(navigation));

    // 3. Агенты: встроенные (кроме служебных) и свои.
    const agents = showAi
      ? Object.values(agentConfigs)
          .filter(agent => !agent.meta)
          .sort((a, b) => Number(b.builtIn ?? false) - Number(a.builtIn ?? false))
      : [];

    for (const agent of agents) {
      let disabledReason: string | undefined;
      if (!hasBook) disabledReason = 'Нет открытой книги';
      else if (!hasKey) disabledReason = 'Не задан ключ API';

      const mode = agent.inputMode || 'context';
      const needsContent = mode === 'chapter-content';
      const needsPlan = mode === 'plan';

      if (!disabledReason && needsContent && !hasContent) {
        disabledReason = 'В главе ещё нет текста';
      } else if (!disabledReason && needsPlan && !hasPlan) {
        disabledReason = 'У главы ещё нет плана';
      }

      const look = BUILT_IN_AGENT_LOOK[agent.id] ?? {
        icon: Bot,
        className: undefined as string | undefined,
      };

      items.push({
        id: `agent:${agent.id}`,
        group: 'agents',
        label: agent.name,
        detail: disabledReason ?? agent.role,
        icon: look.icon,
        iconClassName: look.className,
        keywords: `агент ${agent.id}`,
        disabled: !!disabledReason,
        disabledReason,
        run: () => {
          if (activeTab !== 'workspace') onSelectTab('workspace');
          emitAppCommand({ type: 'run-agent', agentId: agent.id });
        },
      });
    }

    // 4. Действия с книгой и 5. Настройки и сервис.
    items.push(...buildActionItems(navigation), ...buildSettingsItems(navigation));

    return items;
  }, [
    chapters,
    activeChapter,
    activeTab,
    agentConfigs,
    editorMode,
    hasBook,
    hasContent,
    hasKey,
    hasPlan,
    onOpenApiSettings,
    onOpenApiStats,
    onOpenTransfer,
    onSelectTab,
    onToggleZen,
    theme,
    toggleTheme,
    zenMode,
    showAi,
    allowAiConfig,
    showExpert,
  ]);
}
