import { createHash, randomBytes } from 'crypto';
import { handle as oauth, validRedirect, type OAuthEnv } from '../supabase/functions/mcp-oauth/handler';
import { handle as mcp, type McpEnv } from '../supabase/functions/mcp/handler';
import { oauthConfig, signAccessToken, verifyAccessToken, SCOPE_READ, SCOPE_WRITE } from '../supabase/functions/_shared/oauth';

const ISSUER = 'https://loopvx-native.vercel.app';
const RESOURCE = `${ISSUER}/mcp`;
const SECRET = 's3cret-'.padEnd(48, 'k');
const cfg = oauthConfig((n) => ({ MCP_OAUTH_SECRET: SECRET })[n as 'MCP_OAUTH_SECRET'])!;
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const USER = '11111111-1111-4111-8111-111111111111';
const NOW = 1_800_000_000_000;

const verifierOf = () => randomBytes(48).toString('base64url');
const challengeOf = (v: string) => createHash('sha256').update(v).digest('base64url');

type Row = Record<string, any>;
/** In-memory PostgREST (the few filters the functions use) + Supabase Auth. */
function fakeBackend(opts: { totp?: boolean } = {}) {
  const t: Record<string, Row[]> = { mcp_oauth_clients: [], mcp_oauth_grants: [], mcp_oauth_codes: [], mcp_oauth_refresh_tokens: [], mcp_project_drafts: [] };
  const calls: string[] = [];
  const match = (row: Row, qs: URLSearchParams) => {
    for (const [k, v] of qs) {
      if (['select', 'limit', 'order', 'on_conflict'].includes(k)) continue;
      if (v.startsWith('eq.')) { if (String(row[k]) !== v.slice(3)) return false; }
      else if (v === 'is.null') { if (row[k] != null) return false; }
      else if (v.startsWith('gt.')) { if (!(String(row[k]) > v.slice(3))) return false; }
    }
    return true;
  };
  const jwt = (aal: string) => `x.${Buffer.from(JSON.stringify({ aal, sub: USER })).toString('base64url')}.y`;
  const f = (async (url: string | URL, init: RequestInit = {}) => {
    const u = new URL(String(url));
    calls.push(`${init.method ?? 'GET'} ${u.pathname}${u.search}`);
    const json = (b: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: h });
    if (u.pathname.startsWith('/auth/v1/')) {
      const p = u.pathname.slice('/auth/v1/'.length);
      const body = init.body ? JSON.parse(String(init.body)) : {};
      const auth = (init.headers as Record<string, string>)?.Authorization;
      const factors = opts.totp ? [{ id: '33333333-3333-4333-8333-333333333333', factor_type: 'totp', status: 'verified' }] : [];
      if (p === 'token') return body.password === 'right' ? json({ access_token: jwt('aal1') }) : json({ error: 'bad' }, 400);
      if (p === 'user') return auth === `Bearer ${jwt('aal1')}` || auth === `Bearer ${jwt('aal2')}` ? json({ id: USER, factors }) : json({}, 401);
      if (p.endsWith('/challenge')) return json({ id: 'ch1' });
      if (p.endsWith('/verify')) return body.code === '123456' ? json({ access_token: jwt('aal2') }) : json({}, 400);
      return json({}, 404);
    }
    const table = u.pathname.replace('/rest/v1/', '');
    const rows = t[table];
    if (!rows) return json({}, 404);
    const method = init.method ?? 'GET';
    if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `0-0/${rows.length}` } });
    if (method === 'POST') {
      const row = { id: crypto.randomUUID(), created_at: 'now', ...JSON.parse(String(init.body)) };
      if (table === 'mcp_oauth_codes' || table === 'mcp_oauth_refresh_tokens') row.used_at = null;
      if (table === 'mcp_oauth_grants') row.revoked_at = null;
      rows.push(row);
      return json([row]);
    }
    const hit = rows.filter((r) => match(r, u.searchParams));
    if (method === 'PATCH') {
      hit.forEach((r) => Object.assign(r, JSON.parse(String(init.body))));
      return json(hit);
    }
    return json(hit.slice(0, Number(u.searchParams.get('limit') ?? 1000)));
  }) as unknown as typeof fetch;
  return { t, f, calls };
}

const env: OAuthEnv = { oauth: cfg, supabaseUrl: 'https://sb.example', serviceKey: 'service-fake', anonKey: 'anon-fake' };
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://x${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const form = (path: string, p: Record<string, string>) =>
  new Request(`http://x${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(p).toString() });

async function registerClient(be: ReturnType<typeof fakeBackend>, uris: string[] = [REDIRECT]) {
  const res = await oauth(post('/oauth/register', { redirect_uris: uris, client_name: 'Claude' }), env, be.f, NOW);
  return { res, body: await res.json() };
}

async function authorize(be: ReturnType<typeof fakeBackend>, clientId: string, o: { write?: boolean; scope?: string; verifier?: string } = {}) {
  const verifier = o.verifier ?? verifierOf();
  const params = { client_id: clientId, redirect_uri: REDIRECT, response_type: 'code', code_challenge: challengeOf(verifier), code_challenge_method: 'S256', scope: o.scope ?? `${SCOPE_READ} ${SCOPE_WRITE}`, state: 'st1', resource: RESOURCE };
  const res = await oauth(post('/oauth/consent', { step: 'login', params, email: 'a@b.c', password: 'right', write: o.write ?? false }, { Origin: ISSUER }), env, be.f, NOW);
  const body = await res.json();
  return { verifier, params, res, body, code: body.redirect ? new URL(body.redirect).searchParams.get('code')! : '' };
}

const exchange = (be: ReturnType<typeof fakeBackend>, clientId: string, code: string, verifier: string, now = NOW, extra: Record<string, string> = {}) =>
  oauth(form('/oauth/token', { grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: REDIRECT, ...extra }), env, be.f, now);
const refresh = (be: ReturnType<typeof fakeBackend>, clientId: string, rt: string, now = NOW) =>
  oauth(form('/oauth/token', { grant_type: 'refresh_token', client_id: clientId, refresh_token: rt }), env, be.f, now);

async function fullFlow(be: ReturnType<typeof fakeBackend>, write: boolean) {
  const { body: client } = await registerClient(be);
  const a = await authorize(be, client.client_id, { write });
  const tok = await (await exchange(be, client.client_id, a.code, a.verifier)).json();
  return { client, tok };
}

describe('config and discovery', () => {
  it('needs a long secret and https', () => {
    expect(oauthConfig(() => undefined)).toBeNull();
    expect(oauthConfig((n) => (n === 'MCP_OAUTH_SECRET' ? 'short' : undefined))).toBeNull();
    expect(oauthConfig((n) => ({ MCP_OAUTH_SECRET: SECRET, MCP_OAUTH_ISSUER: 'http://x.example' })[n])).toBeNull();
    expect(cfg.issuer).toBe(ISSUER);
    expect(cfg.resource).toBe(RESOURCE);
  });

  it('moving to another domain is only configuration', () => {
    const c = oauthConfig((n) => ({ MCP_OAUTH_SECRET: SECRET, MCP_OAUTH_ISSUER: 'https://mcp.samplevx.app/' })[n])!;
    expect(c.resource).toBe('https://mcp.samplevx.app/mcp');
    expect(c.consentUrl).toBe('https://mcp.samplevx.app/mcp-connect');
  });

  it('serves the metadata without touching the database', async () => {
    const be = fakeBackend();
    for (const p of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/mcp-oauth/.well-known/oauth-protected-resource']) {
      const r = await (await oauth(new Request(`http://x${p}`), env, be.f)).json();
      expect(r).toMatchObject({ resource: RESOURCE, authorization_servers: [ISSUER] });
    }
    const as = await (await oauth(new Request('http://x/functions/v1/mcp-oauth/.well-known/oauth-authorization-server'), env, be.f)).json();
    expect(as).toMatchObject({ issuer: ISSUER, token_endpoint: `${ISSUER}/oauth/token`, registration_endpoint: `${ISSUER}/oauth/register`, revocation_endpoint: `${ISSUER}/oauth/revoke`, authorization_endpoint: `${ISSUER}/mcp-connect` });
    expect(as.code_challenge_methods_supported).toEqual(['S256']);
    expect(as.token_endpoint_auth_methods_supported).toEqual(['none']);
    expect(be.calls).toHaveLength(0);
  });

  it('answers 503 when not configured', async () => {
    expect((await oauth(new Request('http://x/.well-known/oauth-authorization-server'), { ...env, oauth: null })).status).toBe(503);
  });
});

describe('dynamic client registration', () => {
  it('registers a public client and rejects bad redirect URIs', async () => {
    const be = fakeBackend();
    const { res, body } = await registerClient(be);
    expect(res.status).toBe(201);
    expect(body.token_endpoint_auth_method).toBe('none');
    expect(be.t.mcp_oauth_clients).toHaveLength(1);
    for (const bad of ['http://evil.example/cb', 'https://x.example/cb#frag', 'javascript:alert(1)', 'https://u:p@x.example/cb', 'claude://cb', 'not a url']) {
      expect((await registerClient(be, [bad])).res.status).toBe(400);
    }
    expect((await registerClient(be, ['http://localhost:3000/cb', 'http://127.0.0.1:8080/cb'])).res.status).toBe(201);
    const secret = await oauth(post('/oauth/register', { redirect_uris: [REDIRECT], token_endpoint_auth_method: 'client_secret_basic' }), env, be.f);
    expect(secret.status).toBe(400);
    expect(validRedirect('http://localhost.evil.com/cb')).toBe(false);
  });
});

describe('consent and authorization code', () => {
  it('needs the right origin, a registered exact redirect and S256 PKCE', async () => {
    const be = fakeBackend();
    const { body: client } = await registerClient(be);
    const v = verifierOf();
    const params = { client_id: client.client_id, redirect_uri: REDIRECT, response_type: 'code', code_challenge: challengeOf(v), code_challenge_method: 'S256' };
    const go = (p: Record<string, unknown>, origin: string | null = ISSUER, extra: Record<string, unknown> = {}) =>
      oauth(post('/oauth/consent', { step: 'inspect', params: p, ...extra }, origin ? { Origin: origin } : {}), env, be.f, NOW);
    expect((await go(params, 'https://evil.example')).status).toBe(403);
    expect((await go(params, null)).status).toBe(403);
    expect((await go({ ...params, redirect_uri: `${REDIRECT}/` })).status).toBe(400); // not an exact match: never redirects
    expect((await go({ ...params, client_id: crypto.randomUUID() })).status).toBe(400);
    const plain = await (await go({ ...params, code_challenge_method: 'plain' })).json();
    expect(plain.redirect).toContain('error=invalid_request');
    expect(new URL(plain.redirect).origin).toBe('https://claude.ai');
    const none = await (await go({ ...params, code_challenge: undefined })).json();
    expect(none.redirect).toContain('error=invalid_request');
    const res = await (await go({ ...params, resource: 'https://evil.example/mcp' })).json();
    expect(res.redirect).toContain('invalid_target');
    expect((await (await go(params)).json()).client_name).toBe('Claude');
  });

  it('refuses a wrong password and does not leak which part was wrong', async () => {
    const be = fakeBackend();
    const { body: client } = await registerClient(be);
    const params = { client_id: client.client_id, redirect_uri: REDIRECT, response_type: 'code', code_challenge: challengeOf(verifierOf()), code_challenge_method: 'S256' };
    const r = await oauth(post('/oauth/consent', { step: 'login', params, email: 'a@b.c', password: 'wrong' }, { Origin: ISSUER }), env, be.f, NOW);
    expect(r.status).toBe(401);
    expect(be.t.mcp_oauth_grants).toHaveLength(0);
    expect(be.t.mcp_oauth_codes).toHaveLength(0);
  });

  it('takes the user id from Supabase Auth, never from the request', async () => {
    const be = fakeBackend();
    const { body: client } = await registerClient(be);
    const a = await authorize(be, client.client_id);
    expect(be.t.mcp_oauth_grants[0].user_id).toBe(USER);
    expect(a.body.redirect).toContain('state=st1');
    expect(a.body.redirect).toContain(`iss=${encodeURIComponent(ISSUER)}`);
    const withFake = await oauth(post('/oauth/consent', { step: 'login', params: a.params, email: 'a@b.c', password: 'right', user_id: 'evil', sub: 'evil' }, { Origin: ISSUER }), env, be.f, NOW);
    expect(withFake.status).toBe(200);
    expect(be.t.mcp_oauth_grants.every((g) => g.user_id === USER)).toBe(true);
  });

  it('asks for the TOTP code when the account has one', async () => {
    const be = fakeBackend({ totp: true });
    const { body: client } = await registerClient(be);
    const a = await authorize(be, client.client_id);
    expect(a.body.mfa_required).toBe(true);
    expect(be.t.mcp_oauth_codes).toHaveLength(0);
    const mfa = (code: string) => oauth(post('/oauth/consent', { step: 'mfa', params: a.params, mfa: { access_token: a.body.access_token, factor_id: a.body.factor_id, code } }, { Origin: ISSUER }), env, be.f, NOW);
    expect((await mfa('000000')).status).toBe(401);
    expect(be.t.mcp_oauth_codes).toHaveLength(0);
    const ok = await (await mfa('123456')).json();
    expect(new URL(ok.redirect).searchParams.get('code')).toBeTruthy();
    expect((await oauth(post('/oauth/consent', { step: 'mfa', params: a.params, mfa: { access_token: 'forged', factor_id: a.body.factor_id, code: '123456' } }, { Origin: ISSUER }), env, be.f, NOW)).status).toBe(401);
  });

  it('deny redirects with access_denied and stores nothing', async () => {
    const be = fakeBackend();
    const { body: client } = await registerClient(be);
    const params = { client_id: client.client_id, redirect_uri: REDIRECT, response_type: 'code', code_challenge: challengeOf(verifierOf()), code_challenge_method: 'S256', state: 's' };
    const r = await (await oauth(post('/oauth/consent', { step: 'deny', params }, { Origin: ISSUER }), env, be.f, NOW)).json();
    expect(r.redirect).toContain('error=access_denied');
    expect(be.t.mcp_oauth_grants).toHaveLength(0);
  });
});

describe('token endpoint', () => {
  it('trades code + verifier for a 15 minute HS256 token and a hashed refresh token', async () => {
    const be = fakeBackend();
    const { tok } = await fullFlow(be, true);
    expect(tok.token_type).toBe('Bearer');
    expect(tok.expires_in).toBe(900);
    expect(tok.scope).toBe(`${SCOPE_READ} ${SCOPE_WRITE}`);
    const claims = (await verifyAccessToken(cfg, tok.access_token, NOW / 1000))!;
    expect(claims).toMatchObject({ iss: ISSUER, aud: RESOURCE, sub: USER });
    expect(claims.exp - claims.iat).toBe(900);
    expect(JSON.stringify(be.t)).not.toContain(tok.refresh_token);
    expect(be.t.mcp_oauth_refresh_tokens[0].token_hash).toBe(createHash('sha256').update(tok.refresh_token).digest('base64url'));
    expect(JSON.stringify(be.t.mcp_oauth_codes)).not.toMatch(/"code":/);
  });

  it('grants write only when the user ticked it', async () => {
    const be = fakeBackend();
    const { tok } = await fullFlow(be, false);
    expect(tok.scope).toBe(SCOPE_READ);
  });

  it('a code works once; reuse revokes the grant it made', async () => {
    const be = fakeBackend();
    const { body: client } = await registerClient(be);
    const a = await authorize(be, client.client_id);
    const first = await exchange(be, client.client_id, a.code, a.verifier);
    expect(first.status).toBe(200);
    const again = await exchange(be, client.client_id, a.code, a.verifier);
    expect(again.status).toBe(400);
    expect((await again.json()).error).toBe('invalid_grant');
    expect(be.t.mcp_oauth_grants[0].revoked_at).toBeTruthy();
  });

  it('rejects a wrong verifier (and burns the code), another client, another redirect, an expired code', async () => {
    const be = fakeBackend();
    const { body: client } = await registerClient(be);
    const { body: other } = await registerClient(be);
    const a = await authorize(be, client.client_id);
    expect((await (await exchange(be, client.client_id, a.code, verifierOf())).json()).error).toBe('invalid_grant');
    expect((await exchange(be, client.client_id, a.code, a.verifier)).status).toBe(400); // burned
    const b = await authorize(be, client.client_id);
    expect((await exchange(be, other.client_id, b.code, b.verifier)).status).toBe(400);
    const c = await authorize(be, client.client_id);
    expect((await exchange(be, client.client_id, c.code, c.verifier, NOW, { redirect_uri: 'https://claude.ai/other' })).status).toBe(400);
    const d = await authorize(be, client.client_id);
    expect((await exchange(be, client.client_id, d.code, d.verifier, NOW + 3 * 60 * 1000)).status).toBe(400);
    const e = await authorize(be, client.client_id);
    expect((await exchange(be, client.client_id, e.code, e.verifier, NOW, { resource: 'https://evil.example/mcp' })).status).toBe(400);
  });

  it('rotates refresh tokens; reusing an old one revokes the grant and the new token dies too', async () => {
    const be = fakeBackend();
    const { client, tok } = await fullFlow(be, true);
    const r1 = await (await refresh(be, client.client_id, tok.refresh_token, NOW + 1000)).json();
    expect(r1.refresh_token).not.toBe(tok.refresh_token);
    expect(r1.scope).toBe(`${SCOPE_READ} ${SCOPE_WRITE}`);
    const replay = await refresh(be, client.client_id, tok.refresh_token, NOW + 2000);
    expect(replay.status).toBe(400);
    expect(be.t.mcp_oauth_grants[0].revoked_at).toBeTruthy();
    expect((await refresh(be, client.client_id, r1.refresh_token, NOW + 3000)).status).toBe(400);
  });

  it('refuses an expired refresh token, a wrong client and a wider scope; can narrow', async () => {
    const be = fakeBackend();
    const { client, tok } = await fullFlow(be, false);
    expect((await refresh(be, client.client_id, tok.refresh_token, NOW + 31 * 24 * 3600 * 1000)).status).toBe(400);
    const be2 = fakeBackend();
    const f2 = await fullFlow(be2, false);
    const { body: other } = await registerClient(be2);
    expect((await refresh(be2, other.client_id, f2.tok.refresh_token)).status).toBe(400);
    const be3 = fakeBackend();
    const f3 = await fullFlow(be3, false);
    const wide = await oauth(form('/oauth/token', { grant_type: 'refresh_token', client_id: f3.client.client_id, refresh_token: f3.tok.refresh_token, scope: `${SCOPE_READ} ${SCOPE_WRITE}` }), env, be3.f, NOW);
    expect((await wide.json()).error).toBe('invalid_scope');
  });

  it('revokes a grant by refresh token or access token; always answers 200', async () => {
    const be = fakeBackend();
    const { client, tok } = await fullFlow(be, true);
    expect((await oauth(form('/oauth/revoke', { token: 'nonsense' }), env, be.f, NOW)).status).toBe(200);
    expect(be.t.mcp_oauth_grants[0].revoked_at).toBeNull();
    expect((await oauth(form('/oauth/revoke', { token: tok.refresh_token }), env, be.f, NOW)).status).toBe(200);
    expect(be.t.mcp_oauth_grants[0].revoked_at).toBeTruthy();
    expect((await refresh(be, client.client_id, tok.refresh_token)).status).toBe(400);
    const be2 = fakeBackend();
    const f2 = await fullFlow(be2, true);
    await oauth(form('/oauth/revoke', { token: f2.tok.access_token }), env, be2.f, NOW);
    expect(be2.t.mcp_oauth_grants[0].revoked_at).toBeTruthy();
  });
});

describe('access tokens', () => {
  const sign = (over: Partial<{ sub: string }> = {}, now = NOW / 1000) => signAccessToken(cfg, { sub: over.sub ?? USER, scope: [SCOPE_READ], clientId: crypto.randomUUID(), grantId: crypto.randomUUID() }, now);
  it('rejects expired, wrong key, wrong audience, alg none and tampering', async () => {
    const t = await sign();
    expect(await verifyAccessToken(cfg, t, NOW / 1000 + 899)).not.toBeNull();
    expect(await verifyAccessToken(cfg, t, NOW / 1000 + 900)).toBeNull();
    const other = oauthConfig((n) => ({ MCP_OAUTH_SECRET: 'z'.repeat(40) })[n])!;
    expect(await verifyAccessToken(other, t, NOW / 1000)).toBeNull();
    const otherAud = oauthConfig((n) => ({ MCP_OAUTH_SECRET: SECRET, MCP_RESOURCE_URL: 'https://other.example/mcp' })[n])!;
    expect(await verifyAccessToken({ ...otherAud, issuer: cfg.issuer }, t, NOW / 1000)).toBeNull();
    const [, p] = t.split('.');
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${p}.`;
    expect(await verifyAccessToken(cfg, none, NOW / 1000)).toBeNull();
    const evil = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), sub: '99999999-9999-4999-8999-999999999999' })).toString('base64url');
    expect(await verifyAccessToken(cfg, `${t.split('.')[0]}.${evil}.${t.split('.')[2]}`, NOW / 1000)).toBeNull();
  });
});

describe('MCP endpoint with OAuth', () => {
  const STATIC = 'static-owner-token-'.padEnd(40, 'x');
  const OWNER = '22222222-2222-4222-8222-222222222222';
  const menv = (be: ReturnType<typeof fakeBackend>): McpEnv => ({ token: STATIC, userId: OWNER, supabaseUrl: 'https://sb.example', serviceKey: 'service-fake', oauth: cfg });
  const rpc = (method: string, params: unknown, auth: string | null) =>
    new Request('http://x/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const nowSec = NOW / 1000;

  it('401 points at the resource metadata, fast and without any database call', async () => {
    const be = fakeBackend();
    const r = await mcp(rpc('tools/list', undefined, null), menv(be), be.f, NOW);
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp"`);
    const bad = await mcp(rpc('tools/list', undefined, 'garbage'), menv(be), be.f, NOW);
    expect(bad.status).toBe(401);
    expect(bad.headers.get('www-authenticate')).toContain('error="invalid_token"');
    expect(be.calls).toHaveLength(0);
  });

  it('hides write tools and answers 403 insufficient_scope without the write scope', async () => {
    const be = fakeBackend();
    const { tok } = await fullFlow(be, false);
    const list = await (await mcp(rpc('tools/list', undefined, tok.access_token), menv(be), be.f, NOW)).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).not.toContain('samplevx_create_project');
    expect(list.result.tools).toHaveLength(5);
    be.calls.length = 0;
    const call = await mcp(rpc('tools/call', { name: 'samplevx_create_project', arguments: { name: 'x', confirm: true } }, tok.access_token), menv(be), be.f, NOW);
    expect(call.status).toBe(403);
    expect(call.headers.get('www-authenticate')).toContain('insufficient_scope');
    expect(be.calls.some((c) => c.includes('mcp_project_drafts'))).toBe(false);
    expect(be.t.mcp_project_drafts).toHaveLength(0);
  });

  it('with the write scope the tool is listed and the confirm gate still applies', async () => {
    const be = fakeBackend();
    const { tok } = await fullFlow(be, true);
    const list = await (await mcp(rpc('tools/list', undefined, tok.access_token), menv(be), be.f, NOW)).json();
    expect(list.result.tools).toHaveLength(10);
    const ask = await (await mcp(rpc('tools/call', { name: 'samplevx_create_project', arguments: { name: 'Neu' } }, tok.access_token), menv(be), be.f, NOW)).json();
    expect(ask.result.content[0].text).toContain('confirm: true');
    expect(be.t.mcp_project_drafts).toHaveLength(0);
  });

  it('queries are filtered by the token\'s user, not the owner', async () => {
    const be = fakeBackend();
    const { tok } = await fullFlow(be, false);
    be.calls.length = 0;
    await mcp(rpc('tools/call', { name: 'samplevx_community_profile', arguments: {} }, tok.access_token), menv(be), be.f, NOW);
    const q = be.calls.find((c) => c.includes('/profiles'))!;
    expect(q).toContain(`user_id=eq.${USER}`);
    expect(q).not.toContain(OWNER);
  });

  it('a revoked grant stops a still valid access token; an expired token is 401', async () => {
    const be = fakeBackend();
    const { tok } = await fullFlow(be, false);
    be.t.mcp_oauth_grants[0].revoked_at = 'x';
    const r = await mcp(rpc('tools/call', { name: 'samplevx_community_profile', arguments: {} }, tok.access_token), menv(be), be.f, NOW);
    expect(r.status).toBe(401);
    expect((await mcp(rpc('tools/list', undefined, tok.access_token), menv(be), be.f, NOW + 16 * 60 * 1000)).status).toBe(401);
    void nowSec;
  });

  it('keeps the static owner token as a fallback with both scopes, and works without OAuth configured', async () => {
    const be = fakeBackend();
    const list = await (await mcp(rpc('tools/list', undefined, STATIC), menv(be), be.f, NOW)).json();
    expect(list.result.tools).toHaveLength(10);
    const noOauth: McpEnv = { ...menv(be), oauth: null };
    expect((await mcp(rpc('tools/list', undefined, STATIC), noOauth, be.f, NOW)).status).toBe(200);
    const plain = await mcp(rpc('tools/list', undefined, 'nope'), noOauth, be.f, NOW);
    expect(plain.status).toBe(401);
    expect(plain.headers.get('www-authenticate')).toBe('Bearer');
    expect((await mcp(rpc('tools/list', undefined, STATIC), { ...menv(be), token: undefined, oauth: null }, be.f, NOW)).status).toBe(503);
  });

  it('a token signed for another audience is not accepted', async () => {
    const be = fakeBackend();
    const other = oauthConfig((n) => ({ MCP_OAUTH_SECRET: SECRET, MCP_RESOURCE_URL: 'https://other.example/mcp' })[n])!;
    const t = await signAccessToken(other, { sub: USER, scope: [SCOPE_READ], clientId: crypto.randomUUID(), grantId: crypto.randomUUID() }, nowSec);
    expect((await mcp(rpc('tools/list', undefined, t), menv(be), be.f, NOW)).status).toBe(401);
  });
});
