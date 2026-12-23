import { afterEach, describe, expect, it } from 'vitest';
import {
  dismissSantaBanner,
  isSantaBannerDismissed,
  restoreSantaBanner,
  santaDismissYear,
} from './santaProminence.js';

afterEach(() => {
  restoreSantaBanner();
});

describe('santa banner dismiss', () => {
  it('is year-scoped so next Christmas the banner returns', () => {
    const eve = Date.UTC(2026, 11, 24, 18);
    expect(santaDismissYear(eve)).toBe(2026);
    expect(isSantaBannerDismissed(eve)).toBe(false);
    dismissSantaBanner(eve);
    expect(isSantaBannerDismissed(eve)).toBe(true);
    expect(isSantaBannerDismissed(Date.UTC(2027, 11, 24, 18))).toBe(false);
  });
});
