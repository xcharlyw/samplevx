// Supabase Edge Function `mcp-oauth`: the OAuth authorization server of the SampleVX MCP connector (issue #195).
// Deploy: supabase functions deploy mcp-oauth --no-verify-jwt   (clients call it without a Supabase JWT; everything is checked in handler.ts)
// Secrets: MCP_OAUTH_SECRET (>= 32 random characters). Optional: MCP_OAUTH_ISSUER, MCP_RESOURCE_URL, MCP_CONSENT_URL
// (defaults: https://loopvx-native.vercel.app, <issuer>/mcp, <issuer>/mcp-connect; set them to move to mcp.samplevx.app).
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// @ts-ignore Deno needs the .ts extension, tsc does not allow it
import { handle } from './handler.ts';
// @ts-ignore same
import { oauthConfig } from '../_shared/oauth.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(h: (req: Request) => Promise<Response> | Response): void };

const get = (n: string) => Deno.env.get(n);

Deno.serve((req) =>
  handle(req, { oauth: oauthConfig(get), supabaseUrl: get('SUPABASE_URL'), serviceKey: get('SUPABASE_SERVICE_ROLE_KEY'), anonKey: get('SUPABASE_ANON_KEY') }),
);
