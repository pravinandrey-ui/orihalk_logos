# Бренд «Орихалк Логос»

Актуально на: версия 0.6.23.

Знак бренда — кольцо-лента с буквой «Л» внутри. В приложении он рисуется
inline-SVG (`src/components/layout/BrandMark.tsx`), а в шапке и на загрузочной
заставке показан на тёмно-синей круглой плитке — тем же знаком, что у
финальной иконки «Свет × Аврора — Глубина».

![Знак бренда в трёх темах приложения](mark-themes.png)

В шапке и на загрузочной заставке знак круглый и подстраивается под тему:
светлая — кремово-лавандовая плитка с фиолетовыми кольцами, тёмная — глубокий
фиолетовый с ледяными кольцами, «Глубина» — тёмно-синяя с голубыми кольцами.

![Иконка «Орихалк Логос» в светлой, тёмной теме и «Глубине»](icon-themes.png)

## Файлы

- `public/app-icon.png` — мастер-иконка 1024×1024 (прозрачные скруглённые углы);
- `public/app-icon-square.png` — непрозрачный квадрат для `maskable` и Apple Touch;
- `public/app-icon.svg` — векторный исходник финальной плитки;
- `public/icon.ico`, `public/icon.icns`, `public/icons/NxN.png` — нативные наборы
  Windows, macOS и Linux;
- `public/icon-*.png`, `public/icon-maskable-*.png`, `public/apple-touch-icon.png`,
  `public/favicon.svg`, `public/favicon.ico`, `public/og-image.png` — веб- и
  PWA-набор;
- `public/apple-touch-icon.png` и `icon-maskable-*` — непрозрачные версии.

## Как пересобрать

```bash
pnpm run icons:app     # ICO/ICNS/hicolor и PWA-иконки из app-icon.png
pnpm run brand:svg     # src/assets/logo.svg и public/favicon.svg из кода знака
pnpm run brand:assets   # favicon.ico, веб-иконки, apple-touch и og-image.png
pnpm run lint:icons    # форматы, размеры и ссылки electron-builder.yml
```

Палитра знака живёт в `src/globals.css` (`--logo-*`), нативные и PWA-иконки
собираются из `public/app-icon.png` (`scripts/gen-app-icons.mjs`). Проверки
`logoPalette.test.ts` и `brandSnapshots.test.ts` держат цвета и снимки
согласованными с кодом.
