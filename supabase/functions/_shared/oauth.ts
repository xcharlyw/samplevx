// Shared OAuth pieces of the SampleVX MCP connector (issue #195): config, scopes, HS256 access tokens, hashing.
// Plain TypeScript, no imports at all (Web Crypto only), so the Edge Functions start fast (a cold 401 must stay far
// below the client's timeout) and jest (tests/mcpOauth.test.ts) runs the same code. No Google API, token or scope here.

export const SCOPE_READ = 'samplevx:read';
export const SCOPE_WRITE = 'samplevx:write';
export const SCOPES = [SCOPE_READ, SCOPE_WRITE];
export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_SEC = 30 * 24 * 3600;
export const CODE_TTL_SEC = 120;

const DEFAULT_ISSUER = 'https://loopvx-native.vercel.app';

export type OAuthConfig = {
  /** Authorization server identifier, also the base of every endpoint. Change MCP_OAUTH_ISSUER to move to mcp.samplevx.app. */
  issuer: string;
  /** The protected resource = the MCP endpoint, the `aud` of every access token. */
  resource: string;
  /** Where the user signs in and agrees (a static page of the web app). */
  consentUrl: string;
  /** HS256 key, MCP_OAUTH_SECRET (at least 32 characters). */
  secret: string;
};

/** null = OAuth is not configured (no or too short secret, or a non-https base): the endpoints answer 503. */
export function oauthConfig(get: (name: string) => string | undefined): OAuthConfig | null {
  const secret = get('MCP_OAUTH_SECRET') ?? '';
  if (secret.length < 32) return null;
  const issuer = (get('MCP_OAUTH_ISSUER') || DEFAULT_ISSUER).replace(/\/+$/, '');
  const resource = (get('MCP_RESOURCE_URL') || `${issuer}/mcp`).replace(/\/+$/, '');
  const consentUrl = get('MCP_CONSENT_URL') || `${issuer}/mcp-connect`;
  for (const u of [issuer, resource, consentUrl]) {
    try {
      if (new URL(u).protocol !== 'https:') return null;
    } catch {
      return null;
    }
  }
  return { issuer, resource, consentUrl, secret };
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Metadata URL a 401 points the client to (RFC 9728). */
export const resourceMetadataUrl = (cfg: OAuthConfig) => `${cfg.issuer}/.well-known/oauth-protected-resource/mcp`;

// ---- encoding ----
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export async function sha256b64url(text: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))));
}

/** A random secret string (codes, refresh tokens): 32 random bytes = 256 bits. */
export function randomToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** Constant-time string comparison (no early exit on the first differing character). */
export function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// ---- scopes ----
export function parseScope(s: unknown): string[] {
  if (typeof s !== 'string') return [];
  return [...new Set(s.split(/\s+/).filter((x) => SCOPES.includes(x)))];
}
export const hasWrite = (scope: string[]) => scope.includes(SCOPE_WRITE);

// ---- HS256 access tokens ----
export type Claims = { iss: string; aud: string; sub: string; scope: string; exp: number; iat: number; jti: string; client_id: string; gid: string };

async function hmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function signAccessToken(cfg: OAuthConfig, c: { sub: string; scope: string[]; clientId: string; grantId: string }, nowSec: number): Promise<string> {
  const header = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const claims: Claims = {
    iss: cfg.issuer,
    aud: cfg.resource,
    sub: c.sub,
    scope: c.scope.join(' '),
    iat: nowSec,
    exp: nowSec + ACCESS_TTL_SEC,
    jti: crypto.randomUUID(),
    client_id: c.clientId,
    gid: c.grantId,
  };
  const body = b64url(enc.encode(JSON.stringify(claims)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(cfg.secret, 'sign'), enc.encode(`${header}.${body}`)));
  return `${header}.${body}.${b64url(sig)}`;
}

/** Checks signature (alg must be exactly HS256: no "none", no other), iss, aud, exp and the claim shapes. null = not valid. */
export async function verifyAccessToken(cfg: OAuthConfig, token: string, nowSec: number): Promise<Claims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  const hb = unb64url(h);
  const pb = unb64url(p);
  const sb = unb64url(s);
  if (!hb || !pb || !sb) return null;
  try {
    const header = JSON.parse(dec.decode(hb));
    if (!header || header.alg !== 'HS256') return null;
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(cfg.secret, 'verify'), sb, enc.encode(`${h}.${p}`));
    if (!ok) return null;
    const c = JSON.parse(dec.decode(pb)) as Partial<Claims>;
    if (!c || c.iss !== cfg.issuer || c.aud !== cfg.resource) return null;
    if (typeof c.exp !== 'number' || c.exp <= nowSec) return null;
    if (typeof c.sub !== 'string' || !UUID.test(c.sub)) return null;
    if (typeof c.gid !== 'string' || !UUID.test(c.gid)) return null;
    if (typeof c.scope !== 'string' || typeof c.client_id !== 'string' || typeof c.iat !== 'number' || typeof c.jti !== 'string') return null;
    return c as Claims;
  } catch {
    return null;
  }
}
