import { nextStep, ONBOARDING_STEPS, shouldShowOnboarding } from './onboarding';

describe('onboarding', () => {
  it('shows until it was finished', () => {
    expect(shouldShowOnboarding(undefined)).toBe(true);
    expect(shouldShowOnboarding(false)).toBe(true);
    expect(shouldShowOnboarding(true)).toBe(false);
  });
  it('walks the steps and ends with null', () => {
    expect(ONBOARDING_STEPS.length).toBeGreaterThanOrEqual(3);
    expect(nextStep(0)).toBe(1);
    expect(nextStep(ONBOARDING_STEPS.length - 1)).toBeNull();
  });
});
