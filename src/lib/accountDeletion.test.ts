jest.mock('./supabase', () => ({ supabase: () => ({ rpc: jest.fn() }) }));
import { deleteAccount, deleteErrorText, isMissingDeleteFunction } from './accountDeletion';

describe('account deletion', () => {
  it('returns null when the function succeeds and calls delete_my_account', async () => {
    const rpc = jest.fn().mockResolvedValue({ error: null });
    expect(await deleteAccount(rpc)).toBeNull();
    expect(rpc).toHaveBeenCalledWith('delete_my_account');
  });
  it('says the SQL is missing instead of faking success', async () => {
    const text = await deleteAccount(async () => ({ error: { code: 'PGRST202', message: 'Could not find the function public.delete_my_account' } }));
    expect(text).toContain('NICHT gelöscht');
    expect(text).toContain('delete-account.sql');
  });
  it('reports other errors and thrown errors', async () => {
    expect(await deleteAccount(async () => ({ error: { message: 'boom' } }))).toContain('boom');
    expect(await deleteAccount(async () => { throw new Error('offline'); })).toContain('offline');
  });
  it('detects the missing function', () => {
    expect(isMissingDeleteFunction({ code: '42883' })).toBe(true);
    expect(isMissingDeleteFunction({ message: 'x' })).toBe(false);
    expect(isMissingDeleteFunction(null)).toBe(false);
    expect(deleteErrorText({ message: 'x' })).toContain('x');
  });
});
