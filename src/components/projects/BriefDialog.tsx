import React from 'react';
import { MessagesSquare } from 'lucide-react';
import { Button } from '../ui/button';
import { ModalShell } from '../ui/modal-shell';
import { CreativeBriefCard } from '../workspace/CreativeBriefCard';

interface BriefDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * «Замысел…» из меню книги.
 *
 * Пока замысел нужен, он живёт значком в полосе разделов рабочей зоны. После
 * применения структуры значок уходит (иначе полоса никогда не становится
 * четырёхзначковой), а вход остаётся здесь: карточка та же — `CreativeBriefCard`
 * читает открытую книгу, и второго её состояния не появляется.
 */
export const BriefDialog: React.FC<BriefDialogProps> = ({ open, onOpenChange }) => (
  <ModalShell
    open={open}
    onOpenChange={onOpenChange}
    size="lg"
    title="Замысел книги"
    description="Разобранный бриф: конфликт, арка, финал, повороты, крючки, персонажи и локации."
    icon={<MessagesSquare className="h-5 w-5" />}
    testId="book-brief-dialog"
    footer={
      <Button
        variant="outline"
        size="sm"
        onClick={() => onOpenChange(false)}
        className="rounded-xl text-xs"
      >
        Закрыть
      </Button>
    }
  >
    <CreativeBriefCard />
  </ModalShell>
);
