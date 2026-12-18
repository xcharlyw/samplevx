const mockKv = new Map<string, unknown>();
let mockFailRead = false;
jest.mock('../storage/db', () => ({
  db: {
    getKv: async (k: string) => {
      if (mockFailRead) throw new Error('boom');
      return mockKv.get(k);
    },
    setKv: async (k: string, v: unknown) => void mockKv.set(k, v),
  },
}));

import { STEPS, clampStep, isLast, markOnboardingDone, nextStep, onboardingPending, prevStep, shouldShow } from './onboarding';

beforeEach(() => {
  mockKv.clear();
  mockFailRead = false;
});

describe('onboarding', () => {
  it('has three screens', () => expect(STEPS).toHaveLength(3));

  it('shows on first run, never after it was marked done (skip / complete)', async () => {
    expect(await onboardingPending()).toBe(true);
    await markOnboardingDone();
    expect(await onboardingPending()).toBe(false);
    expect(await onboardingPending()).toBe(false);
  });

  it('does not show when the store cannot be read', async () => {
    mockFailRead = true;
    expect(await onboardingPending()).toBe(false);
  });

  it('only a stored true hides it', () => {
    expect(shouldShow(undefined)).toBe(true);
    expect(shouldShow(false)).toBe(true);
    expect(shouldShow(true)).toBe(false);
  });

  it('steps stay in range', () => {
    expect(prevStep(0)).toBe(0);
    expect(nextStep(0)).toBe(1);
    expect(nextStep(2)).toBe(2);
    expect(clampStep(NaN)).toBe(0);
    expect(isLast(1)).toBe(false);
    expect(isLast(2)).toBe(true);
  });
});
