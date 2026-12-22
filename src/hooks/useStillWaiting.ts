// True once something has been going on for longer than a person expects. On
// a busy day the server holds a request for a code until it is that code's
// turn to go, which can be half a minute; a spinner that says nothing for
// that long looks broken, and gets closed.
import { useEffect, useState } from 'react';

export function useStillWaiting(busy: boolean, afterMs = 4_000): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setLate(true), afterMs);
    return () => {
      clearTimeout(t);
      setLate(false);
    };
  }, [busy, afterMs]);
  return busy && late;
}

export const STILL_SENDING =
  'Many members are asking for a code right now. Yours is on its way: please keep this page open.';
