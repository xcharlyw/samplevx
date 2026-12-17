import { db } from '../storage/db';

// First-run onboarding (issue #220): three short screens, skippable, shown once. The flag lives in kv like other per-device
// preferences (never synced). Any way out (Skip, Create project, Import audio) marks it done.

export const ONBOARDING_KEY = 'onboardingDone';

export interface Step {
  icon: string;
  title: string;
  text: string;
}

export const STEPS: Step[] = [
  { icon: '▦', title: 'Beats auf dem Handy', text: 'Baue Kick, Bass, Loops und Synths direkt auf dem Handy: tippen, ziehen, fertig.' },
  { icon: '⤓', title: 'Importieren & aufnehmen', text: 'Hole eigene Audios vom Gerät oder nimm etwas mit dem Mikrofon auf.' },
  { icon: '◈', title: 'Packs & Export', text: 'Nutze Sample-Packs aus der Library und exportiere deinen Track als Audio.' },
];

/** Show only when nothing was stored yet. A read error counts as "done" so a broken store never traps the user in it. */
export function shouldShow(stored: unknown): boolean {
  return stored !== true;
}

export function clampStep(i: number): number {
  return Math.max(0, Math.min(STEPS.length - 1, Math.floor(i) || 0));
}

export const isLast = (i: number) => i >= STEPS.length - 1;

export function nextStep(i: number): number {
  return clampStep(i + 1);
}

export function prevStep(i: number): number {
  return clampStep(i - 1);
}

export async function onboardingPending(): Promise<boolean> {
  try {
    return shouldShow(await db.getKv<boolean>(ONBOARDING_KEY));
  } catch {
    return false;
  }
}

export async function markOnboardingDone(): Promise<void> {
  try {
    await db.setKv(ONBOARDING_KEY, true);
  } catch {
    /* the flag is a convenience, not worth an error */
  }
}
