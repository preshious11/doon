import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

serve(async (req) => {
  const reply = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  if (req.method !== 'POST') return reply(405);
  try {
    const bearer = /^Bearer (.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
    if (!bearer) return reply(401);
    const backend = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await backend.auth.getUser(bearer);
    if (error || !data.user) return reply(401);
    const { id, token } = await req.json();
    if (typeof id !== 'string' || typeof token !== 'string' || token.length > 255) return reply(400);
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
    return reply(response.ok ? 202 : 503);
  } catch { return reply(503); }
});
