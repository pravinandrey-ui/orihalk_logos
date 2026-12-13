import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      // react-hooks 7 добавил в `recommended` правила React Compiler
      // (`set-state-in-effect`, `refs`, `purity`, `immutability`…). Проект не
      // компилируется React Compiler: эти правила дают ~140 срабатываний на
      // легитимной синхронизации состояния и требуют отдельного рефакторинга.
      // Оставляем классические правила хуков; переход на compiler-набор —
      // отдельная задача, а не побочный эффект бампа пакета.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
      // Неиспользуемые импорты и локальные переменные — предупреждение, а не
      // ошибка: сигнальные `_`-префиксы (плейсхолдеры параметров) игнорируются.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          args: "after-used",
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // Скрипты и лаунчер — обычные ESM-модули Node: их тоже проверяем, а не
    // только парсим. `launcher/orichalc.mjs` — единственное место логики
    // локального запуска, обёртки `.cmd`/`.sh` его не дублируют.
    files: ["scripts/**/*.mjs", "launcher/**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.node },
    },
  },
  {
    // shadcn-примитивы не редактируем: варианты (`buttonVariants` и т. п.)
    // экспортируются рядом с компонентом по соглашению библиотеки, а пустые
    // интерфейсы-расширения — часть её публичного API.
    files: ["src/components/ui/**/*.{ts,tsx}"],
    rules: {
      "react-refresh/only-export-components": "off",
      "@typescript-eslint/no-empty-object-type": "off",
    },
  },
  {
    // Форма сущности Библии — разнородный набор полей: у персонажа свои
    // (`goals`, `fears`, `inventoryText`), у сюжетной линии — `selectedCharIds`.
    // Общий тип сделал бы `any` у всех потребителей конфигов сущностей.
    files: ["src/components/bible/EntityCrudTab.tsx"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // Домен не знает про React: чистая логика не импортирует компоненты.
    files: ["src/utils/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/components/**"],
              message:
                "src/utils не импортирует компоненты: разделяйте чистую логику и презентацию.",
            },
          ],
        },
      ],
    },
  },
  {
    // Данные не зависят от разметки: подписи, реестры и наборы читают и мастер,
    // и жанровые наборы, и тесты — импорт компонента замкнул бы слой данных на
    // React и потянул UI в стартовый чанк.
    //
    // Тесты из правила исключены осознанно: они не попадают в бандл, а
    // `modelPricing.test.ts` и `providers.test.ts` сверяют справочник цен и
    // список провайдеров с константой из `components/settings/apiProviderCatalog`
    // — это сравнение двух источников, а не зависимость данных от разметки.
    files: ["src/data/**/*.{ts,tsx}"],
    ignores: ["src/data/**/__tests__/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/components/**"],
              message: "Данные не зависят от разметки: подписи и реестры живут в src/data.",
            },
          ],
        },
      ],
    },
  },
  {
    // Типы — чистые описания: ни сторов, ни компонентов.
    files: ["src/types/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/stores/*", "**/stores/**", "**/components/**"],
              message: "src/types — только типы: импорт сторов и компонентов запрещён.",
            },
          ],
        },
      ],
    },
  },
  {
    // Компоненты не читают срезовый слой документа: единственный путь — useBookStore.
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/stores/bookDocument",
                "**/stores/useBookMetaStore",
                "**/stores/useChapterStore",
                "**/stores/useEntityStore",
              ],
              message:
                "Срезовый слой документа удалён: читайте и пишите книгу через useBookStore.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["api/**/*.ts", "server/**/*.ts", "vite-plugins/**/*.ts", "*.config.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.node },
    },
  },
);
