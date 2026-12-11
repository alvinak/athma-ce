/**
 * Keyboard entry for the perio grid, as a pure function.
 *
 * Typing a digit sets the current site and moves to the next site in the
 * probing sequence. Depths of 10–15 are typed as two digits: after a "1" the
 * grid waits for one more keystroke; 0–5 makes 10–15, anything else keeps 1,
 * moves on and applies that keystroke to the next site. In margin mode a
 * leading "-" makes the value negative (gingival enlargement); the lowest
 * margin is -10, so after "-1" only a 0 extends it.
 * B, S and P toggle bleeding, suppuration and plaque on the current site.
 */

export type EntryMode = 'pd' | 'gm';
export type Flag = 'bleeding' | 'suppuration' | 'plaque';

export interface EntryResult {
  /** New value for the current site; undefined = unchanged, null = cleared. */
  value?: number | null;
  toggle?: Flag;
  /** Sites to move along the sequence after applying (0, 1 or -1). */
  advance: number;
  pending: string;
  /** A keystroke to apply again at the next site. */
  carry?: string;
  /** False when the key is not handled by the grid (let the browser have it). */
  handled: boolean;
}

const FLAG_KEYS: Record<string, Flag> = { b: 'bleeding', s: 'suppuration', p: 'plaque' };

export function applyKey(mode: EntryMode, pending: string, key: string, shift = false): EntryResult {
  const k = key.length === 1 ? key.toLowerCase() : key;
  const sign = pending.startsWith('-') ? -1 : 1;
  const pendingOne = pending.replace('-', '') === '1';

  if (/^\d$/.test(k)) {
    const d = Number(k);
    if (pendingOne) {
      // Depths go up to 15; margins down to -10, so "-1" only extends with 0.
      if (sign > 0 ? d <= 5 : d === 0) return { value: sign * (10 + d), advance: 1, pending: '', handled: true };
      return { advance: 1, pending: '', carry: k, handled: true };
    }
    if (d === 1) return { value: sign * 1, advance: 0, pending: pending.startsWith('-') ? '-1' : '1', handled: true };
    return { value: sign * d, advance: 1, pending: '', handled: true };
  }
  if (k === '-' && mode === 'gm' && pending === '') return { advance: 0, pending: '-', handled: true };
  if (k in FLAG_KEYS) return { toggle: FLAG_KEYS[k], advance: 0, pending: '', handled: true };
  if (k === 'Backspace' || k === 'Delete') return { value: null, advance: 0, pending: '', handled: true };
  if (k === 'Enter') return { advance: 1, pending: '', handled: true };
  if (k === 'Tab') return { advance: shift ? -1 : 1, pending: '', handled: true };
  return { advance: 0, pending, handled: false };
}
