-- Pago separado: anular UNA parte desde Caja anula TODAS las partes del mismo pago (auditoría 2026-12-20).
-- SOLO AGREGA una regla nueva; no cambia ninguna existente.
-- Cubre los pagos separados que se anulan desde Caja y no tenían quién anulara las otras partes:
-- adelanto de salario (referencia 'empleado'), comisión de freelancer ('freelancer'), bono anual y liquidación
-- ('salario' de otras tablas) y compra/venta de activos (sin referencia). Cuentas por pagar y pago de salario ya lo
-- hacían con su propia regla; ventas, gastos, compras y créditos no se anulan sueltas desde Caja (se anula el documento).
-- Las partes se reconocen por su concepto: "<concepto> · parte i de n: <método>" (mismo concepto base, misma
-- referencia, mismo flujo, guardadas en el mismo momento).
create or replace function public._pago_separado_anular_partes()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_base text;
begin
  if new.estado <> 'anulado' or old.estado <> 'completado' or new.concepto is null
     or new.concepto !~ ' · parte [0-9]+ de [0-9]+'
     or coalesce(new.referencia_tipo, '') in ('cuenta_por_pagar', 'venta', 'gasto', 'compra', 'credito') then
    return null;
  end if;
  v_base := regexp_replace(new.concepto, ' · parte [0-9]+ de [0-9]+.*$', '');
  update public.movimientos_financieros m
     set estado = 'anulado', anulado_en = now(),
         anulado_motivo = coalesce(new.anulado_motivo, 'Anulado en Caja') || ' (junto con la otra parte del pago separado)'
   where m.auth_user_id = new.auth_user_id and m.id <> new.id and m.estado = 'completado'
     and m.tipo_flujo = new.tipo_flujo
     and m.referencia_tipo is not distinct from new.referencia_tipo
     and m.referencia_id is not distinct from new.referencia_id
     and m.concepto ~ ' · parte [0-9]+ de [0-9]+'
     and regexp_replace(m.concepto, ' · parte [0-9]+ de [0-9]+.*$', '') = v_base
     and m.created_at between new.created_at - interval '5 minutes' and new.created_at + interval '5 minutes';
  return null;
end $$;
revoke all on function public._pago_separado_anular_partes() from public, anon, authenticated;

create trigger trg_mf_pago_separado_partes after update of estado on public.movimientos_financieros
  for each row when (old.estado is distinct from new.estado and new.estado = 'anulado')
  execute function public._pago_separado_anular_partes();
