import React from 'react';
import { Package } from 'lucide-react';
import { CollapsibleSection } from '../ui/collapsible-section';
import { Badge } from '../ui/badge';
import {
  APP_RELEASE_HISTORY_SUMMARY,
  APP_STAGE_LABEL,
  APP_VERSION,
  CURRENT_RELEASE,
} from '../../data/appReleases';
import { BRAND } from '../../utils/brand';
import { formatIsoDate } from '../../utils/time';

/**
 * «О приложении»: версия и история релизов.
 *
 * Версия — данные (`data/appReleases.ts`), а не поле сборки: карточка отвечает
 * на вопрос «что это за сборка и что в ней изменилось», и ответ не должен
 * зависеть от того, чем собран бандл. `package.json.version` сверяется с
 * `APP_VERSION` тестом-стражем.
 *
 * «Что нового» — текущий релиз полностью и одна сводка предыдущей истории.
 * Девяносто восемь строк не читают: автору нужен один абзац «что уже есть», а
 * полный журнал остаётся в `CHANGELOG.md` и `appReleaseHistory.ts` для стража
 * версий и не попадает в бандл карточки.
 */
export const AppVersionCard: React.FC = () => (
  <section
    data-testid="app-version"
    className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
  >
    <header className="flex items-start gap-3">
      <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
        <Package className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
          {BRAND.name}
          <Badge variant="outline" className="rounded-full px-2 py-0 text-2xs font-semibold tabular-nums">
            v{APP_VERSION}
          </Badge>
        </h2>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          {APP_STAGE_LABEL}: книга хранится в этом браузере, ключи API лежат локально и уходят только
          выбранному провайдеру.
        </p>
        {/* Правовой блок: не ссылка на «политику» вообще, а честные факты —
            под какой лицензией живёт код и где взять её текст. «Коммерческой
            лицензии» здесь нет намеренно: Apache-2.0 разрешает закрытое
            использование сама, поэтому продаётся услуга, а не исключение. */}
        <p
          className="mt-1 text-xs leading-relaxed text-muted-foreground"
          data-testid="app-license"
        >
          Лицензия Apache-2.0 ·{' '}
          <a
            href={BRAND.links.repository}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            исходный код
          </a>{' '}
          ·{' '}
          <a
            href={BRAND.links.license}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            текст лицензии
          </a>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground" data-testid="app-support">
          Поддержка и внедрение —{' '}
          <a
            href={BRAND.links.issues}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            по запросу
          </a>{' '}
          ·{' '}
          <a href={BRAND.links.thirdPartyNotices} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            лицензии зависимостей и шрифтов
          </a>
        </p>
      </div>
    </header>

    <div className="mt-4">
      <CollapsibleSection
        defaultOpen
        header={
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Что нового
          </span>
        }
        actions={
          <span className="text-2xs tabular-nums text-muted-foreground">
            текущий + сводка
          </span>
        }
        contentClassName="pt-2"
      >
        <div
          className="overflow-hidden rounded-xl border border-zinc-200/60 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/40 [&>*+*]:border-t [&>*+*]:border-zinc-200/60 dark:[&>*+*]:border-zinc-800"
          data-testid="app-releases"
        >
          {[CURRENT_RELEASE].map(release => {
            const current = release.version === APP_VERSION;
            return (
              <CollapsibleSection
                key={release.version}
                defaultOpen={current}
                // Строка релиза — не карточка: разделители между строками и
                // общий бордер у списка. Вложенная рамка в рамке читалась как
                // «карточка в карточке» (правило «одна рамка на карточку»).
                className="px-3 py-1.5"
                contentClassName="pb-2 pt-1"
                header={
                  <>
                    <Badge
                      variant={current ? 'accent' : 'outline'}
                      className="shrink-0 rounded-full px-2 py-0 text-2xs font-semibold tabular-nums"
                    >
                      v{release.version}
                    </Badge>
                    {current && (
                      <span className="shrink-0 text-2xs font-semibold uppercase tracking-wider text-primary">
                        текущая
                      </span>
                    )}
                    {/* Один релиз иногда закрывает несколько итераций: тогда
                        подпись честно называет диапазон, а не последний номер. */}
                    <span className="truncate text-2xs tabular-nums text-muted-foreground">
                      {release.iterations && release.iterations.length > 1
                        ? `итерации ${Math.min(...release.iterations)}–${Math.max(
                            ...release.iterations
                          )}`
                        : `итерация ${release.iteration}`}
                    </span>
                    {/* Дата есть только у выпущенных релизов: у старой истории её
                        не существует, и подпись честно молчит. */}
                    {release.date && (
                      <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                        {formatIsoDate(release.date)}
                      </span>
                    )}
                  </>
                }
              >
                <ul className="space-y-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {release.highlights.map(highlight => (
                    <li key={highlight} className="flex gap-1.5">
                      <span aria-hidden className="text-primary">
                        ·
                      </span>
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
              </CollapsibleSection>
            );
          })}
        </div>

        <div
          data-testid="app-release-history-summary"
          className="mt-3 rounded-xl border border-border bg-card px-3 py-2.5"
        >
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Предыдущие выпуски · {APP_RELEASE_HISTORY_SUMMARY.versions}
          </p>
          <p className="mt-0.5 text-2xs text-muted-foreground">
            Итерации {APP_RELEASE_HISTORY_SUMMARY.iterations}. Полный журнал — в CHANGELOG репозитория.
          </p>
          <ul className="mt-2 space-y-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {APP_RELEASE_HISTORY_SUMMARY.highlights.map(highlight => (
              <li key={highlight} className="flex gap-1.5">
                <span aria-hidden className="text-primary">
                  ·
                </span>
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </div>
      </CollapsibleSection>
    </div>
  </section>
);
