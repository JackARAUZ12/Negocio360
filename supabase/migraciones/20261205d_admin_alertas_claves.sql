-- Alertas: la función admin-push lee sus claves (VAPID y clave interna) desde Vault.
-- Solo el rol de servidor (service_role) puede llamarla; ni clientes ni admin desde el navegador.
create or replace function public._admin_alertas_claves()
returns jsonb language sql security definer set search_path to 'public' as $$
  select jsonb_object_agg(name, decrypted_secret) from vault.decrypted_secrets
  where name in ('alertas_secreto', 'alertas_vapid_publica', 'alertas_vapid_privada', 'alertas_vapid_sujeto');
$$;
revoke all on function public._admin_alertas_claves() from public, anon, authenticated;
grant execute on function public._admin_alertas_claves() to service_role;
