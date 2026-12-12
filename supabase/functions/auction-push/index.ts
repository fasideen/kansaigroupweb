// Sends due auction notifications (web push). Woken by pg_cron through public.push_kick().
// Deploy with JWT verification OFF; the x-cron-key header is checked against private_config.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: cfg, error: cfgErr } = await sb.from("private_config").select("key,value")
    .in("key", ["push_cron_key", "vapid_public", "vapid_private", "vapid_subject"]);
  if (cfgErr) return new Response("config error", { status: 500 });
  const c: Record<string, string> = Object.fromEntries((cfg || []).map((r: { key: string; value: string }) => [r.key, r.value]));
  const key = req.headers.get("x-cron-key");
  if (!key || !c.push_cron_key || key !== c.push_cron_key) return new Response("forbidden", { status: 403 });
  if (!c.vapid_public || !c.vapid_private) {
    // First run: create this site's VAPID key pair and keep it in private_config.
    const k = webpush.generateVAPIDKeys();
    const { error: kErr } = await sb.from("private_config").upsert([
      { key: "vapid_public", value: k.publicKey }, { key: "vapid_private", value: k.privateKey }], { onConflict: "key" });
    if (kErr) return new Response("could not store keys", { status: 500 });
    c.vapid_public = k.publicKey; c.vapid_private = k.privateKey;
  }
  webpush.setVapidDetails(c.vapid_subject || "https://www.kansaigroup.my", c.vapid_public, c.vapid_private);

  const { data: due, error } = await sb.rpc("push_claim_due");
  if (error) return new Response(error.message, { status: 500 });
  let sent = 0, gone = 0, failed = 0;
  await Promise.all((due || []).map(async (d: { endpoint: string; p256dh: string; auth: string; payload: Record<string, unknown> }) => {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
        JSON.stringify(d.payload), { TTL: 600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) { gone++; await sb.from("push_subscriptions").delete().eq("endpoint", d.endpoint); }
      else failed++;
    }
  }));
  return Response.json({ due: (due || []).length, sent, gone, failed });
});
