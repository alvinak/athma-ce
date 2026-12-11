import { depthTone, siteLabel, sitesOnScreen } from './perio-layout';

describe('perio layout', () => {
  it('puts mesial sites towards the midline', () => {
    expect(sitesOnScreen(16, 'buccal')).toEqual(['DB', 'B', 'MB']);
    expect(sitesOnScreen(26, 'buccal')).toEqual(['MB', 'B', 'DB']);
    expect(sitesOnScreen(46, 'lingual')).toEqual(['DL', 'L', 'ML']);
    expect(sitesOnScreen(36, 'lingual')).toEqual(['ML', 'L', 'DL']);
  });
  it('labels upper inner sites as palatal', () => {
    expect(siteLabel(16, 'ML')).toBe('MP');
    expect(siteLabel(36, 'ML')).toBe('ML');
  });
  it('tones depths by threshold', () => {
    expect(depthTone(3, 5)).toBe('');
    expect(depthTone(4, 5)).toContain('amber');
    expect(depthTone(5, 5)).toContain('red');
    expect(depthTone(null, 5)).toBe('');
  });
});
