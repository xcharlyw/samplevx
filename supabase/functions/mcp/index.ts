// Supabase Edge Function `mcp`. Deploy: supabase functions deploy mcp --no-verify-jwt   (the bearer token is checked in handler.ts)
// Secrets: MCP_OAUTH_SECRET (per-user OAuth, issue #195; optional MCP_OAUTH_ISSUER / MCP_RESOURCE_URL), and the owner fallback
// SAMPLEVX_MCP_TOKEN + SAMPLEVX_MCP_USER_ID (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided).
// @ts-ignore Deno needs the .ts extension, tsc does not allow it
import { handle } from './handler.ts';
// @ts-ignore same
import { oauthConfig } from '../_shared/oauth.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(h: (req: Request) => Promise<Response> | Response): void };

const get = (n: string) => Deno.env.get(n);

Deno.serve((req) =>
  handle(req, {
    token: get('SAMPLEVX_MCP_TOKEN'),
    userId: get('SAMPLEVX_MCP_USER_ID'),
    supabaseUrl: get('SUPABASE_URL'),
    serviceKey: get('SUPABASE_SERVICE_ROLE_KEY'),
    oauth: oauthConfig(get),
  }),
);
