import { createRoot } from "react-dom/client";
// Шрифты самохостятся (бандлом) вместо CDN Google Fonts: убирает кросс-доменную
// таблицу стилей, из-за которой инструменты не могли прочитать `cssRules`.
import "@fontsource-variable/inter";
import "@fontsource-variable/literata/standard.css";
import { BootSplash } from "./components/layout/BootSplash";
import { bootApp } from "./boot";
import { installDesktopChatLinkInterceptor } from "./utils/desktopChat";
import { installGlobalErrorHandlers } from "./utils/errorReporter";
import { initInstallPrompt } from "./utils/pwa/installPrompt";
import "./globals.css";

/**
 * Порядок загрузки: сначала заставка, затем `initStorage()` (гидратация кэша и
 * одноразовый перенос данных из localStorage), и лишь потом импорт `App` со
 * сторами — их модульные инициализаторы читают уже гидрированное хранилище.
 */
const container = document.getElementById("root")!;
const root = createRoot(container);

// Перехватчики ставим до `bootApp`: иначе ошибка миграции хранилища уйдёт в
// консоль браузера и не попадёт в журнал приложения.
installGlobalErrorHandlers();

// В desktop ссылки на внешние чаты открывают встроенную панель, а не системный
// браузер. В веб-сборке перехватчик видит отсутствие моста и не ставится.
installDesktopChatLinkInterceptor(chatId => {
  // Динамический импорт не случаен: `chatOpen` тянет `useSettingsStore`, а
  // стор настроек обязан создаваться **после** `initStorage()`. Статический
  // импорт здесь читал localStorage до гидратации IDB и терял часть настроек
  // после перезагрузки.
  void import('./utils/chatOpen').then(module => module.openExternalChat(chatId));
});

// `beforeinstallprompt` приходит один раз и рано — перехватываем до React,
// иначе кнопка «Установить приложение» появлялась бы через раз.
initInstallPrompt();

root.render(<BootSplash />);

void bootApp()
  .then(({ App }) => {
    root.render(<App />);
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    root.render(<BootSplash error={message} />);
  });
