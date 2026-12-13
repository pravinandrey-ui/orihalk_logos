import * as React from 'react';
import { cn } from '@/lib/utils';
import { Dialog, DialogDescription, DialogContent, DialogTitle } from './dialog';
import { MobileSheet } from './mobile-sheet';
import {
  ModalHeaderIcon,
  modalHeaderDescriptionClass,
  modalHeaderRowClass,
  modalHeaderTitleClass,
  type ModalIconTone,
} from './modal-header';
import { useUiDensity } from '../../hooks/useUiDensity';

/** Карта размеров: `size` -> класс максимальной ширины. */
const modalSizes = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
} as const;

export type ModalSize = keyof typeof modalSizes;

/**
 * Нижняя полоса диалога: отделяет действия от прокручиваемого тела.
 *
 * Кнопки никогда не сжимаются и не обрезаются: `shrink-0` на прямых `button`-детях
 * (футеры собираются из фрагментов кнопок), а `sm:flex-wrap` переносит ряд действий
 * на вторую строку, когда диалог уже, чем подпись кнопок.
 */
export const ModalFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'flex flex-col-reverse gap-2 border-t border-border bg-muted/40 px-6 py-4 dark:bg-muted/20 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3 [&>button]:shrink-0',
        className
      )}
      {...props}
    />
  )
);
ModalFooter.displayName = 'ModalFooter';

export interface ModalShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Полностью своя шапка вместо встроенной полосы с заголовком.
   * Нужна диалогам со сложной шапкой (степпер мастера, метрики, плашки).
   * Если задана, `title`/`description`/`icon`/`headerActions` не используются,
   * и вызывающий код обязан сам отрендерить `DialogTitle` (и, при необходимости,
   * `DialogDescription`) — иначе Radix выведет предупреждение о доступности.
   */
  header?: React.ReactNode;
  /** Заголовок в шапке (обязателен, если не задан `header`). */
  title?: React.ReactNode;
  /** Пояснение под заголовком. */
  description?: React.ReactNode;
  /**
   * Глиф иконки слева от заголовка — **без** подложки и цвета:
   * `<BookOpen className="h-5 w-5" />`. Акцентный квадрат 36×36 рисует оболочка
   * (`ModalHeaderIcon`), иначе один и тот же модал выглядел бы по-разному на
   * десктопе и в листе на телефоне.
   */
  icon?: React.ReactNode;
  /** Тон квадрата: `primary` по умолчанию, предупреждения и опасные действия — свой. */
  iconTone?: ModalIconTone;
  /** Ширина диалога. На телефоне игнорируется: лист занимает всю ширину. */
  size?: ModalSize;
  /** Дополнительные действия справа в шапке (например, «Сбросить»). */
  headerActions?: React.ReactNode;
  /** Строка действий внизу; при отсутствии подвал не рисуется. */
  footer?: React.ReactNode;
  /** `false` — контент во всю ширину без внутренних отступов (полноэкранные сценарии). */
  padded?: boolean;
  /** Дополнительные классы прокручиваемого тела. */
  bodyClassName?: string;
  /**
   * Ссылка на прокручиваемое тело (десктопный диалог и лист на телефоне).
   * Нужна сценариям с шагами: при смене шага тело возвращается к заголовку, а не
   * остаётся на середине прошлого экрана.
   */
  bodyRef?: React.Ref<HTMLDivElement>;
  /** Дополнительные классы самого контейнера диалога. */
  contentClassName?: string;
  /**
   * Убрать встроенный крестик. Нужен диалогам со своей шапкой, где справа уже
   * стоят действия (мастер, настройки API, версия) или где закрытие решает
   * свайп/подложка листа на телефоне.
   */
  hideClose?: boolean;
  /** `data-testid` контейнера: единая точка для e2e-локаторов диалога. */
  testId?: string;
  /** Не скрывать встроенный чат, пока открыт этот диалог. */
  keepChatDock?: boolean;
  /** Сдвинуть диалог влево от встроенной панели чата. */
  dockAware?: boolean;
  children?: React.ReactNode;
}

/**
 * Единый каркас диалога: шапка с нижней границей, прокручиваемое тело и
 * (опционально) подвал с действиями.
 *
 * **Телефон** получает нижний лист вместо уменьшенного десктопа: через эту
 * оболочку проходит почти каждый диалог приложения, поэтому ветка живёт здесь,
 * а не в двадцати модалках по отдельности. Пропсы и `data-testid` остаются теми
 * же, `size` на телефоне не действует, `contentClassName` не применяется —
 * иначе в лист приезжала бы фиксированная высота десктопного диалога.
 *
 * Полноэкранные/самобытные диалоги сохраняют свою вёрстку через
 * `padded={false}` + `contentClassName`.
 */
export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onOpenChange,
  header,
  title,
  description,
  icon,
  iconTone = 'primary',
  size = 'md',
  headerActions,
  footer,
  padded = true,
  bodyClassName,
  bodyRef,
  contentClassName,
  hideClose = false,
  testId,
  keepChatDock = false,
  dockAware = false,
  children,
}) => {
  // Плотность решает, какая оболочка: лист на телефоне, диалог на десктопе.
  const { isCompact } = useUiDensity();

  if (isCompact) {
    return (
      <MobileSheet
        open={open}
        onOpenChange={onOpenChange}
        testId={testId}
        keepChatDock={keepChatDock}
        title={title}
        description={description}
        icon={icon}
        iconTone={iconTone}
        header={header}
        headerActions={headerActions}
        footer={footer ? <ModalFooter>{footer}</ModalFooter> : null}
        padded={padded}
        bodyClassName={bodyClassName}
        bodyRef={bodyRef}
        hideClose={hideClose}
      >
        {children}
      </MobileSheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} modal={!keepChatDock}>
      <DialogContent
        data-testid={testId}
        showClose={!hideClose}
        keepChatDock={keepChatDock}
        showOverlay={!keepChatDock}
        // Radix сам проставляет aria-describedby; если описания нет — снимаем атрибут,
        // иначе он предупреждает о «Missing Description». Для диалогов со своей шапкой
        // (`header`) связь не трогаем: описание рендерит сам вызывающий код.
        {...(header === undefined && !description ? { 'aria-describedby': undefined } : {})}
        className={cn(
          // Явная единственная колонка: без неё базовый `grid` использует неявную
          // `auto`-колонку, которую может раздуть широкое содержимое (например
          // шапка мастера) — тогда все строки тянутся шире диалога и обрезаются.
          'grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl border-border p-0 shadow-lg',
          'w-[calc(100vw-2rem)] max-h-[90vh] sm:w-full',
          modalSizes[size],
          dockAware &&
            'left-[calc((100vw-var(--chat-dock-width))/2)] sm:w-[calc(100vw-var(--chat-dock-width)-2rem)] max-w-[calc(100vw-var(--chat-dock-width)-2rem)]',
          contentClassName
        )}
      >
        {header !== undefined ? (
          // Своя шапка сама резервирует место под крестик (`WizardHeader` —
          // `pr-12 sm:pr-14`), а диалоги без своей полосы получают встроенную
          // шапку с гарантированным отступом. Двойной паддинг здесь дал бы
          // пустую полосу справа.
          <div className="min-w-0">{header}</div>
        ) : (
          // Явная flex-строка, а не `DialogHeader` с базовым `flex-col`: вёрстка
          // шапки не должна держаться на разрешении конфликта классов в tailwind-merge.
          <div className={modalHeaderRowClass}>
            {icon ? <ModalHeaderIcon tone={iconTone}>{icon}</ModalHeaderIcon> : null}
            <div className="min-w-0 flex-1">
              <DialogTitle className={modalHeaderTitleClass}>
                {title ?? <span className="sr-only">Диалог</span>}
              </DialogTitle>
              {description ? (
                <DialogDescription className={modalHeaderDescriptionClass}>
                  {description}
                </DialogDescription>
              ) : null}
            </div>
            {headerActions ? (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">{headerActions}</div>
            ) : null}
          </div>
        )}

        <div
          ref={bodyRef}
          // Прокручиваемое тело — единственная точка, где видно, скроллится ли
          // шаг вообще: e2e проверяет, что на шаге фиксированной высоты тело
          // не прокручивается (прокрутка живёт в колонках).
          data-testid="modal-body"
          className={cn('min-h-0 min-w-0 overflow-y-auto scrollbar-soft', padded && 'p-6', bodyClassName)}
        >
          {children}
        </div>

        {footer ? <ModalFooter>{footer}</ModalFooter> : null}
      </DialogContent>
    </Dialog>
  );
};
