import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import type { Database } from '../../../src/lib/database.generated.ts';

serve(async (req) => {
  const reply = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  if (req.method !== 'POST') return reply(405);
  try {
    const bearer = /^Bearer (.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
    if (!bearer) return reply(401);
    let body: unknown;
    try { body = await req.json(); } catch { return reply(400); }
    if (!body || typeof body !== 'object' || !('id' in body) || !('token' in body)) return reply(400);
    const { id, token } = body;
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
        || typeof token !== 'string' || token.length > 255 || !/^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$/.test(token)) return reply(400);
    const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return reply(503);
    const backend = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await backend.auth.getUser(bearer);
    if (error || !data.user) return reply(401);
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const hex = (v: Uint8Array) => Array.from(v, b => b.toString(16).padStart(2, '0')).join('');
    const proof = hex(bytes);
    const digest = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof))));
    const reserved = await backend.rpc('reserve_push_challenge', {
      p_id: id, p_owner: data.user.id, p_token: token, p_digest: digest,
    });
    if (reserved.error || !reserved.data) return reply(409);
    const headers: Record<string,string> = { 'Content-Type': 'application/json' };
    const access = Deno.env.get('EXPO_ACCESS_TOKEN');
    if (access) headers.Authorization = 'Bearer ' + access;
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers, signal: AbortSignal.timeout(8000), redirect: 'error',
      body: JSON.stringify({ to: token, _contentAvailable: true, ttl: 300,
        data: { type: 'doon.push.verify', id, proof } }),
    });
    if (!response.ok) return reply(503);
    const result = await response.json();
    const ticket = Array.isArray(result?.data) && result.data.length === 1 ? result.data[0] : result?.data;
    return reply(!result?.errors?.length && ticket?.status === 'ok'
      && typeof ticket.id === 'string' && ticket.id.length > 0 ? 202 : 503);
  } catch { return reply(503); }
});
