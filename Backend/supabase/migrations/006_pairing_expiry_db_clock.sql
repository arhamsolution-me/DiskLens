-- 006 (OPTIONAL): pairing-code expiry hardening.
-- The backend now anchors pairing expiry to the Supabase server clock at
-- runtime (HTTP Date header), so this migration is no longer required for
-- the app to work. Apply it if you also want the DB default and the
-- created_at fallback in the RPC as defense in depth.
-- Note: migrations are applied manually in the Supabase SQL editor.

alter table public.pairing_codes
  alter column expires_at set default (now() + interval '5 minutes');

create or replace function public.consume_pairing_code_and_register_device(
    p_code_hash text,
    p_installation_id text,
    p_device_name text,
    p_os_name text,
    p_agent_version text
)
returns table (
    device_id uuid,
    owner_user_id uuid,
    code_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
    v_code record;
    v_device_id uuid;
begin
    select id, user_id, expires_at, created_at, consumed_at
    into v_code
    from public.pairing_codes
    where code_hash = p_code_hash
    order by created_at desc
    limit 1
    for update;

    if not found then
        return query select null::uuid, null::uuid, 'invalid'::text;
        return;
    end if;

    if v_code.consumed_at is not null then
        return query select null::uuid, null::uuid, 'consumed'::text;
        return;
    end if;

    if v_code.expires_at <= now()
       or v_code.created_at + interval '5 minutes' <= now() then
        return query select null::uuid, null::uuid, 'expired'::text;
        return;
    end if;

    update public.pairing_codes
    set consumed_at = now()
    where id = v_code.id
      and consumed_at is null;

    if not found then
        return query select null::uuid, null::uuid, 'consumed'::text;
        return;
    end if;

    insert into public.devices (
        user_id,
        installation_id,
        device_name,
        os_name,
        agent_version,
        status,
        last_seen_at
    )
    values (
        v_code.user_id,
        p_installation_id,
        p_device_name,
        p_os_name,
        p_agent_version,
        'registered',
        now()
    )
    on conflict (installation_id) do update
        set user_id = excluded.user_id,
            device_name = excluded.device_name,
            os_name = excluded.os_name,
            agent_version = excluded.agent_version,
            status = 'registered',
            revoked_at = null,
            last_seen_at = now()
    returning id into v_device_id;

    return query select v_device_id, v_code.user_id, 'ok'::text;
end;
$$;

revoke all on function public.consume_pairing_code_and_register_device(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.consume_pairing_code_and_register_device(text, text, text, text, text) to service_role;
