import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { SettingsNav } from '../components/settings/SettingsNav';
import { SettingsSearch } from '../components/settings/SettingsSearch';
import { SettingsSections } from '../components/settings/SettingsSections';
import { useErrorLogEntries } from '../hooks/useErrorLogEntries';
import { useSettingsSearch, type SettingsSearchResult } from '../hooks/useSettingsSearch';
import { countLabel } from '../utils/pluralize';
import { emitAppCommand, type DetailsTab, type SettingsSection } from '../utils/commandBus';
import type { PromptWorkshopRequest } from '../types/promptWorkshop';
import { APP_STAGE_LABEL, APP_VERSION } from '../data/appReleases';
import { SETTINGS_SECTIONS, findSettingsEntry, isSettingsEntryVisible, isSettingsSectionVisible, type SettingsEntry } from '../data/settingsRegistry';
import { useInterfaceMode } from '../hooks/useInterfaceMode';
import { useUpdateStore } from '../stores/useUpdateStore';
import { BRAND } from '../utils/brand';
import { cn } from '@/lib/utils';
import { SectionHeader } from '../components/layout/SectionHeader';
import { SECTION_CONTAINER, SECTION_STACK } from '../components/layout/sectionChrome';

export interface SettingsProps {
  /** Открыть «Ключи и модели API» (диалог живёт на корне приложения). */
  onOpenApiSettings: () => void;
  /** Открыть статистику расходов (если вход доступен). */
  onOpenApiStats?: () => void;
  /** Открыть «Импорт и экспорт». */
  onOpenTransfer: () => void;
  /**
   * Секция, к которой надо подвести пользователя (команда `open-settings` с
   * `section`). Адрес совпадает с `data-testid` блока: `settings-<section>`.
   */
  focus?: SettingsSection | null;
  /**
   * Карточка внутри секции (id записи реестра) — из палитры команд. Секцию,
   * прокрутку и кольцо подсветки страница выводит из записи сама: адрес живёт
   * в реестре, а не в команде.
   */
  focusEntry?: string | null;
  advancedTab?: DetailsTab | null;
  workshopRequest?: PromptWorkshopRequest | null;
  onWorkshopRequestHandled?: () => void;
}

/** Сколько держится кольцо подсветки после перехода из поиска. */
const HIGHLIGHT_MS = 1200;

/**
 * Раздел «Настройки» — одна страница с навигатором и поиском.
 *
 * Раньше настройки жили в четырёх местах и искались перебором: страница с пятью
 * секциями, диалог ключей, вкладка «Детали» и книжные настройки. Теперь слева
 * разделы, справа — только активный раздел, а над содержимым поиск по реестру
 * (`data/settingsRegistry.ts`): одна точка входа отвечает и «где это лежит», и
 * «куда ведёт».
 */
const Settings: React.FC<SettingsProps> = ({
  onOpenApiSettings,
  onOpenApiStats,
  onOpenTransfer,
  focus,
  focusEntry,
  advancedTab,
  workshopRequest,
  onWorkshopRequestHandled,
}) => {
  const errors = useErrorLogEntries();
  const { allowAiConfig, showAi, showExpert, complexity } = useInterfaceMode();
  const visibility = useMemo(
    () => ({ complex: complexity !== 'light', allowAiConfig, showAi, showExpert }),
    [complexity, allowAiConfig, showAi, showExpert]
  );
  const [activeSection, setActiveSection] = useState<SettingsSection>(focus ?? 'interface');
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const rawResults = useSettingsSearch(query);
  const results = useMemo(
    () => rawResults.filter(result => isSettingsEntryVisible(result.entry, visibility)),
    [rawResults, visibility]
  );
  // Точка на бейдже версии: новая версия есть и автор её ещё не отложил.
  const updateAvailable = useUpdateStore(
    state => state.status === 'available' && state.info?.version !== state.skippedVersion
  );

  const activeMeta = useMemo(
    () => SETTINGS_SECTIONS.find(section => section.id === activeSection),
    [activeSection]
  );

  /**
   * Подвести автора к карточке: раздел, прокрутка и кольцо подсветки.
   *
   * Один путь и для поиска на странице, и для deep-link из палитры команд:
   * второй список «куда вести» разошёлся бы с реестром на первой же карточке.
   */
  const focusCard = useCallback((entry: SettingsEntry) => {
    if (!isSettingsEntryVisible(entry, visibility)) return;
    if (entry.route.kind !== 'anchor') return;
    const anchor = entry.route.anchor;
    setActiveSection(entry.section);
    setHighlight(anchor);
    setPendingAnchor(anchor);
    window.setTimeout(
      () => setHighlight(current => (current === anchor ? null : current)),
      HIGHLIGHT_MS
    );
  }, [visibility]);

  // Сложность интерфейса могла смениться, пока открыт технический раздел:
  // уводим в «Вид и чтение», а не оставляем пустую страницу.
  useEffect(() => {
    if (!isSettingsSectionVisible(activeSection, { allowAiConfig, showExpert })) {
      setActiveSection('interface');
    }
  }, [activeSection, allowAiConfig, showExpert]);

  // Deep-link `open-settings` с `section`: открываем нужный раздел и подводим
  // к нему. Один и тот же эффект обслуживает и палитру, и «показать настройку».
  useEffect(() => {
    if (!focus) return;
    if (!isSettingsSectionVisible(focus, { allowAiConfig, showExpert })) {
      setActiveSection('interface');
      return;
    }
    setActiveSection(focus);
    const timer = window.setTimeout(() => {
      document
        .getElementById(`settings-${focus}`)
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focus, allowAiConfig, showExpert]);

  // Deep-link из палитры команд: `entry` — id записи реестра. Раздел и якорь
  // выводит реестр, поэтому добавили карточку — она нашлась и там, и тут.
  useEffect(() => {
    if (!focusEntry) return;
    const entry = findSettingsEntry(focusEntry);
    if (entry) focusCard(entry);
  }, [focusEntry, focusCard]);

  // `/` с любого места страницы фокусирует поиск настроек; `Esc` очищает запрос.
  // `Cmd/Ctrl+K` принадлежит глобальной палитре (см. `pages/Index`): второй
  // обработчик на окне уводил фокус в поиск и открывал два интерфейса сразу.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === '/' && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === 'Escape' && query) setQuery('');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [query]);

  // Прокрутка к карточке — после того, как раздел отрисован.
  useEffect(() => {
    if (!pendingAnchor) return;
    const timer = window.setTimeout(() => {
      document
        .getElementById(pendingAnchor)
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      setPendingAnchor(null);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pendingAnchor, activeSection]);

  /**
   * Выбор результата поиска.
   *
   * Якорь — открыть раздел, прокрутить и подсветить карточку. Команда — не
   * менять раздел, а открыть «Детали» или диалог: там живут агенты и промпты, и
   * дублировать их на странице настроек не нужно.
   */
  const pickResult = useCallback(
    ({ entry }: SettingsSearchResult) => {
      setQuery('');
      if (entry.route.kind === 'command') {
        emitAppCommand(entry.route.command);
        return;
      }
      focusCard(entry);
    },
    [focusCard]
  );

  return (
    <div className={cn(SECTION_CONTAINER, SECTION_STACK)}>
      {/* Шапка раздела: версия дублируется бейджем, чтобы её не искать в конце. */}
      <SectionHeader
        icon={Settings2}
        title={
          <>
            Настройки
            <span
              data-testid="settings-version-badge"
              title={
                updateAvailable
                  ? `${BRAND.name} · версия ${APP_VERSION} · доступно обновление`
                  : `${BRAND.name} · версия ${APP_VERSION} · ${APP_STAGE_LABEL}`
              }
              className="ml-2 inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 align-middle text-2xs font-semibold tabular-nums text-primary dark:bg-primary/15"
            >
              v{APP_VERSION}
              {/* Тихий индикатор: точка вместо модала и тоста. Обновление —
                  не ошибка и не повод перебивать работу автора. */}
              {updateAvailable && (
                <span
                  aria-hidden
                  data-testid="settings-update-dot"
                  className="inline-block h-1.5 w-1.5 rounded-full bg-primary"
                />
              )}
            </span>
          </>
        }
        hint={
          complexity === 'light'
            ? `${BRAND.name} · тема, шрифт рукописи и сохранение книг · поиск — клавиша «/»`
            : `${BRAND.name} · как выглядит приложение, сохранение книг${allowAiConfig ? ' и настройки ИИ' : ''} · поиск — «/», быстрый переход — Ctrl/Cmd+K`
        }
        actions={
          showExpert || errors.length > 0 ? (
          <span
            data-testid="settings-errors-badge"
            className={
              errors.length > 0
                ? 'inline-flex items-center gap-1.5 rounded-full bg-warning/10 px-2.5 py-1 text-2xs font-semibold text-warning'
                : 'inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-2xs font-medium text-muted-foreground dark:bg-zinc-800 dark:text-muted-foreground'
            }
          >
            <span
              aria-hidden
              className={
                errors.length > 0
                  ? 'h-1.5 w-1.5 rounded-full bg-warning'
                  : 'h-1.5 w-1.5 rounded-full bg-zinc-300 dark:bg-zinc-600'
              }
            />
            {errors.length > 0
              ? `В журнале ${countLabel(errors.length, ['запись', 'записи', 'записей'])} за сессию`
              : 'Ошибок за сессию нет'}
          </span>
          ) : undefined
        }
      />

      <div className="flex min-w-0 flex-col gap-5 xl:flex-row xl:items-start">
        <SettingsNav active={activeSection} onSelect={setActiveSection} />

        <div className={cn('min-w-0 flex-1', SECTION_STACK)}>
          <SettingsSearch
            value={query}
            onChange={setQuery}
            results={results}
            onPick={pickResult}
            inputRef={searchRef}
          />

          <section
            id={`settings-${activeSection}`}
            data-testid={`settings-${activeSection}`}
            className="min-w-0 space-y-3"
          >
            {/* Пункт навигатора слева — уже название секции: `h2` дублировал ту
                же фразу вторым голосом. Оставляем его для доступности (`sr-only`),
                а на экране — только пояснение, которое навигатор не показывает. */}
            <header className="space-y-0.5">
              <h2 className="sr-only">{activeMeta?.title ?? 'Настройки'}</h2>
              <p className="text-2xs leading-relaxed text-muted-foreground">{activeMeta?.hint}</p>
            </header>

            <SettingsSections
              section={activeSection}
              highlight={highlight}
              onOpenApiSettings={onOpenApiSettings}
              onOpenApiStats={onOpenApiStats}
              onOpenTransfer={onOpenTransfer}
              advancedTab={advancedTab}
              workshopRequest={workshopRequest}
              onWorkshopRequestHandled={onWorkshopRequestHandled}
            />
          </section>

          {/* Журнал ошибок в шапке считается по этим же записям; на разделе
              «Журнал ошибок» он уже показан выше, поэтому не дублируем. */}
          {activeSection !== 'errors' && errors.length > 0 && (
            <p className="text-2xs text-muted-foreground">
              Записей в журнале: {errors.length}.{' '}
              <button
                type="button"
                className="underline decoration-dotted underline-offset-2 hover:text-primary"
                onClick={() => setActiveSection('errors')}
              >
                Открыть журнал ошибок
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default Settings;
