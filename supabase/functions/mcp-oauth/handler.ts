// SampleVX MCP OAuth 2.1 authorization server (issue #195): discovery, dynamic client registration, consent, token, revoke.
// Public clients only, PKCE S256 only, exact redirect URI match. The user signs in on the web app's /mcp-connect page with their
// SampleVX e-mail + password (+ TOTP when set up); this function verifies that with Supabase Auth itself and never trusts a user id
// from the browser. No Google OAuth, scope, token or Drive data is involved anywhere.
// Plain TypeScript, no imports but the shared Web Crypto helpers (fast cold start; jest runs the same code).
// @ts-ignore Deno needs the .ts extension, tsc does not allow it
import { ACCESS_TTL_SEC, CODE_TTL_SEC, REFRESH_TTL_SEC, SCOPE_READ, SCOPE_WRITE, SCOPES, UUID, hasWrite, parseScope, randomToken, same, sha256b64url, signAccessToken, verifyAccessToken, type OAuthConfig } from '../_shared/oauth.ts';

export type OAuthEnv = { oauth: OAuthConfig | null; supabaseUrl?: string; serviceKey?: string; anonKey?: string };
type Fetch = typeof fetch;
type Json = Record<string, unknown>;

const MAX_BODY = 16 * 1024;
const MAX_CLIENTS = 10000;

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version' };
const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extra } });
}
const oerr = (error: string, description: string, status = 400) => json({ error, error_description: description }, status, { ...CORS, ...NO_STORE });

/** Redirect URI rule: https, or http on a loopback host; no fragment, no credentials. */
export function validRedirect(u: unknown): u is string {
  if (typeof u !== 'string' || u.length > 2000) return false;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password || !url.hostname) return false;
  if (u.includes('#')) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

class Store {
  constructor(private env: OAuthEnv, private f: Fetch) {}
  private headers(extra: Record<string, string> = {}) {
    return { apikey: this.env.serviceKey!, Authorization: `Bearer ${this.env.serviceKey!}`, 'Content-Type': 'application/json', ...extra };
  }
  /** Rows, or null when the database answered an error. */
  async rest(path: string, init: RequestInit = {}): Promise<Json[] | null> {
    const res = await this.f(`${this.env.supabaseUrl!.replace(/\/$/, '')}/rest/v1/${path}`, { ...init, headers: this.headers((init.headers as Record<string, string>) ?? {}) });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text) return [];
    try {
      const v = JSON.parse(text);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  /** Exact row count from PostgREST's Content-Range (no rows are sent), null on error. */
  async count(table: string): Promise<number | null> {
    const res = await this.f(`${this.env.supabaseUrl!.replace(/\/$/, '')}/rest/v1/${table}?select=client_id`, { method: 'HEAD', headers: this.headers({ Prefer: 'count=exact', Range: '0-0' }) });
    const n = /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1];
    return res.ok && n ? Number(n) : null;
  }
  insert(table: string, row: Json): Promise<Json[] | null> {
    return this.rest(table, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
  }
  /** One conditional update; the rows it really changed come back (atomic claim: a second caller gets []). */
  update(pathWithFilter: string, patch: Json): Promise<Json[] | null> {
    return this.rest(pathWithFilter, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  }
  revokeGrant(grantId: string, nowIso: string) {
    return this.update(`mcp_oauth_grants?id=eq.${encodeURIComponent(grantId)}&revoked_at=is.null`, { revoked_at: nowIso });
  }
  async client(id: unknown): Promise<{ client_id: string; client_name: string; redirect_uris: string[] } | null> {
    if (typeof id !== 'string' || !UUID.test(id)) return null;
    const rows = await this.rest(`mcp_oauth_clients?client_id=eq.${id}&select=client_id,client_name,redirect_uris&limit=1`);
    return (rows?.[0] as { client_id: string; client_name: string; redirect_uris: string[] }) ?? null;
  }
}

async function readBody(req: Request): Promise<string | null> {
  const text = await req.text();
  return text.length > MAX_BODY ? null : text;
}

const trimPath = (p: string) => p.replace(/^\/(functions\/v1\/)?mcp-oauth/, '').replace(/\/+$/, '') || '/';

export async function handle(req: Request, env: OAuthEnv, f: Fetch = fetch, nowMs: number = Date.now()): Promise<Response> {
  const cfg = env.oauth;
  const path = trimPath(new URL(req.url).pathname);
  const method = req.method;
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Max-Age': '86400' } });
  if (!cfg) return new Response('OAuth is not configured', { status: 503 });

  // Discovery: static documents, no database, no await. Fast on a cold start.
  if (method === 'GET' && (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp')) {
    return json(
      { resource: cfg.resource, authorization_servers: [cfg.issuer], scopes_supported: SCOPES, bearer_methods_supported: ['header'], resource_name: 'SampleVX' },
      200,
      { ...CORS, 'Cache-Control': 'public, max-age=300' },
    );
  }
  if (method === 'GET' && path === '/.well-known/oauth-authorization-server') {
    return json(
      {
        issuer: cfg.issuer,
        authorization_endpoint: cfg.consentUrl,
        token_endpoint: `${cfg.issuer}/oauth/token`,
        registration_endpoint: `${cfg.issuer}/oauth/register`,
        revocation_endpoint: `${cfg.issuer}/oauth/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        revocation_endpoint_auth_methods_supported: ['none'],
        scopes_supported: SCOPES,
      },
      200,
      { ...CORS, 'Cache-Control': 'public, max-age=300' },
    );
  }

  if (method !== 'POST') return new Response('Not found', { status: 404 });
  if (!env.supabaseUrl || !env.serviceKey) return new Response('OAuth is not configured', { status: 503 });
  const store = new Store(env, f);
  const nowSec = Math.floor(nowMs / 1000);

  switch (path) {
    case '/oauth/register':
      return register(req, store, nowSec);
    case '/oauth/token':
      return token(req, cfg, store, nowMs);
    case '/oauth/revoke':
      return revoke(req, cfg, store, nowMs);
    case '/oauth/consent':
      return consent(req, cfg, env, store, f, nowMs);
    default:
      return new Response('Not found', { status: 404 });
  }
}

// ---------- dynamic client registration (RFC 7591), public clients ----------
async function register(req: Request, store: Store, nowSec: number): Promise<Response> {
  const text = await readBody(req);
  let b: Json;
  try {
    b = JSON.parse(text ?? '');
  } catch {
    return oerr('invalid_client_metadata', 'Body must be JSON.');
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return oerr('invalid_client_metadata', 'Body must be a JSON object.');
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 5 || !uris.every(validRedirect)) {
    return oerr('invalid_redirect_uri', 'redirect_uris: 1 to 5 URIs, https or http on localhost, no fragment.');
  }
  if (b.token_endpoint_auth_method !== undefined && b.token_endpoint_auth_method !== 'none') return oerr('invalid_client_metadata', 'Only public clients (token_endpoint_auth_method none).');
  const okList = (v: unknown, allowed: string[]) => v === undefined || (Array.isArray(v) && v.every((x) => typeof x === 'string' && allowed.includes(x)));
  if (!okList(b.grant_types, ['authorization_code', 'refresh_token']) || !okList(b.response_types, ['code'])) return oerr('invalid_client_metadata', 'Unsupported grant or response type.');
  const name = typeof b.client_name === 'string' ? b.client_name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 100) : '';
  // Open registration is bounded: a hard cap on stored clients.
  const total = await store.count('mcp_oauth_clients');
  if (total === null || total >= MAX_CLIENTS) return oerr('server_error', 'Registration is not available right now.', 503);
  const clientId = crypto.randomUUID();
  const rows = await store.insert('mcp_oauth_clients', { client_id: clientId, client_name: name || 'MCP client', redirect_uris: uris });
  if (!rows) return oerr('server_error', 'Registration failed.', 500);
  return json(
    {
      client_id: clientId,
      client_id_issued_at: nowSec,
      client_name: name || 'MCP client',
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPES.join(' '),
    },
    201,
    { ...CORS, ...NO_STORE },
  );
}

// ---------- token endpoint ----------
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/; // base64url of a SHA-256

async function token(req: Request, cfg: OAuthConfig, store: Store, nowMs: number): Promise<Response> {
  const text = await readBody(req);
  if (text === null) return oerr('invalid_request', 'Body too large.');
  const p = new URLSearchParams(text);
  const grantType = p.get('grant_type');
  const nowSec = Math.floor(nowMs / 1000);
  const nowIso = new Date(nowMs).toISOString();
  const resource = p.get('resource');
  if (resource && resource.replace(/\/+$/, '') !== cfg.resource) return oerr('invalid_target', 'Unknown resource.');
  const client = await store.client(p.get('client_id'));
  if (!client) return oerr('invalid_client', 'Unknown client_id.', 401);

  const issue = async (grant: { id: string; user_id: string; scope: string }, scope: string[]) => {
    const refresh = randomToken();
    const saved = await store.insert('mcp_oauth_refresh_tokens', {
      token_hash: await sha256b64url(refresh),
      grant_id: grant.id,
      expires_at: new Date(nowMs + REFRESH_TTL_SEC * 1000).toISOString(),
    });
    if (!saved) return oerr('server_error', 'Could not save the token.', 500);
    const access = await signAccessToken(cfg, { sub: grant.user_id, scope, clientId: client.client_id, grantId: grant.id }, nowSec);
    return json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_SEC, refresh_token: refresh, scope: scope.join(' ') }, 200, { ...CORS, ...NO_STORE });
  };
  type Grant = { id: string; user_id: string; client_id: string; scope: string; revoked_at: string | null };
  const getGrant = async (id: string): Promise<Grant | 'none' | null> => {
    const rows = await store.rest(`mcp_oauth_grants?id=eq.${encodeURIComponent(id)}&select=id,user_id,client_id,scope,revoked_at&limit=1`);
    return rows ? ((rows[0] as Grant | undefined) ?? 'none') : null;
  };

  if (grantType === 'authorization_code') {
    const code = p.get('code') ?? '';
    const verifier = p.get('code_verifier') ?? '';
    const redirectUri = p.get('redirect_uri') ?? '';
    if (!code || !VERIFIER.test(verifier)) return oerr('invalid_request', 'code and a valid code_verifier are required.');
    const hash = await sha256b64url(code);
    // Single use: only one caller can flip used_at from null; everyone else gets nothing.
    const claimed = await store.update(`mcp_oauth_codes?code_hash=eq.${hash}&used_at=is.null&expires_at=gt.${encodeURIComponent(nowIso)}`, { used_at: nowIso });
    if (!claimed) return oerr('server_error', 'Try again.', 503);
    const row = claimed[0] as { client_id: string; redirect_uri: string; code_challenge: string; grant_id: string } | undefined;
    if (!row) {
      // Unknown, expired or already used. A used code means somebody replays it: end the grant it created.
      const old = await store.rest(`mcp_oauth_codes?code_hash=eq.${hash}&select=grant_id,used_at&limit=1`);
      const prev = old?.[0] as { grant_id: string; used_at: string | null } | undefined;
      if (prev?.used_at) await store.revokeGrant(prev.grant_id, nowIso);
      return oerr('invalid_grant', 'Code is invalid, expired or already used.');
    }
    if (row.client_id !== client.client_id || row.redirect_uri !== redirectUri) return oerr('invalid_grant', 'client_id or redirect_uri does not match the authorization request.');
    if (!same(await sha256b64url(verifier), row.code_challenge)) return oerr('invalid_grant', 'PKCE verification failed.');
    const grant = await getGrant(row.grant_id);
    if (grant === null) return oerr('server_error', 'Try again.', 503);
    if (grant === 'none' || grant.revoked_at) return oerr('invalid_grant', 'The grant was revoked.');
    return issue(grant, parseScope(grant.scope));
  }

  if (grantType === 'refresh_token') {
    const given = p.get('refresh_token') ?? '';
    if (!given) return oerr('invalid_request', 'refresh_token is required.');
    const hash = await sha256b64url(given);
    // Rotation: the old token is spent atomically; a second use of it is theft or a bug, and ends the whole grant.
    const claimed = await store.update(`mcp_oauth_refresh_tokens?token_hash=eq.${hash}&used_at=is.null&expires_at=gt.${encodeURIComponent(nowIso)}`, { used_at: nowIso });
    if (!claimed) return oerr('server_error', 'Try again.', 503);
    const row = claimed[0] as { grant_id: string } | undefined;
    if (!row) {
      const old = await store.rest(`mcp_oauth_refresh_tokens?token_hash=eq.${hash}&select=grant_id,used_at&limit=1`);
      const prev = old?.[0] as { grant_id: string; used_at: string | null } | undefined;
      if (prev?.used_at) await store.revokeGrant(prev.grant_id, nowIso);
      return oerr('invalid_grant', 'Refresh token is invalid, expired or already used.');
    }
    const grant = await getGrant(row.grant_id);
    if (grant === null) return oerr('server_error', 'Try again.', 503);
    if (grant === 'none' || grant.revoked_at || grant.client_id !== client.client_id) return oerr('invalid_grant', 'The grant was revoked or belongs to another client.');
    const granted = parseScope(grant.scope);
    let scope = granted;
    if (p.get('scope')) {
      const asked = parseScope(p.get('scope'));
      if (!asked.length || p.get('scope')!.split(/\s+/).filter(Boolean).length !== asked.length || !asked.every((s) => granted.includes(s))) return oerr('invalid_scope', 'Scope is wider than the grant.');
      scope = asked;
    }
    return issue(grant, scope);
  }
  return oerr('unsupported_grant_type', 'authorization_code or refresh_token.');
}

// ---------- revocation (RFC 7009) ----------
async function revoke(req: Request, cfg: OAuthConfig, store: Store, nowMs: number): Promise<Response> {
  const text = await readBody(req);
  const t = new URLSearchParams(text ?? '').get('token') ?? '';
  const ok = () => new Response(null, { status: 200, headers: { ...CORS, ...NO_STORE } });
  if (!t) return ok();
  const nowIso = new Date(nowMs).toISOString();
  if (t.split('.').length === 3) {
    const c = await verifyAccessToken(cfg, t, Math.floor(nowMs / 1000));
    if (c) await store.revokeGrant(c.gid, nowIso);
    return ok();
  }
  const rows = await store.rest(`mcp_oauth_refresh_tokens?token_hash=eq.${await sha256b64url(t)}&select=grant_id&limit=1`);
  const row = rows?.[0] as { grant_id: string } | undefined;
  if (row) await store.revokeGrant(row.grant_id, nowIso);
  return ok();
}

// ---------- consent: the JSON API behind the static /mcp-connect page ----------
type AuthParams = { client_id: string; redirect_uri: string; response_type: string; code_challenge: string; code_challenge_method: string; scope?: string; state?: string; resource?: string };
type Checked = { fatal: string } | { redirect: string } | { client: { client_id: string; client_name: string; redirect_uris: string[] }; params: AuthParams; requested: string[] };

function redirectWith(base: string, vals: Record<string, string | undefined>): string {
  const u = new URL(base);
  for (const [k, v] of Object.entries(vals)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}

async function checkRequest(raw: unknown, cfg: OAuthConfig, store: Store): Promise<Checked> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Json;
  const str = (k: string, max = 2000) => (typeof r[k] === 'string' && (r[k] as string).length <= max ? (r[k] as string) : undefined);
  const client = await store.client(str('client_id', 64));
  const redirect = str('redirect_uri');
  // Unknown client or redirect: never redirect anywhere, tell the user on the page.
  if (!client) return { fatal: 'Unbekannte oder ungültige App (client_id).' };
  if (!redirect || !client.redirect_uris.includes(redirect)) return { fatal: 'Die Rücksprung-Adresse (redirect_uri) ist für diese App nicht registriert.' };
  const state = str('state');
  const fail = (error: string, description: string) => ({ redirect: redirectWith(redirect, { error, error_description: description, state, iss: cfg.issuer }) });
  if (str('response_type') !== 'code') return fail('unsupported_response_type', 'response_type must be code.');
  const challenge = str('code_challenge', 128);
  if (!challenge || !CHALLENGE.test(challenge)) return fail('invalid_request', 'A PKCE code_challenge (S256) is required.');
  if (str('code_challenge_method') !== 'S256') return fail('invalid_request', 'code_challenge_method must be S256.');
  const resource = str('resource');
  if (resource && resource.replace(/\/+$/, '') !== cfg.resource) return fail('invalid_target', 'Unknown resource.');
  const scopeText = str('scope');
  const requested = scopeText ? parseScope(scopeText) : [SCOPE_READ];
  if (!requested.length) return fail('invalid_scope', 'Unknown scope.');
  return {
    client,
    requested: requested.includes(SCOPE_READ) ? requested : [SCOPE_READ, ...requested],
    params: { client_id: client.client_id, redirect_uri: redirect, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', scope: scopeText, state, resource },
  };
}

type SbUser = { id: string; factors: { id: string; factor_type: string; status: string }[] };

async function consent(req: Request, cfg: OAuthConfig, env: OAuthEnv, store: Store, f: Fetch, nowMs: number): Promise<Response> {
  const headers = { ...NO_STORE };
  const fail = (status: number, error: string, message: string) => json({ error, message }, status, headers);
  // Only the consent page of this app may call this (a password is typed there): same-origin, checked on the server.
  if (req.headers.get('origin') !== new URL(cfg.consentUrl).origin) return fail(403, 'forbidden', 'Anfrage nicht erlaubt.');
  if (!env.anonKey) return new Response('OAuth is not configured', { status: 503 });
  const text = await readBody(req);
  let b: Json;
  try {
    b = JSON.parse(text ?? '');
  } catch {
    return fail(400, 'invalid_request', 'Ungültige Anfrage.');
  }
  const checked = await checkRequest(b.params, cfg, store);
  if ('fatal' in checked) return fail(400, 'invalid_request', checked.fatal);
  if ('redirect' in checked) return json({ redirect: checked.redirect }, 200, headers);
  const { client, params, requested } = checked;
  const step = b.step;

  if (step === 'inspect') {
    return json({ client_name: client.client_name, redirect_host: new URL(params.redirect_uri).host, wants_write: hasWrite(requested) }, 200, headers);
  }
  if (step === 'deny') {
    return json({ redirect: redirectWith(params.redirect_uri, { error: 'access_denied', error_description: 'The user denied the request.', state: params.state, iss: cfg.issuer }) }, 200, headers);
  }

  const base = env.supabaseUrl!.replace(/\/$/, '');
  const sb = async (path: string, init: RequestInit & { bearer?: string }) => {
    const { bearer, ...rest } = init;
    return f(`${base}/auth/v1/${path}`, { ...rest, headers: { apikey: env.anonKey!, 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) } });
  };
  /** The user behind an access token, as Supabase Auth itself says it. */
  const userOf = async (accessToken: string): Promise<SbUser | null> => {
    const res = await sb('user', { method: 'GET', bearer: accessToken });
    if (!res.ok) return null;
    const u = (await res.json().catch(() => null)) as Partial<SbUser> | null;
    return u && typeof u.id === 'string' && UUID.test(u.id) ? { id: u.id, factors: Array.isArray(u.factors) ? u.factors : [] } : null;
  };
  const jwtAal = (t: string) => {
    try {
      return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal as string | undefined;
    } catch {
      return undefined;
    }
  };
  const finish = async (user: SbUser) => {
    const wantWrite = b.write === true && hasWrite(requested);
    const scope = wantWrite ? [SCOPE_READ, SCOPE_WRITE] : [SCOPE_READ];
    const grants = await store.insert('mcp_oauth_grants', { user_id: user.id, client_id: client.client_id, scope: scope.join(' ') });
    const grantId = (grants?.[0] as { id?: string } | undefined)?.id;
    if (!grantId) return fail(500, 'server_error', 'Die Verbindung konnte nicht gespeichert werden.');
    const code = randomToken();
    const saved = await store.insert('mcp_oauth_codes', {
      code_hash: await sha256b64url(code),
      grant_id: grantId,
      client_id: client.client_id,
      redirect_uri: params.redirect_uri,
      code_challenge: params.code_challenge,
      expires_at: new Date(nowMs + CODE_TTL_SEC * 1000).toISOString(),
    });
    if (!saved) return fail(500, 'server_error', 'Die Verbindung konnte nicht gespeichert werden.');
    return json({ redirect: redirectWith(params.redirect_uri, { code, state: params.state, iss: cfg.issuer }) }, 200, headers);
  };

  if (step === 'login') {
    const email = typeof b.email === 'string' ? b.email.trim() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    if (!email || email.length > 320 || !password || password.length > 1024) return fail(400, 'invalid_login', 'E-Mail und Passwort eingeben.');
    const res = await sb('token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (res.status === 429) return fail(429, 'rate_limited', 'Zu viele Versuche. Bitte später noch einmal.');
    if (!res.ok) return fail(401, 'invalid_login', 'E-Mail oder Passwort stimmt nicht.');
    const session = (await res.json().catch(() => null)) as { access_token?: string } | null;
    const at = session?.access_token;
    if (!at) return fail(401, 'invalid_login', 'E-Mail oder Passwort stimmt nicht.');
    const user = await userOf(at);
    if (!user) return fail(401, 'invalid_login', 'E-Mail oder Passwort stimmt nicht.');
    const totp = user.factors.find((x) => x.factor_type === 'totp' && x.status === 'verified');
    if (totp) return json({ mfa_required: true, factor_id: totp.id, access_token: at }, 200, headers);
    return finish(user);
  }

  if (step === 'mfa') {
    const m = (b.mfa && typeof b.mfa === 'object' ? b.mfa : {}) as Json;
    const at = typeof m.access_token === 'string' ? m.access_token : '';
    const factorId = typeof m.factor_id === 'string' && UUID.test(m.factor_id) ? m.factor_id : '';
    const code = typeof m.code === 'string' ? m.code.replace(/\s+/g, '') : '';
    if (!at || !factorId || !/^\d{6,8}$/.test(code)) return fail(400, 'invalid_login', 'Bitte den 6-stelligen Code eingeben.');
    const user = await userOf(at);
    if (!user || !user.factors.some((x) => x.id === factorId && x.factor_type === 'totp' && x.status === 'verified')) return fail(401, 'invalid_login', 'Anmeldung abgelaufen. Bitte neu anmelden.');
    const ch = await sb(`factors/${factorId}/challenge`, { method: 'POST', bearer: at, body: '{}' });
    const challenge = ch.ok ? ((await ch.json().catch(() => null)) as { id?: string } | null) : null;
    if (!challenge?.id) return fail(401, 'invalid_login', 'Anmeldung abgelaufen. Bitte neu anmelden.');
    const ver = await sb(`factors/${factorId}/verify`, { method: 'POST', bearer: at, body: JSON.stringify({ challenge_id: challenge.id, code }) });
    if (ver.status === 429) return fail(429, 'rate_limited', 'Zu viele Versuche. Bitte später noch einmal.');
    if (!ver.ok) return fail(401, 'invalid_mfa', 'Der Code stimmt nicht.');
    const s2 = (await ver.json().catch(() => null)) as { access_token?: string } | null;
    const user2 = s2?.access_token && jwtAal(s2.access_token) === 'aal2' ? await userOf(s2.access_token) : null;
    if (!user2 || user2.id !== user.id) return fail(401, 'invalid_mfa', 'Der Code stimmt nicht.');
    return finish(user2);
  }
  return fail(400, 'invalid_request', 'Ungültige Anfrage.');
}
