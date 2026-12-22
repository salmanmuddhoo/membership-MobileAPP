// The way of sending a code that the "Enter the code" screen sent the
// person back to choose ("Send it by email instead"). Each ask counts once,
// so what they then pick by hand stands.
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import type { CodeChannel } from '../api/types';

export function useAskedChannel(): [CodeChannel, (next: CodeChannel) => void] {
  const { channel, asked } = useLocalSearchParams<{ channel?: string; asked?: string }>();
  const [chosen, setChosen] = useState<CodeChannel>('phone');
  const [seen, setSeen] = useState<string | undefined>(undefined);
  if (asked !== seen) {
    setSeen(asked);
    if (channel === 'phone' || channel === 'email') setChosen(channel);
  }
  return [chosen, setChosen];
}
