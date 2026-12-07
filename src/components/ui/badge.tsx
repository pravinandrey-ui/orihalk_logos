import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * Бейдж/чип. `variant` — тон (нейтраль, акцент, семантика), `size` — плотность.
 *
 * Правила: кегль бейджа — `text-2xs`/`text-xs` (никогда не хардкод `text-2xs`),
 * форма — пилл (`rounded-full`), цвет — только токены (никаких `bg-success`).
 *
 * `neutral` — для **признаков без статуса**: жанр, тег, тип произведения,
 * метка «свой/служебный». Такие бейджи не описывают цвет на месте и не берут
 * `accent`: фиолетовый остаётся за выбором и статусом этапа, иначе на экране
 * десяток «одинаково важных» акцентов.
 *
 * **Бейдж — не контрол.** `hover` у `default`/`secondary` нет: интерактивность
 * живёт в кнопке и чипе, а бейдж не меняет фон под курсором. Иначе статус,
 * собранный через `className` (`text-success`) поверх варианта `default`,
 * получал `hover:bg-primary/90` и читался зелёным по фиолетовому.
 */
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        accent: "border-primary/25 bg-primary/10 text-primary dark:bg-primary/20",
        neutral:
          "border-transparent bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "border-border bg-transparent text-foreground",
        muted: "border-transparent bg-muted text-muted-foreground",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground",
        danger: "border-danger/25 bg-danger/10 text-danger dark:bg-danger/20",
        // На светлой подложке `warning/10` сам `text-warning` даёт ~3,5:1 для 11px:
        // берём тёмный foreground-токен, в тёмной теме тон остаётся warning.
        warning:
          "border-warning/30 bg-warning/10 text-foreground dark:bg-warning/20 dark:text-warning",
        success:
          "border-success/25 bg-success/10 text-success dark:bg-success/20",
        info: "border-info/25 bg-info/10 text-info dark:bg-info/20",
      },
      size: {
        sm: "px-2 py-0 text-2xs leading-4 [&_svg]:size-3",
        md: "px-2.5 py-0.5 text-xs [&_svg]:size-3.5",
        lg: "px-3 py-1 text-xs [&_svg]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
    },
  },
);

export interface BadgeProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, size, ...props }: BadgeProps) {
  return (
    <div
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
