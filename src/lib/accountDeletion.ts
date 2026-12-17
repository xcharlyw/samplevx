import { supabase } from './supabase';

/** What the app asks the user to type / tick before the account goes. */
export const DELETE_CONFIRM_TITLE = 'Konto endgültig löschen?';
export const DELETE_CONFIRM_TEXT =
  'Dein SAMPLEVX-Konto und die zugehörigen Daten auf dem Server (Profil, Freunde, Chats, geteilte Samples, Plugin-Schlüssel) werden gelöscht. Das kann nicht rückgängig gemacht werden. Dateien in deinem Google Drive und Daten auf diesem Gerät bleiben bestehen.';

/** Service answers that mean "the SQL function is not installed yet" (Postgres 42883, PostgREST PGRST202 / 404). */
export function isMissingDeleteFunction(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const m = (error.message ?? '').toLowerCase();
  return error.code === 'PGRST202' || error.code === '42883' || m.includes('could not find the function') || m.includes('delete_my_account') && m.includes('not exist');
}

/** German text for a failed deletion. Never pretends it worked. */
export function deleteErrorText(error: { code?: string; message?: string }): string {
  if (isMissingDeleteFunction(error))
    return 'Löschen am Server ist noch nicht eingerichtet (supabase/delete-account.sql fehlt). Dein Konto wurde NICHT gelöscht.';
  return `Konto konnte nicht gelöscht werden: ${error.message ?? 'unbekannter Fehler'}. Dein Konto wurde NICHT gelöscht.`;
}

/**
 * Deletes the signed-in user's server account through the database function `delete_my_account()` (own session only, no
 * service-role key in the app). Returns an error text, or null when it worked. The caller signs out afterwards.
 */
export async function deleteAccount(
  rpc: (fn: string) => PromiseLike<{ error: { code?: string; message?: string } | null }> = (fn) => supabase().rpc(fn),
): Promise<string | null> {
  try {
    const { error } = await rpc('delete_my_account');
    return error ? deleteErrorText(error) : null;
  } catch (e) {
    return deleteErrorText({ message: e instanceof Error ? e.message : String(e) });
  }
}
