import { useEffect, useEffectEvent } from 'react';
import { Redo2Icon, ShuffleIcon, Undo2Icon } from 'lucide-react';
import { randomFields } from '../app/randomize';
import type { SettingsHistory } from '../app/settings-history';
import { Button } from './ui/button';

type Props = {
  history: SettingsHistory;
  restore: (direction: 'undo' | 'redo') => void;
  lockedCount: number;
  onRandomize: () => void;
  onLockAll: (locked: boolean) => void;
};

/** Drawing-wide history and randomization controls at the top of the sidebar. */
export function SettingsActions({ history, restore, lockedCount, onRandomize, onLockAll }: Props) {
  const onHistoryKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey)) return;
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    restore(key === 'y' || event.shiftKey ? 'redo' : 'undo');
  });

  useEffect(() => {
    const endGesture = () => history.endGesture();
    const onKey = (event: KeyboardEvent) => onHistoryKey(event);
    window.addEventListener('pointerdown', endGesture, true);
    window.addEventListener('keyup', endGesture, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', endGesture, true);
      window.removeEventListener('keyup', endGesture, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [history]);

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="Drawing settings">
        <Button variant="outline" size="sm" disabled={!history.canUndo} onClick={() => restore('undo')}><Undo2Icon />Undo</Button>
        <Button variant="outline" size="sm" disabled={!history.canRedo} onClick={() => restore('redo')}><Redo2Icon />Redo</Button>
        <Button variant="outline" size="sm" disabled={lockedCount === randomFields.length} onClick={onRandomize}><ShuffleIcon />Randomize</Button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{randomFields.length - lockedCount} unlocked {randomFields.length - lockedCount === 1 ? 'field' : 'fields'}</span>
        <button className="underline" disabled={lockedCount === randomFields.length} onClick={() => onLockAll(true)}>Lock all</button>
        <button className="underline" disabled={!lockedCount} onClick={() => onLockAll(false)}>Unlock all</button>
      </div>
    </>
  );
}
