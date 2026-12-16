-- ════════════════════════════════════════════════════════════════════════════
--  NOVENAS MUNDIALISTAS 2026 · schema.sql
--  Ejecutar completo en: Supabase → SQL Editor → New query → Run
--  Re-ejecutable: no borra votos ni países ya cargados.
--
--  MODELO DE SEGURIDAD
--  1. RLS activo en todas las tablas, sin políticas permisivas + REVOKE a
--     anon/authenticated → la API REST no puede leer/escribir tablas directo.
--  2. Toda interacción pasa por RPC SECURITY DEFINER que validan en servidor.
--  3. Los puntajes SOLO salen de obtener_resultados(), que se niega a
--     responder antes de 2026-12-24 21:00 -05 (reloj del servidor).
--  4. Ninguna función de administración devuelve calificaciones.
--
--  ⚠ La contraseña maestra NO va en este archivo (ver Paso 3 de la guía),
--    así puedes subir schema.sql al repositorio sin exponer secretos.
-- ════════════════════════════════════════════════════════════════════════════

-- 0. EXTENSIONES ──────────────────────────────────────────────────────────────
create extension if not exists pgcrypto with schema extensions;
create extension if not exists unaccent with schema extensions;

-- 1. TABLAS ───────────────────────────────────────────────────────────────────
create table if not exists public.novenas (
  id               integer primary key check (id between 1 and 9),
  fecha            date    not null unique,
  anfitrion        text    not null,
  pais             text    check (pais is null or char_length(pais) <= 60),
  bandera          text    check (bandera is null or char_length(bandera) <= 16),
  revelado         boolean not null default false,   -- ¿el público ya ve el país?
  votacion_abierta boolean not null default false,   -- urna abierta / cerrada
  es_gala          boolean not null default false,   -- 24 dic: no se vota
  actualizado_en   timestamptz not null default now()
);

-- PIN en tabla separada: jamás viaja en consultas públicas.
create table if not exists public.novenas_pin (
  novena_id integer primary key references public.novenas(id) on delete cascade,
  pin       text not null check (pin ~ '^[0-9]{4}$')
);

create table if not exists public.votos (
  id                 bigint generated always as identity primary key,
  novena_id          integer not null references public.novenas(id) on delete cascade,
  nombre_votante     text    not null check (char_length(nombre_votante) between 2 and 40),
  nombre_normalizado text    not null,
  comida             numeric(2,1) not null
                     check (comida between 1 and 5 and comida * 2 = trunc(comida * 2)),
  ambientacion       numeric(2,1) not null
                     check (ambientacion between 1 and 5 and ambientacion * 2 = trunc(ambientacion * 2)),
  comentario         text check (comentario is null or char_length(comentario) <= 280),
  creado_en          timestamptz not null default now(),
  constraint voto_unico_por_noche unique (novena_id, nombre_normalizado)
);

create table if not exists public.ajustes (
  clave text primary key,
  valor text not null
);

create table if not exists public.intentos_fallidos (
  id        bigint generated always as identity primary key,
  tipo      text not null check (tipo in ('admin', 'pin')),
  novena_id integer,
  creado_en timestamptz not null default now()
);
create index if not exists intentos_fallidos_idx
  on public.intentos_fallidos (tipo, novena_id, creado_en);

-- 2. DATOS INICIALES: PROGRAMACIÓN OFICIAL ────────────────────────────────────
insert into public.novenas (id, fecha, anfitrion, es_gala) values
  (1, '2026-12-16', 'Diana',          false),
  (2, '2026-12-17', 'Leidy y César',  false),
  (3, '2026-12-18', 'Angie y David',  false),
  (4, '2026-12-19', 'Ana y Robin',    false),
  (5, '2026-12-20', 'Abuelita',       false),
  (6, '2026-12-21', 'Sebas y Dani',   false),
  (7, '2026-12-22', 'Jonatan y Caro', false),
  (8, '2026-12-23', 'Diva',           false),
  (9, '2026-12-24', 'Todos',          true)
on conflict (id) do update
  set fecha = excluded.fecha, anfitrion = excluded.anfitrion, es_gala = excluded.es_gala;

-- PIN aleatorio inicial (criptográfico) para las 8 noches votables.
-- El admin puede verlo o cambiarlo desde el panel.
insert into public.novenas_pin (novena_id, pin)
select id,
       lpad(((('x' || encode(extensions.gen_random_bytes(2), 'hex'))::bit(16)::int) % 10000)::text, 4, '0')
  from public.novenas
 where not es_gala
on conflict (novena_id) do nothing;

-- 3. ROW LEVEL SECURITY ───────────────────────────────────────────────────────
alter table public.novenas           enable row level security;
alter table public.novenas_pin       enable row level security;
alter table public.votos             enable row level security;
alter table public.ajustes           enable row level security;
alter table public.intentos_fallidos enable row level security;

-- Sin políticas permisivas = acceso denegado. Además se retiran privilegios.
revoke all on table public.novenas, public.novenas_pin, public.votos,
                    public.ajustes, public.intentos_fallidos
  from anon, authenticated;

-- Políticas RESTRICTIVAS explícitas sobre las tablas sensibles: aunque en el
-- futuro alguien agregue una política permisiva por error, el acceso sigue en cero.
drop policy if exists votos_sin_acceso_directo on public.votos;
create policy votos_sin_acceso_directo on public.votos
  as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists pin_sin_acceso_directo on public.novenas_pin;
create policy pin_sin_acceso_directo on public.novenas_pin
  as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists ajustes_sin_acceso_directo on public.ajustes;
create policy ajustes_sin_acceso_directo on public.ajustes
  as restrictive for all to anon, authenticated using (false) with check (false);

-- 4. FUNCIONES AUXILIARES (privadas, no invocables desde la API) ─────────────

-- Hora oficial de apertura de resultados (fuente única de verdad).
create or replace function public._gala_desde()
returns timestamptz language sql immutable set search_path = ''
as $$ select timestamptz '2026-12-24 21:00:00-05' $$;

-- "  César  Ruíz " → "cesar ruiz"
create or replace function public._normalizar(p text)
returns text language sql stable set search_path = ''
as $$
  select regexp_replace(
           lower(extensions.unaccent('extensions.unaccent'::regdictionary, btrim(coalesce(p, '')))),
           '\s+', ' ', 'g')
$$;

-- ¿El votante (normalizado) es alguno de los anfitriones de la noche?
-- "Leidy y César" bloquea "cesar", "César R.", "leidy", etc.
create or replace function public._es_anfitrion(p_nombre_norm text, p_anfitrion text)
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1
      from unnest(regexp_split_to_array(public._normalizar(p_anfitrion), '\s+y\s+|\s*[,&]\s*')) as parte
     where parte <> ''
       and (' ' || p_nombre_norm || ' ') like ('% ' || parte || ' %')
  )
$$;

-- Verifica la contraseña maestra (bcrypt) con bloqueo anti fuerza bruta.
-- Devuelve 'OK' | 'BLOQUEADO' | 'CLAVE_INVALIDA'. No lanza excepciones para
-- que el registro del intento fallido no se revierta.
create or replace function public._admin_estado(p_clave text)
returns text language plpgsql volatile set search_path = ''
as $$
declare
  v_hash   text;
  v_fallos integer;
begin
  select count(*) into v_fallos
    from public.intentos_fallidos
   where tipo = 'admin' and creado_en > now() - interval '15 minutes';
  if v_fallos >= 10 then
    return 'BLOQUEADO';
  end if;

  select valor into v_hash from public.ajustes where clave = 'admin_hash';

  if v_hash is not null
     and p_clave is not null
     and char_length(p_clave) between 8 and 128
     and v_hash = extensions.crypt(p_clave, v_hash) then
    return 'OK';
  end if;

  insert into public.intentos_fallidos (tipo) values ('admin');
  return 'CLAVE_INVALIDA';
end;
$$;

-- 5. RPC PÚBLICAS ─────────────────────────────────────────────────────────────

-- Calendario público: sin PIN, sin puntajes; país solo si fue revelado.
create or replace function public.obtener_novenas()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'ahora',        now(),
    'hoy',          (now() at time zone 'America/Bogota')::date,
    'gala_desde',   public._gala_desde(),
    'gala_abierta', now() >= public._gala_desde(),
    'novenas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',               n.id,
               'fecha',            n.fecha,
               'anfitrion',        n.anfitrion,
               'pais',             case when n.revelado then n.pais end,
               'bandera',          case when n.revelado then n.bandera end,
               'revelado',         n.revelado,
               'votacion_abierta', n.votacion_abierta,
               'es_gala',          n.es_gala,
               'total_votos',      (select count(*) from public.votos v where v.novena_id = n.id)
             ) order by n.id)
        from public.novenas n
    ), '[]'::jsonb)
  )
$$;

-- Emitir voto: única vía de INSERT en votos. Valida todo en servidor.
create or replace function public.emitir_voto(
  p_novena_id    integer,
  p_pin          text,
  p_nombre       text,
  p_comida       numeric,
  p_ambientacion numeric,
  p_comentario   text default null
) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  n            public.novenas%rowtype;
  v_pin        text;
  v_fallos     integer;
  v_nombre     text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_norm       text;
  v_comentario text := nullif(btrim(coalesce(p_comentario, '')), '');
begin
  select * into n from public.novenas where id = p_novena_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NOVENA_INEXISTENTE');
  end if;
  if n.es_gala then
    return jsonb_build_object('ok', false, 'error', 'GALA_SIN_VOTACION');
  end if;
  if now() >= public._gala_desde() then
    return jsonb_build_object('ok', false, 'error', 'URNA_SELLADA');
  end if;
  if not n.votacion_abierta then
    return jsonb_build_object('ok', false, 'error', 'VOTACION_CERRADA');
  end if;

  -- Anti fuerza bruta: máx. 30 PIN fallidos por noche cada 10 minutos.
  select count(*) into v_fallos
    from public.intentos_fallidos
   where tipo = 'pin' and novena_id = n.id and creado_en > now() - interval '10 minutes';
  if v_fallos >= 30 then
    return jsonb_build_object('ok', false, 'error', 'DEMASIADOS_INTENTOS');
  end if;

  select pin into v_pin from public.novenas_pin where novena_id = n.id;
  if v_pin is null or p_pin is distinct from v_pin then
    insert into public.intentos_fallidos (tipo, novena_id) values ('pin', n.id);
    return jsonb_build_object('ok', false, 'error', 'PIN_INCORRECTO');
  end if;

  if char_length(v_nombre) not between 2 and 40 then
    return jsonb_build_object('ok', false, 'error', 'NOMBRE_INVALIDO');
  end if;
  v_norm := public._normalizar(v_nombre);

  if public._es_anfitrion(v_norm, n.anfitrion) then
    return jsonb_build_object('ok', false, 'error', 'ES_ANFITRION');
  end if;

  if p_comida is null or p_ambientacion is null
     or p_comida not between 1 and 5 or p_ambientacion not between 1 and 5
     or p_comida * 2 <> trunc(p_comida * 2)
     or p_ambientacion * 2 <> trunc(p_ambientacion * 2) then
    return jsonb_build_object('ok', false, 'error', 'PUNTAJE_INVALIDO');
  end if;

  if v_comentario is not null and char_length(v_comentario) > 280 then
    return jsonb_build_object('ok', false, 'error', 'COMENTARIO_LARGO');
  end if;

  begin
    insert into public.votos (novena_id, nombre_votante, nombre_normalizado, comida, ambientacion, comentario)
    values (n.id, v_nombre, v_norm, p_comida, p_ambientacion, v_comentario);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'YA_VOTO');
  end;

  return jsonb_build_object('ok', true);
end;
$$;

-- Resultados: BLOQUEADOS hasta el 24-dic-2026 21:00 (-05) según reloj del servidor.
-- Comentarios sin nombre y en orden aleatorio (anonimato real).
create or replace function public.obtener_resultados()
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v jsonb;
begin
  if now() < public._gala_desde() then
    return jsonb_build_object('ok', false, 'error', 'RESULTADOS_SELLADOS',
                              'disponible_desde', public._gala_desde());
  end if;

  with agg as (
    select n.id, n.fecha, n.anfitrion, n.pais, n.bandera,
           count(v.id)::int                               as total,
           avg(v.comida)                                  as prom_c,
           avg(v.ambientacion)                            as prom_a,
           avg(v.comida) * 0.5 + avg(v.ambientacion) * 0.5 as punt
      from public.novenas n
      left join public.votos v on v.novena_id = n.id
     where not n.es_gala
     group by n.id
  )
  select jsonb_build_object(
           'ok', true,
           'generado_en', now(),
           'novenas', coalesce(jsonb_agg(jsonb_build_object(
               'id',                g.id,
               'fecha',             g.fecha,
               'anfitrion',         g.anfitrion,
               'pais',              g.pais,
               'bandera',           g.bandera,
               'votos',             g.total,
               'prom_comida',       round(g.prom_c, 2),
               'prom_ambientacion', round(g.prom_a, 2),
               'puntaje',           round(g.punt, 2),
               'comentarios', coalesce((
                   select jsonb_agg(x.comentario order by random())
                     from public.votos x
                    where x.novena_id = g.id and x.comentario is not null
               ), '[]'::jsonb)
             ) order by g.punt desc nulls last, g.total desc, g.id), '[]'::jsonb))
    into v
    from agg g;

  return v;
end;
$$;

-- 6. RPC DE ADMINISTRACIÓN (requieren contraseña maestra; nunca devuelven puntajes)

create or replace function public.admin_login(p_clave text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_estado text := public._admin_estado(p_clave);
begin
  if v_estado <> 'OK' then
    return jsonb_build_object('ok', false, 'error', v_estado);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Panel + Monitor Ciego: PIN, país, estado, conteo y NOMBRES de votantes. Sin puntajes.
create or replace function public.admin_panel(p_clave text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_estado text := public._admin_estado(p_clave);
begin
  if v_estado <> 'OK' then
    return jsonb_build_object('ok', false, 'error', v_estado);
  end if;

  return jsonb_build_object(
    'ok', true,
    'ahora', now(),
    'gala_abierta', now() >= public._gala_desde(),
    'novenas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',               n.id,
               'fecha',            n.fecha,
               'anfitrion',        n.anfitrion,
               'pais',             n.pais,
               'bandera',          n.bandera,
               'revelado',         n.revelado,
               'votacion_abierta', n.votacion_abierta,
               'es_gala',          n.es_gala,
               'pin',              p.pin,
               'total_votos',      (select count(*) from public.votos v where v.novena_id = n.id),
               'votantes', coalesce((
                   select jsonb_agg(jsonb_build_object('id', v.id, 'nombre', v.nombre_votante)
                                    order by v.creado_en)
                     from public.votos v
                    where v.novena_id = n.id
               ), '[]'::jsonb)
             ) order by n.id)
        from public.novenas n
        left join public.novenas_pin p on p.novena_id = n.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_actualizar_novena(
  p_clave            text,
  p_novena_id        integer,
  p_pais             text,
  p_bandera          text,
  p_pin              text,
  p_revelado         boolean,
  p_votacion_abierta boolean
) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_estado     text := public._admin_estado(p_clave);
  n            public.novenas%rowtype;
  v_pais       text := nullif(btrim(coalesce(p_pais, '')), '');
  v_bandera    text := nullif(btrim(coalesce(p_bandera, '')), '');
  v_pin        text := nullif(btrim(coalesce(p_pin, '')), '');
  v_abrir      boolean := coalesce(p_votacion_abierta, false);
  v_pin_actual text;
begin
  if v_estado <> 'OK' then
    return jsonb_build_object('ok', false, 'error', v_estado);
  end if;

  select * into n from public.novenas where id = p_novena_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NOVENA_INEXISTENTE');
  end if;
  if v_pais is not null and char_length(v_pais) > 60 then
    return jsonb_build_object('ok', false, 'error', 'PAIS_LARGO');
  end if;
  if v_bandera is not null and char_length(v_bandera) > 16 then
    return jsonb_build_object('ok', false, 'error', 'BANDERA_LARGA');
  end if;
  if coalesce(p_revelado, false) and v_pais is null then
    return jsonb_build_object('ok', false, 'error', 'PAIS_REQUERIDO');
  end if;
  if v_pin is not null and v_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'PIN_FORMATO');
  end if;
  if v_abrir then
    if n.es_gala then
      return jsonb_build_object('ok', false, 'error', 'GALA_SIN_VOTACION');
    end if;
    if now() >= public._gala_desde() then
      return jsonb_build_object('ok', false, 'error', 'URNA_SELLADA');
    end if;
    if v_pin is null then
      return jsonb_build_object('ok', false, 'error', 'PIN_REQUERIDO');
    end if;
  end if;

  update public.novenas
     set pais = v_pais, bandera = v_bandera,
         revelado = coalesce(p_revelado, false),
         votacion_abierta = v_abrir,
         actualizado_en = now()
   where id = n.id;

  select pin into v_pin_actual from public.novenas_pin where novena_id = n.id;
  if v_pin is null then
    delete from public.novenas_pin where novena_id = n.id;
  elsif v_pin_actual is distinct from v_pin then
    insert into public.novenas_pin (novena_id, pin) values (n.id, v_pin)
      on conflict (novena_id) do update set pin = excluded.pin;
    -- PIN nuevo → se limpia el contador anti fuerza bruta de esa noche.
    delete from public.intentos_fallidos where tipo = 'pin' and novena_id = n.id;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- Anular un voto (impostor / nombre mal escrito). No revela su puntaje.
-- Prohibido después de la Gala para que nadie "ajuste" resultados ya vistos.
create or replace function public.admin_eliminar_voto(p_clave text, p_voto_id bigint)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_estado text := public._admin_estado(p_clave);
begin
  if v_estado <> 'OK' then
    return jsonb_build_object('ok', false, 'error', v_estado);
  end if;
  if now() >= public._gala_desde() then
    return jsonb_build_object('ok', false, 'error', 'URNA_SELLADA');
  end if;
  delete from public.votos where id = p_voto_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'VOTO_INEXISTENTE');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- 7. PERMISOS DE EJECUCIÓN ────────────────────────────────────────────────────
-- Auxiliares: nadie desde la API.
revoke all on function public._gala_desde()             from public, anon, authenticated;
revoke all on function public._normalizar(text)         from public, anon, authenticated;
revoke all on function public._es_anfitrion(text, text) from public, anon, authenticated;
revoke all on function public._admin_estado(text)       from public, anon, authenticated;

-- RPC expuestas.
revoke all on function public.obtener_novenas()                                              from public;
revoke all on function public.emitir_voto(integer, text, text, numeric, numeric, text)       from public;
revoke all on function public.obtener_resultados()                                           from public;
revoke all on function public.admin_login(text)                                              from public;
revoke all on function public.admin_panel(text)                                              from public;
revoke all on function public.admin_actualizar_novena(text, integer, text, text, text, boolean, boolean) from public;
revoke all on function public.admin_eliminar_voto(text, bigint)                              from public;

grant execute on function public.obtener_novenas()                                              to anon, authenticated;
grant execute on function public.emitir_voto(integer, text, text, numeric, numeric, text)       to anon, authenticated;
grant execute on function public.obtener_resultados()                                           to anon, authenticated;
grant execute on function public.admin_login(text)                                              to anon, authenticated;
grant execute on function public.admin_panel(text)                                              to anon, authenticated;
grant execute on function public.admin_actualizar_novena(text, integer, text, text, text, boolean, boolean) to anon, authenticated;
grant execute on function public.admin_eliminar_voto(text, bigint)                              to anon, authenticated;

-- Refresca la caché de la API para que las RPC queden disponibles de inmediato.
notify pgrst, 'reload schema';

-- 8. VERIFICACIÓN RÁPIDA (opcional, ejecutar aparte) ──────────────────────────
-- select public.obtener_novenas();       -- debe listar las 9 noches
-- select public.obtener_resultados();    -- antes del 24 a las 9 PM: RESULTADOS_SELLADOS