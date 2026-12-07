import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import ports from "./launcher/ports.json";
import { llmProxy } from "./vite-plugins/llmProxy";
import { serviceWorker } from "./vite-plugins/serviceWorker";

/**
 * Порт — из одного источника (`launcher/ports.json`), с переопределением через
 * `APP_PORT`. Тот же файл читают `playwright.config.ts` и лаунчер
 * (`launcher/orichalc.mjs`), поэтому «сервер на 32103, а тесты на 32100» больше
 * не расходится.
 */
const APP_PORT = Number(process.env.APP_PORT) || ports.primary;

export default defineConfig(({ mode }) => {
  // Загружаем все переменные окружения (включая серверные ключи без префикса VITE_)
  // для use в dev-прокси /api/*.
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), "") } as Record<
    string,
    string | undefined
  >;

  /**
   * Выход в локальную сеть. Двойной стек (`::`) нужен, чтобы dev-сервер был
   * доступен и по `127.0.0.1`, и по `[::1]`: `localhost` в разных окружениях
   * резолвится по-разному, и привязка только к IPv4 ломает предпросмотр.
   *
   * Граница секретов проходит не по сокету, а по запросу: `/api/*` поднимает
   * настоящие серверные ключи из `.env`, поэтому `llmProxy` отказывает
   * **любому не-loopback пиру** (адрес берётся из `req.socket.remoteAddress`,
   * его не подделать), пока явно не задан `DEV_LAN=true`. Даже тогда серверные
   * ключи требуют `PROXY_AUTH_TOKEN` (`server/providers/security.ts`).
   */
  const exposedToLan = env.DEV_LAN === "true";
  if (exposedToLan) {
    console.warn(
      "[llm-proxy] DEV_LAN=true: /api/* открыт для локальной сети. Серверные " +
        "ключи по-прежнему выдаются только по PROXY_AUTH_TOKEN.",
    );
  }

  return {
    server: {
      host: "::",
      port: APP_PORT,
      /**
       * `strictPort`: тихий прыжок Vite на соседний порт разошёлся бы с
       * `playwright.config.ts` и с установленной копией приложения, которая
       * привязана к своему origin. Занят порт — ошибка, а не «другой адрес».
       */
      strictPort: true,
      /**
       * Прогрев dev-сервера. Vite собирает граф модулей по требованию, поэтому
       * первый `page.goto('/')` в e2e стоил ~85 с, а каждый новый контекст —
       * ещё несколько секунд: панель Tests поднимает `pnpm run dev`, и её первым
       * тестом любого холодного прогона был таймаут. Прогрев тянет вход и три
       * самых широких модуля до первого запроса браузера; спеки, которым нужна
       * быстрая и точная загрузка, идут режимом `E2E_SERVE=preview`
       * (`playwright.config.ts`).
       *
       * Мастер импорта здесь не «широкий», а ленивый: `BookImportHost` грузит
       * `BookImportSession` отдельным чанком, поэтому в холодном прогоне первый
       * вход в меню стоил секунды на сборку чанка — и e2e ловил таймаут там, где
       * интерфейс исправен. Прогрев обходит граф импортов и собирает его заранее.
       */
      warmup: {
        clientFiles: [
          "./src/main.tsx",
          "./src/App.tsx",
          "./src/pages/Index.tsx",
          "./src/components/transfer/bookImport/BookImportSession.tsx",
        ],
      },
    },
    /**
     * Локальный запуск собранной версии (`launcher/orichalc.mjs` → `vite preview`).
     *
     * Это **та же** реализация `/api/*`, что в dev: маршруты приходят из
     * `llmProxy` (`configurePreviewServer`), а не из второго самодельного
     * сервера на `.mjs`. Иначе `/api` пришлось бы реализовывать дважды — прямое
     * нарушение правила «один шов». Порт тот же: установленная PWA привязана к
     * origin, и резерв — это осознанное предупреждение, а не «просто второй
     * порт».
     */
    preview: {
      host: "localhost",
      port: APP_PORT,
      strictPort: true,
    },
    /**
     * Пре-бандл рантайм-зависимостей: иначе Vite пересобирает их в каждом
     * контексте и сбрасывает кэш при первом обращении к новому пакету.
     */
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-router-dom",
        "@radix-ui/react-alert-dialog",
        "@radix-ui/react-checkbox",
        "@radix-ui/react-dialog",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-label",
        "@radix-ui/react-radio-group",
        "@radix-ui/react-select",
        "@radix-ui/react-slider",
        "@radix-ui/react-slot",
        "@radix-ui/react-tooltip",
        "lucide-react",
        "zustand",
        "zod",
        "sonner",
        "cmdk",
        "clsx",
        "tailwind-merge",
        "class-variance-authority",
      ],
      // Не ждать конца обхода графа: иначе пре-бандл стартует только после
      // того, как Vite увидит все импорты, и первый запрос всё равно ждёт.
      holdUntilCrawlEnd: false,
    },
    // `serviceWorker()` — только для сборки: в dev воркер не нужен и мешал бы
    // горячей перезагрузке. `sw.js` генерируется из бандла, поэтому версия и
    // список ассетов не расходятся с тем, что реально собрано.
    plugins: [react(), llmProxy(env, { allowLan: exposedToLan }), serviceWorker()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      rollupOptions: {
        output: {
          // Vite 8 собирает rolldown: классический `manualChunks` здесь заменён
          // на `advancedChunks.groups`. Вендоры меняются только с обновлением
          // зависимостей, поэтому правки приложения больше не инвалидируют их
          // кэш. Порядок групп — от самого специфичного правила к общему.
          advancedChunks: {
            groups: [
              { name: "vendor-radix", test: /[\\/]node_modules[\\/]@radix-ui[\\/]/ },
              // Иконки и схемы — крупные стабильные вендоры: отдельный кэш,
              // иначе они раздувают `App` и правка приложения сбрасывает их.
              { name: "vendor-icons", test: /[\\/]node_modules[\\/]lucide-react[\\/]/ },
              { name: "vendor-schema", test: /[\\/]node_modules[\\/]zod[\\/]/ },
              {
                name: "vendor-react",
                test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
              },
              { name: "vendor-state", test: /[\\/]node_modules[\\/](zustand|sonner)[\\/]/ },
            ],
          },
        },
      },
    },
  };
});
