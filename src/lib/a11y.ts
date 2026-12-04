import type { KeyboardEvent } from 'react';

/** Props, mit denen ein Listen-Element wie ein Button bedienbar wird (Tastatur, Screenreader) */
export function pressable(onPress: () => void, label?: string) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    'aria-label': label,
    onClick: onPress,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onPress();
      }
    },
  };
}
