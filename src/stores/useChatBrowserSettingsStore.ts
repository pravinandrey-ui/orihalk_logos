import { create } from 'zustand';

/**
 * Диалог настроек встроенного браузера: один на приложение.
 *
 * Живёт вне `EmbeddedChatPanel`, потому что при открытой модалке панель чата
 * прячется (нативный view выше renderer) и не должна уносить с собой диалог.
 */
interface ChatBrowserSettingsState {
  open: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  setOpen: (open: boolean) => void;
}

export const useChatBrowserSettingsStore = create<ChatBrowserSettingsState>(set => ({
  open: false,
  openSettings: () => set({ open: true }),
  closeSettings: () => set({ open: false }),
  setOpen: open => set({ open }),
}));
