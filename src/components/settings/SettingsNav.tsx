import React from 'react';
import {
  Bug,
  FolderSync,
  Info,
  KeyRound,
  SlidersHorizontal,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { SettingsSection } from '../../utils/commandBus';
import { SETTINGS_SECTIONS, isSettingsSectionVisible } from '../../data/settingsRegistry';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

const SECTION_ICONS: Record<SettingsSection, LucideIcon> = {
  interface: SlidersHorizontal,
  service: KeyRound,
  storage: FolderSync,
  advanced: Wrench,
  errors: Bug,
  about: Info,
};

interface SettingsNavProps {
  active: SettingsSection;
  onSelect: (section: SettingsSection) => void;
}

/**
 * Навигатор разделов настроек.
 *
 * До `xl` — **сетка плиток** (2 колонки, три строки), на `xl` и шире —
 * вертикальная колонка 216px. Раньше здесь была горизонтальная лента с
 * `overflow-x-auto`: она тянула за собой горизонтальный скролл у всей страницы, и
 * на телефоне настройки «ездили» влево-вправо. Сетка не прокручивается вообще —
 * все шесть разделов видны сразу, подпись переносится на вторую строку
 * (`line-clamp-2`), а не режется.
 */
const SECONDARY_SECTIONS = new Set<SettingsSection>(['advanced', 'errors', 'about']);

export const SettingsNav: React.FC<SettingsNavProps> = ({ active, onSelect }) => {
  const { allowAiConfig, showExpert } = useInterfaceMode();
  const visibleSections = SETTINGS_SECTIONS.filter(section =>
    isSettingsSectionVisible(section.id, { allowAiConfig, showExpert })
  );
  const renderButton = (section: (typeof SETTINGS_SECTIONS)[number], secondary = false) => {
    const Icon = SECTION_ICONS[section.id];
    const isActive = section.id === active;
    return (
      <button
        key={section.id}
        type="button"
        data-testid={`settings-nav-${section.id}`}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => onSelect(section.id)}
        title={section.hint}
        className={cn(
          'flex min-w-0 items-start gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
          isActive
            ? 'border-primary/30 bg-zinc-50 text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
            : secondary
              ? 'border-transparent text-muted-foreground/90 hover:bg-zinc-50 hover:text-zinc-900 dark:hover:bg-zinc-900/60 dark:hover:text-zinc-100'
              : 'border-transparent text-muted-foreground hover:bg-zinc-50 hover:text-zinc-900 dark:hover:bg-zinc-900/60 dark:hover:text-zinc-100'
        )}
      >
        <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', isActive ? 'text-primary' : '')} />
        <span className="line-clamp-2 min-w-0 break-words leading-snug">{section.title}</span>
      </button>
    );
  };
  const primary = visibleSections.filter(section => !SECONDARY_SECTIONS.has(section.id));
  const secondary = visibleSections.filter(section => SECONDARY_SECTIONS.has(section.id));
  return (
    <nav
      aria-label="Разделы настроек"
      data-testid="settings-nav"
      className="grid min-w-0 grid-cols-2 gap-1.5 sm:grid-cols-3 xl:sticky xl:top-4 xl:flex xl:w-[216px] xl:shrink-0 xl:flex-col xl:gap-1"
    >
      {primary.map(section => renderButton(section))}
      {secondary.length > 0 && (
        <>
          <span
            aria-hidden
            className="col-span-full my-1 hidden h-px bg-zinc-200/80 xl:block dark:bg-zinc-800/80"
          />
          <span className="col-span-full px-2 pb-0.5 pt-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground xl:block">
            Опытным и служебное
          </span>
          {secondary.map(section => renderButton(section, true))}
        </>
      )}
    </nav>
  );
};
