import React from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { AlertTriangle } from 'lucide-react';

interface CascadeDeleteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entityType: 'characters' | 'locations' | 'items' | 'plotLines';
  entityName: string;
  onConfirm: () => void;
}

const TYPE_DESCRIPTIONS = {
  characters:
    'Удаление персонажа также автоматически очистит связи с ним у других героев, освободит принадлежащие ему предметы и уберёт его из сюжетных линий.',
  locations:
    'Удаление локации очистит привязку к ней у персонажей и предметов, находящихся в ней.',
  items:
    'Удаление предмета удалит его из инвентаря всех персонажей.',
  plotLines:
    'Удаление сюжетной линии снимет эту линию с отслеживания.',
};

export const CascadeDeleteModal: React.FC<CascadeDeleteModalProps> = ({
  open,
  onOpenChange,
  entityType,
  entityName,
  onConfirm,
}) => {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="rounded-2xl max-w-md">
        <AlertDialogHeader>
          <div className="flex items-center gap-3 text-danger mb-1">
            <div className="p-2 bg-danger/10 dark:bg-danger/15 rounded-xl">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <AlertDialogTitle className="text-lg">Удалить «{entityName}»?</AlertDialogTitle>
          </div>
          <AlertDialogDescription className="text-sm text-zinc-600 dark:text-muted-foreground">
            {TYPE_DESCRIPTIONS[entityType]} Это действие нельзя отменить.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="mt-4">
          <AlertDialogCancel className="rounded-xl">Отмена</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="bg-danger hover:bg-danger/90 text-danger-foreground rounded-xl"
          >
            Удалить каскадно
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
