-- 005 (OPTIONAL): create a profile row automatically when a new auth user
-- signs up. The frontend now upserts the profile row right after signup, so
-- this trigger is no longer required. Apply it if you prefer the DB-side
-- guarantee as well.
-- Note: migrations are applied manually in the Supabase SQL editor.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
