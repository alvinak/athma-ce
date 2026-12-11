import { applyKey } from './perio-entry';

describe('perio keyboard entry', () => {
  it('a single digit sets the site and advances', () => {
    expect(applyKey('pd', '', '3')).toEqual({ value: 3, advance: 1, pending: '', handled: true });
  });

  it('1 waits for a second digit to make 10-15', () => {
    const first = applyKey('pd', '', '1');
    expect(first).toEqual({ value: 1, advance: 0, pending: '1', handled: true });
    expect(applyKey('pd', first.pending, '2')).toEqual({ value: 12, advance: 1, pending: '', handled: true });
  });

  it('1 followed by 6-9 keeps 1 and carries the key to the next site', () => {
    expect(applyKey('pd', '1', '7')).toEqual({ advance: 1, pending: '', carry: '7', handled: true });
  });

  it('1 then Enter keeps 1 and advances', () => {
    expect(applyKey('pd', '1', 'Enter')).toEqual({ advance: 1, pending: '', handled: true });
  });

  it('minus makes a negative margin in margin mode only', () => {
    expect(applyKey('gm', '', '-')).toEqual({ advance: 0, pending: '-', handled: true });
    expect(applyKey('gm', '-', '2')).toEqual({ value: -2, advance: 1, pending: '', handled: true });
    expect(applyKey('gm', '-', '1').value).toBe(-1);
    expect(applyKey('gm', '-1', '0')).toEqual({ value: -10, advance: 1, pending: '', handled: true });
    expect(applyKey('pd', '', '-').handled).toBe(false);
    // -10 is the lowest margin: "-1" then "2" keeps -1 and carries the 2.
    expect(applyKey('gm', '-1', '2')).toEqual({ advance: 1, pending: '', carry: '2', handled: true });
  });

  it('flags, clearing and navigation', () => {
    expect(applyKey('pd', '', 'b').toggle).toBe('bleeding');
    expect(applyKey('pd', '', 'S').toggle).toBe('suppuration');
    expect(applyKey('pd', '', 'p').toggle).toBe('plaque');
    expect(applyKey('pd', '', 'Backspace').value).toBeNull();
    expect(applyKey('pd', '', 'Tab', true).advance).toBe(-1);
    expect(applyKey('pd', '', 'x').handled).toBe(false);
  });
});
