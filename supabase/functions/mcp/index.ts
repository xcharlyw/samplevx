// Supabase Edge Function `mcp`. Deploy: supabase functions deploy mcp --no-verify-jwt   (the bearer token is checked in handler.ts)
// Secrets: supabase secrets set SAMPLEVX_MCP_TOKEN=... SAMPLEVX_MCP_USER_ID=... (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided).
// @ts-ignore Deno needs the .ts extension, tsc does not allow it
import { handle } from './handler.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(h: (req: Request) => Promise<Response> | Response): void };

Deno.serve((req) =>
  handle(req, {
    token: Deno.env.get('SAMPLEVX_MCP_TOKEN'),
    userId: Deno.env.get('SAMPLEVX_MCP_USER_ID'),
    supabaseUrl: Deno.env.get('SUPABASE_URL'),
    serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  }),
);
