/**
 * Общий вид контролов верхней строки Библии: поиск, фильтр и «Добавить».
 *
 * Живёт отдельным модулем, а не в `bibleEntityConfigs`, потому что строку
 * управления рисуют две вкладки — универсальная `EntityCrudTab` и «Термины».
 * Реэкспорт значения из `.tsx` дал бы предупреждение
 * `react-refresh/only-export-components`: модуль компонентов обязан отдавать
 * только компоненты.
 *
 * Почему именно эти классы: высота `h-9` у всех трёх контролов — раньше
 * `SelectTrigger` нёс `h-10` и строка «плыла»; кегль `text-base sm:text-sm` —
 * анти-зум на iOS, как у `Input`. Глобальный `select.tsx` не трогаем: его
 * `h-10` — норма форм в диалогах.
 */
export const TOOLBAR_CONTROL =
  'h-9 rounded-xl border-zinc-200 bg-white text-base dark:border-zinc-800 dark:bg-zinc-900 sm:text-sm';
