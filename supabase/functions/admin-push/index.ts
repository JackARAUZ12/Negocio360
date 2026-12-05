// admin-push — Envía las alertas del panel de administrador como notificaciones (Web Push)
// al iPhone (panel agregado a la pantalla de inicio) y a la computadora.
// CANDADOS
//  - Solo responde si trae la clave interna (x-alertas-secreto) que guarda Vault: la llama el
//    servidor (pg_cron / botón "Enviar prueba"), nunca un navegador.
//  - Solo lee/escribe las tablas del panel (admin_alertas, admin_push_suscripciones).
//  - Cada alerta se "reserva" antes de enviarla: aunque corran dos envíos a la vez, no se repite.
//  - Si un dispositivo ya no existe (410/404), se desactiva solo.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

let claves: Record<string, string> | null = null;
async function cargarClaves() {
  if (claves) return claves;
  const { data, error } = await sb.rpc("_admin_alertas_claves");
  if (error || !data) throw new Error("No se pudieron leer las claves");
  claves = data as Record<string, string>;
  webpush.setVapidDetails(claves.alertas_vapid_sujeto, claves.alertas_vapid_publica, claves.alertas_vapid_privada);
  return claves;
}

// Iguala dos textos sin filtrar por tiempo cuál letra falló
function iguales(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const AGRUPAR: Record<string, (n: number) => string> = {
  pago_atrasado: (n) => `🔴 ${n} clientes pasaron a atrasados`,
  soporte: (n) => `💬 ${n} clientes te escribieron`,
  cliente_nuevo: (n) => `🎉 ${n} clientes nuevos`,
  errores: (n) => `⚠️ ${n} errores repetidos`,
};
const quitarEmoji = (t: string) => t.replace(/^[^\p{L}\p{N}]+/u, "").replace(/^(Pago atrasado|Cliente nuevo):\s*/i, "");

type Alerta = { id: string; tipo: string; titulo: string; cuerpo: string | null; url: string | null; creado_en: string };
type Sub = { id: string; endpoint: string; p256dh: string; auth: string; fallos: number };

async function enviar() {
  // ¿No molestar? (10 p. m. – 6 a. m. hora de Nicaragua): solo pasan las pruebas
  const { data: cfg } = await sb.from("admin_alertas_config").select("tipo, activo");
  const noMolestar = (cfg || []).some((c) => c.tipo === "no_molestar" && c.activo);
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Managua", hour: "numeric", hour12: false }).format(new Date())) % 24;
  const silencio = noMolestar && (hora >= 22 || hora < 6);

  // Avisos de más de 2 días ya no sirven: se cierran sin sonar
  const hace2d = new Date(Date.now() - 2 * 86400000).toISOString();
  await sb.from("admin_alertas").update({ enviada: true, enviada_en: new Date().toISOString(), resultado: "vencida (no se envió)" })
    .eq("enviada", false).lt("creado_en", hace2d);

  let q = sb.from("admin_alertas").select("id").eq("enviada", false).order("creado_en").limit(60);
  if (silencio) q = q.eq("tipo", "prueba");
  const { data: pend } = await q;
  if (!pend?.length) return { enviadas: 0, silencio };

  // Reservar (atómico): solo me quedo con las que nadie más tomó
  const { data: tomadas } = await sb.from("admin_alertas")
    .update({ enviada: true, enviada_en: new Date().toISOString(), resultado: "enviando" })
    .in("id", pend.map((p) => p.id)).eq("enviada", false)
    .select("id, tipo, titulo, cuerpo, url, creado_en");
  const A = (tomadas || []) as Alerta[];
  if (!A.length) return { enviadas: 0 };

  const { data: subsData } = await sb.from("admin_push_suscripciones").select("id, endpoint, p256dh, auth, fallos").eq("activo", true);
  const subs = (subsData || []) as Sub[];
  if (!subs.length) {
    await sb.from("admin_alertas").update({ resultado: "sin dispositivos activados" }).in("id", A.map((a) => a.id));
    return { enviadas: 0, sinDispositivos: true };
  }
  await cargarClaves();

  // Arma las notificaciones (si hay más de 3 del mismo tipo, va una sola que las resume)
  const porTipo = new Map<string, Alerta[]>();
  A.forEach((a) => porTipo.set(a.tipo, [...(porTipo.get(a.tipo) || []), a]));
  const notifs: { ids: string[]; title: string; body: string; url: string; tag: string }[] = [];
  porTipo.forEach((lista, tipo) => {
    if (lista.length > 3 && AGRUPAR[tipo]) {
      const nombres = lista.map((a) => quitarEmoji(a.titulo).replace(/ te escribió$/, "")).slice(0, 6).join(", ");
      notifs.push({ ids: lista.map((a) => a.id), title: AGRUPAR[tipo](lista.length), body: nombres + (lista.length > 6 ? "…" : ""), url: lista[0].url || "admin.html", tag: tipo });
    } else {
      lista.forEach((a) => notifs.push({ ids: [a.id], title: a.titulo, body: a.cuerpo || "", url: a.url || "admin.html", tag: a.tipo + ":" + a.id }));
    }
  });

  const resultado = new Map<string, string>();
  const muertos = new Set<string>();
  const fallaron = new Map<string, number>();
  let ok = 0;
  for (const n of notifs) {
    let bien = 0;
    const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.tag });
    for (const s of subs) {
      if (muertos.has(s.id)) continue;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: "high" });
        bien++; ok++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode || 0;
        if (code === 404 || code === 410) muertos.add(s.id);
        else fallaron.set(s.id, (fallaron.get(s.id) || 0) + 1);
        console.error("push", code, String((e as Error).message || e).slice(0, 200));
      }
    }
    n.ids.forEach((id) => resultado.set(id, `enviada a ${bien} de ${subs.length} dispositivo${subs.length > 1 ? "s" : ""}`));
  }

  // Guardar resultados
  const grupos = new Map<string, string[]>();
  resultado.forEach((r, id) => grupos.set(r, [...(grupos.get(r) || []), id]));
  for (const [r, ids] of grupos) await sb.from("admin_alertas").update({ resultado: r }).in("id", ids);
  const ahora = new Date().toISOString();
  for (const s of subs) {
    if (muertos.has(s.id)) await sb.from("admin_push_suscripciones").update({ activo: false }).eq("id", s.id);
    else if (fallaron.has(s.id)) {
      const f = s.fallos + (fallaron.get(s.id) || 0);
      await sb.from("admin_push_suscripciones").update({ fallos: f, activo: f < 15 }).eq("id", s.id);
    } else await sb.from("admin_push_suscripciones").update({ ultimo_envio: ahora, fallos: 0 }).eq("id", s.id);
  }
  return { enviadas: ok, notificaciones: notifs.length, dispositivos: subs.length, desactivados: muertos.size };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const c = await cargarClaves();
    if (!iguales(req.headers.get("x-alertas-secreto") || "", c.alertas_secreto)) return json({ error: "No autorizado" }, 401);
    const body = await req.json().catch(() => ({}));
    if (body.accion === "enviar") return json(await enviar());
    // Diagnóstico (solo con la clave interna): cifra y envía una prueba a una suscripción dada
    if (body.accion === "diagnostico" && body.suscripcion) {
      const r = await webpush.sendNotification(body.suscripcion, JSON.stringify({ title: "diagnóstico", body: "ok" }), { TTL: 60 });
      return json({ ok: true, status: r.statusCode, body: r.body });
    }
    return json({ error: "Acción no válida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
