// First-run introduction: three short cards shown once after the first sign-in. Pure content + the "seen" flag (kv `onboarded`).
import { db } from '../storage/db';

export interface OnboardingStep {
  title: string;
  text: string;
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  { title: 'Willkommen bei SAMPLEVX', text: 'Ein kleines Studio für harte Techno-Tracks: Samples legen, Loops arrangieren, mixen und exportieren. Alles in Takten, 4/4.' },
  { title: 'Samples holen', text: 'Im Starter-Kit findest du 25 kostenlose Samples. Eigene Dateien lädst du in der Library hoch, mit Drive synchronisierst du Projekte und Samples. Packs gibt es im Shop.' },
  { title: 'Track bauen', text: 'Ziehe Samples auf die Spuren oder lass den AI Arranger einen Aufbau vorschlagen. Unter Einstellungen findest du Konto, Datenschutz und diese Einführung wieder.' },
];

/** Show the introduction only when it was never finished. */
export const shouldShowOnboarding = (seen: unknown): boolean => seen !== true;

/** Next step index, or null when the last one was passed. */
export const nextStep = (i: number, total = ONBOARDING_STEPS.length): number | null => (i + 1 < total ? i + 1 : null);

export async function onboardingSeen(): Promise<boolean> {
  return !shouldShowOnboarding(await db.getKv<boolean>('onboarded'));
}

export const finishOnboarding = (): Promise<void> => db.setKv('onboarded', true);
export const resetOnboarding = (): Promise<void> => db.setKv('onboarded', false);
