import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { SegmentedControl } from '../ui/segmented-control';
import { Switch } from '../ui/switch';
import { useEmbeddedChatStore } from '../../stores/useEmbeddedChatStore';
import { useChatDockLayout } from '../../hooks/useChatDockLayout';
import { getDesktopChatBridge } from '../../utils/desktopChat';
import { showError, showSuccess } from '../../utils/toast';
import { EXTERNAL_CHATS, CUSTOM_CHAT_ID } from '../../data/externalChats';
import {
  CHAT_UA_PRESET_LABELS,
  applyChatBrowserProfileToAll,
  defaultChatBrowserProfile,
  getChatBrowserProfile,
  normalizeChatBrowserProfile,
  type ChatBrowserProfile,
  type ChatUaPreset,
} from '../../utils/chatBrowserProfile';
import {
  alignCustomUserAgent,
  detectChatUaPlatform,
  generateChatEnvironment,
  generateChatUserAgent,
  parseChatUserAgent,
  presetChatBrowserProfile,
  userAgentForChatProfile,
  type ChatUaBrowser,
} from '../../utils/chatUaProfiles';

const PRESET_OPTIONS: Array<{ id: ChatUaPreset; label: string }> = (
  Object.keys(CHAT_UA_PRESET_LABELS) as ChatUaPreset[]
).map(id => ({ id, label: CHAT_UA_PRESET_LABELS[id] }));

const ALL_IDS = [...EXTERNAL_CHATS.map(chat => chat.id), CUSTOM_CHAT_ID];

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {children}
      {hint && <span className="block text-2xs leading-relaxed text-muted-foreground">{hint}</span>}
    </label>
  );
}

/**
 * «Браузер чатов»: представление встроенного браузера и входы.
 *
 * Профиль — привычка устройства: одна запись на чат, но настройка по умолчанию
 * применяется ко всем. Здесь же удаляются сохранённые cookies/site data — это
 * единственный UI-вход к `chat:forget`/`chat:forget-all`.
 */
export const ChatBrowserSettingsCard: React.FC<{ compact?: boolean; showHeading?: boolean }> = ({
  compact = false,
  showHeading = true,
}) => {
  // Карточка — про открытый чат, а не про первую запись реестра: иначе правки
  // «Браузера чатов» применялись к чьему-то чужому профилю.
  const initialChatId = useEmbeddedChatStore.getState().chatId;
  const [profile, setProfile] = useState<ChatBrowserProfile>(() =>
    normalizeChatBrowserProfile(getChatBrowserProfile(initialChatId ?? CUSTOM_CHAT_ID))
  );
  const [browser, setBrowser] = useState<ChatUaBrowser>('chrome');
  const [environmentVariant, setEnvironmentVariant] = useState(0);
  const [stats, setStats] = useState<Array<{ id: string; cookies: number }>>([]);
  const [environment, setEnvironment] = useState<Record<string, unknown> | null>(null);
  const chatId = useEmbeddedChatStore(state => state.chatId);
  const syncedChatId = useRef(initialChatId);
  const applyProfile = useEmbeddedChatStore(state => state.applyProfile);
  const closeChat = useEmbeddedChatStore(state => state.close);
  const { docked } = useChatDockLayout();
  const bridge = getDesktopChatBridge();

  const refreshStats = useCallback(() => {
    if (!bridge) return;
    void bridge.chat.profiles(ALL_IDS).then(setStats).catch(() => setStats([]));
  }, [bridge]);

  const refreshEnvironment = useCallback(() => {
    if (!bridge || !chatId) {
      setEnvironment(null);
      return;
    }
    void bridge.chat.environment(chatId).then(setEnvironment).catch(() => setEnvironment(null));
  }, [bridge, chatId]);

  useEffect(() => {
    if (chatId !== syncedChatId.current) {
      syncedChatId.current = chatId;
      const next = normalizeChatBrowserProfile(getChatBrowserProfile(chatId ?? CUSTOM_CHAT_ID));
      setProfile(next);
      // Генератор должен продолжать выбранный браузер открытого чата, а не
      // молча переключаться на Chrome после смены chatId.
      if (next.userAgent) setBrowser(parseChatUserAgent(next.userAgent).browser);
      setEnvironmentVariant(0);
    }
    refreshStats();
    refreshEnvironment();
  }, [chatId, refreshEnvironment, refreshStats]);

  const withCookies = useMemo(
    () => stats.filter(item => item.cookies > 0),
    [stats]
  );

  /** Правка поля, не меняющая окружение: UA трогаем только вручную. */
  const patch = (next: Partial<ChatBrowserProfile>) =>
    setProfile(prev => normalizeChatBrowserProfile({ ...prev, ...next }));

  /** Правка окружения: preset больше не описывает профиль → custom + согласованный UA. */
  const patchEnvironment = (next: Partial<ChatBrowserProfile>) =>
    setProfile(prev => {
      const merged = normalizeChatBrowserProfile({ ...prev, ...next });
      // Правка любого поля при пресете ломает его «честность» — в том числе у
      // «Как в системе», иначе форма правит окружение, которого в main нет.
      if (merged.preset === 'system') {
        merged.userAgent = generateChatUserAgent({
          platform: detectChatUaPlatform(merged),
          browser,
        });
      }
      // В custom пересобираем UA только при смене Platform, не затирая
      // введённый вручную; при смене ОС выравнивается весь паспорт.
      return merged.preset !== 'custom' || next.platform !== undefined
        ? alignCustomUserAgent(merged)
        : merged;
    });

  const selectPreset = (preset: ChatUaPreset) => {
    if (preset === 'windows' || preset === 'mac') {
      setProfile(presetChatBrowserProfile(preset));
      return;
    }
    setProfile(prev =>
      normalizeChatBrowserProfile({
        ...prev,
        preset,
        userAgent:
          preset === 'custom'
            ? prev.userAgent || generateChatUserAgent({ platform: detectChatUaPlatform(prev), browser })
            : '',
      })
    );
  };

  const generateUa = () =>
    setProfile(prev => {
      const platform = detectChatUaPlatform(prev);
      return normalizeChatBrowserProfile({
        ...prev,
        preset: 'custom',
        platform: platform === 'mac' ? 'MacIntel' : 'Win32',
        userAgent: generateChatUserAgent({ platform, browser }),
      });
    });

  const generateEnvironment = () => {
    const platform = detectChatUaPlatform(profile);
    setProfile(
      generateChatEnvironment({ platform, browser, variant: environmentVariant })
    );
    setEnvironmentVariant(value => value + 1);
  };

  const save = async () => {
    const normalized = normalizeChatBrowserProfile(profile);
    applyChatBrowserProfileToAll(ALL_IDS, normalized);
    // Применить к открытому чату сразу. Только через стор: прямое обращение к
    // bridge.open/openCustom рассинхронизирует chatId/customUrl панели и view.
    if (chatId) await applyProfile();
    showSuccess('Представление браузера сохранено');
    refreshStats();
  };

  const forget = async (id: string) => {
    if (!bridge) return;
    const result = await bridge.chat.forget(id);
    if (!result.ok) {
      showError(result.reason || 'Не удалось удалить вход.');
      return;
    }
    if (chatId === id) closeChat();
    showSuccess('Данные входа удалены');
    refreshStats();
  };

  const forgetAll = async () => {
    if (!bridge) return;
    const result = await bridge.chat.forgetAll(ALL_IDS);
    if (!result.ok) {
      showError('Не удалось удалить данные всех чатов.');
      return;
    }
    if (chatId) closeChat();
    showSuccess('Все данные чатов удалены');
    refreshStats();
  };

  const desktop = Boolean(bridge);

  return (
    <div className="min-w-0 space-y-4" data-testid="chat-browser-profile-card">
      <section className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        {/* Действие в шапке и остаётся на виду, когда поля карточки ушли вверх:
            «Сохранить и применить» не требует прокрутки к самому низу. */}
        <header className="sticky top-0 z-10 -mx-5 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 bg-white/95 px-5 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
          <div className="min-w-0 flex-1">
            {showHeading && (
              <>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Браузер чатов
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Как встроенный браузер представляется сайтам: окружение, язык, часовой пояс и
                  WebGL. Профиль применяется ко всем чатам и не попадает в бэкап книги.
                </p>
                <span className="mt-1 block text-2xs text-muted-foreground">
                  {dockHint(docked, desktop)}
                </span>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              onClick={() => void save()}
              data-testid="chat-browser-save"
              className="rounded-xl text-xs"
            >
              Сохранить и применить
            </Button>
            <Button
              variant="outline"
              onClick={() => setProfile(defaultChatBrowserProfile())}
              data-testid="chat-browser-reset"
              className="rounded-xl text-xs"
            >
              Сбросить
            </Button>
          </div>
        </header>

        <div className={compact ? 'mt-4 space-y-3' : 'mt-4 grid gap-3 sm:grid-cols-2'}>
          <div className={compact ? '' : 'sm:col-span-2'}>
            <Field label="Представление">
              <SegmentedControl<ChatUaPreset>
                value={profile.preset}
                onChange={selectPreset}
                ariaLabel="Представление браузера"
                size="sm"
                fill
                options={PRESET_OPTIONS}
              />
            </Field>
          </div>

          {profile.preset === 'custom' && (
            <div className={compact ? 'space-y-3' : 'space-y-3 sm:col-span-2'}>
              <Field label="Браузер для генерации">
                <SegmentedControl<ChatUaBrowser>
                  value={browser}
                  onChange={setBrowser}
                  ariaLabel="Браузер для генерации"
                  size="sm"
                  testId="chat-browser-generator-browser"
                  options={[
                    { id: 'chrome', label: 'Chrome' },
                    { id: 'edge', label: 'Edge' },
                  ]}
                />
              </Field>
              <Field label="User-agent" hint="Сгенерировать под выбранные Platform и браузер">
                <Input
                  value={profile.userAgent}
                  onChange={event => patch({ userAgent: event.target.value })}
                  placeholder="Mozilla/5.0 …"
                  className="h-8 font-mono text-2xs"
                  data-testid="chat-browser-user-agent"
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={generateUa}
                  data-testid="chat-browser-generate-ua"
                  className="rounded-lg text-2xs"
                >
                  Сгенерировать UA
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={generateEnvironment}
                  data-testid="chat-browser-generate-env"
                  className="rounded-lg text-2xs"
                >
                  Сгенерировать окружение
                </Button>
              </div>
            </div>
          )}

          <Field label="Platform" hint="navigator.platform: Win32 или MacIntel">
            <Input
              value={profile.platform}
              onChange={event => patchEnvironment({ platform: event.target.value })}
              className="h-8 text-xs"
              data-testid="chat-browser-platform"
            />
          </Field>
          <Field label="Locale" hint="Intl и Accept-Language">
            <Input
              value={profile.locale}
              onChange={event => patchEnvironment({ locale: event.target.value })}
              className="h-8 text-xs"
              data-testid="chat-browser-locale"
            />
          </Field>
          <Field label="Языки" hint="Через запятую, первый — основной">
            <Input
              value={profile.languages.join(', ')}
              onChange={event =>
                patchEnvironment({
                  languages: event.target.value
                    .split(',')
                    .map(item => item.trim())
                    .filter(Boolean),
                })
              }
              className="h-8 text-xs"
              data-testid="chat-browser-languages"
            />
          </Field>
          <Field label="Часовой пояс" hint="Например, Europe/Moscow">
            <Input
              value={profile.timezone}
              onChange={event => patchEnvironment({ timezone: event.target.value })}
              className="h-8 text-xs"
              data-testid="chat-browser-timezone"
            />
          </Field>

          <Field label="Экран, ширина × высота">
            <div className="flex gap-2">
              <Input
                type="number"
                value={profile.screenWidth}
                onChange={event => patchEnvironment({ screenWidth: Number(event.target.value) })}
                className="h-8 text-xs"
                data-testid="chat-browser-screen-width"
              />
              <Input
                type="number"
                value={profile.screenHeight}
                onChange={event => patchEnvironment({ screenHeight: Number(event.target.value) })}
                className="h-8 text-xs"
                data-testid="chat-browser-screen-height"
              />
            </div>
          </Field>
          <Field label="CPU / память">
            <div className="flex gap-2">
              <Input
                type="number"
                value={profile.hardwareConcurrency}
                onChange={event => patchEnvironment({ hardwareConcurrency: Number(event.target.value) })}
                className="h-8 text-xs"
                data-testid="chat-browser-cpu"
              />
              <Input
                type="number"
                value={profile.deviceMemory}
                onChange={event => patchEnvironment({ deviceMemory: Number(event.target.value) })}
                className="h-8 text-xs"
                data-testid="chat-browser-memory"
              />
            </div>
          </Field>
          <Field label="WebGL vendor">
            <Input
              value={profile.webglVendor}
              onChange={event => patchEnvironment({ webglVendor: event.target.value })}
              className="h-8 text-xs"
              data-testid="chat-browser-webgl-vendor"
            />
          </Field>
          <Field label="WebGL renderer">
            <Input
              value={profile.webglRenderer}
              onChange={event => patchEnvironment({ webglRenderer: event.target.value })}
              className="h-8 text-xs"
              data-testid="chat-browser-webgl-renderer"
            />
          </Field>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-50 px-3 py-2 dark:bg-zinc-800/50 sm:col-span-2">
            <div className="min-w-0">
              <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                Do Not Track
              </span>
              <span className="block text-2xs text-muted-foreground">
                Отправлять сайтам сигнал DNT
              </span>
            </div>
            <Switch
              checked={profile.doNotTrack}
              onCheckedChange={checked => patch({ doNotTrack: checked })}
              aria-label="Do Not Track"
            />
          </div>
        </div>

        <details className="mt-4 rounded-xl border border-zinc-200/80 p-3 text-2xs dark:border-zinc-800">
          <summary className="cursor-pointer font-semibold text-zinc-700 dark:text-zinc-200">
            Паспорт окружения — что увидит сайт
          </summary>
          <dl className="mt-2 grid gap-1 sm:grid-cols-2">
            <div><dt className="text-muted-foreground">User-agent</dt><dd className="font-mono break-all" data-testid="chat-browser-passport-ua">{String(environment?.userAgent ?? userAgentForChatProfile(profile) ?? 'Окружение системы')}</dd></div>
            <div><dt className="text-muted-foreground">Platform</dt><dd className="font-mono">{String(environment?.platform ?? profile.platform)}</dd></div>
            <div><dt className="text-muted-foreground">Languages</dt><dd className="font-mono">{Array.isArray(environment?.languages) ? (environment!.languages as string[]).join(', ') : profile.languages.join(', ')}</dd></div>
            <div><dt className="text-muted-foreground">Timezone</dt><dd className="font-mono">{String(environment?.timezone ?? profile.timezone)}</dd></div>
            <div><dt className="text-muted-foreground">Screen</dt><dd className="font-mono">{Array.isArray(environment?.screen) ? (environment!.screen as number[]).join('×') : `${profile.screenWidth}×${profile.screenHeight}`}</dd></div>
            <div><dt className="text-muted-foreground">CPU / memory</dt><dd className="font-mono">{String(environment?.hardwareConcurrency ?? profile.hardwareConcurrency)} ядер · {String(environment?.deviceMemory ?? profile.deviceMemory)} GB</dd></div>
            <div className="sm:col-span-2"><dt className="text-muted-foreground">WebGL</dt><dd className="font-mono break-all">{String(environment?.webglVendor ?? profile.webglVendor)} · {String(environment?.webglRenderer ?? profile.webglRenderer)}</dd></div>
          </dl>
          <Button
            variant="ghost"
            size="sm"
            onClick={refreshEnvironment}
            disabled={!chatId}
            className="mt-2 rounded-lg text-2xs"
          >
            Проверить открытый чат
          </Button>
        </details>

      </section>

      <section className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Входы и данные
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Cookies, localStorage и IndexedDB встроенного браузера. Удаление входа
              разлогинивает сервис при следующем открытии.
            </p>
          </div>
          {desktop && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void forgetAll()}
              className="shrink-0 rounded-xl text-xs"
              data-testid="chat-browser-forget-all"
            >
              Удалить все
            </Button>
          )}
        </header>

        {!desktop ? (
          <p className="mt-3 text-xs text-muted-foreground">
            В браузерной сборке встроенный браузер недоступен.
          </p>
        ) : withCookies.length === 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">Сохранённых входов нет.</p>
        ) : (
          <div className="mt-3 divide-y divide-zinc-200/80 dark:divide-zinc-800/80">
            {withCookies.map(item => {
              const chat = EXTERNAL_CHATS.find(entry => entry.id === item.id);
              const name = item.id === CUSTOM_CHAT_ID ? 'Свой адрес' : (chat?.name ?? item.id);
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-2"
                  data-testid={`chat-profile-${item.id}`}
                >
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-medium text-zinc-800 dark:text-zinc-100">
                      {name}
                    </span>
                    <span className="block text-2xs text-muted-foreground">
                      cookies: {item.cookies}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void forget(item.id)}
                    className="shrink-0 rounded-lg text-2xs text-danger"
                    data-testid={`chat-profile-forget-${item.id}`}
                  >
                    Удалить вход
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

function dockHint(docked: boolean, desktop: boolean): string {
  if (!desktop) return 'Только настольная сборка.';
  return docked
    ? 'Изменения применятся к открытому чату сразу.'
    : 'Изменения применятся при следующем открытии чата.';
}
