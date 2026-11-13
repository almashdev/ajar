-- from @almash/kit src/sql/door.sql.tmpl (see packages/kit/VENDORED_FROM)
-- app.door: the one entry for staff (spec 3.4). The server calls it with the staff id from the verified session and the
-- assurance level of that session; the database decides. Copy, then fill each branch with the business's own functions.
-- Calls: admin_read, admin_do, staff_read, staff_do, ops_read, ops_do. A name is dispatched only if it is in the list
-- for that call: nothing a client sends is ever executed as SQL.
create function app.door(p_staff uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = app, public as $$
declare
  v_role  text;
  v_owner boolean;
  v_write boolean := p_call like '%\_do';
  v_tier  text := split_part(p_call, '_', 1);
begin
  select role, owner into v_role, v_owner from app.staff where id = p_staff and active;
  if v_role is null then raise exception 'You do not have access.' using errcode = '42501'; end if;
  if p_aal is distinct from 'aal2' then raise exception 'Confirm your second step to continue.' using errcode = '42501'; end if;
  if v_tier = 'admin' and not (v_owner or v_role = 'admin') then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  if v_tier = 'ops' and v_role not in ('admin', 'ops') and not v_owner then raise exception 'This is for operations staff.' using errcode = '42501'; end if;
  perform set_config('app.staff_id', p_staff::text, true);
  perform set_config('app.staff_role', v_role, true);
  if v_write then insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, p_call, p_name, jsonb_build_object('keys', (select coalesce(jsonb_agg(k), '[]') from jsonb_object_keys(p) k))); end if;

  -- The allow-list. One case per name; each calls a function that checks its own business rules.
  case p_call || ':' || p_name
    when 'staff_read:whoami' then return jsonb_build_object('id', p_staff, 'role', v_role, 'owner', v_owner);
    -- when 'staff_read:orders' then return app.orders_list(p);
    -- when 'admin_do:set_price' then return app.set_price(p);
    else raise exception 'That action is not available.' using errcode = '42883';
  end case;
end $$;
revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door(uuid, text, text, text, jsonb) to service_role;
update app.schema_marker set version = 2, applied_at = now();
