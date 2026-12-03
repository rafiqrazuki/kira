-- iPhone auto-capture for Kira. Run once in the Supabase SQL editor of Kira's project (after setup.sql).
-- Safe to run again.
--
-- How it works: an iPhone Shortcut calls kira_capture() after a payment, with a secret capture key.
-- The payment waits in kira_inbox until Kira is next opened, which files it under Budget and empties the inbox.
-- The key can only add a payment. It cannot read or change anything.

-- One capture key per person. Making a new key (delete, then insert) switches the old one off.
create table if not exists public.kira_token (
  owner uuid primary key default auth.uid() references auth.users on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);

create table if not exists public.kira_inbox (
  id bigint generated always as identity primary key,
  owner uuid not null references auth.users on delete cascade,
  at timestamptz not null default now(),
  amount numeric(12,2) not null check (amount > 0),
  merchant text not null default '',
  card text not null default ''
);

alter table public.kira_token enable row level security;
alter table public.kira_inbox enable row level security;

revoke all on public.kira_token, public.kira_inbox from anon, authenticated;
grant select, insert, delete on public.kira_token to authenticated;
grant select, delete on public.kira_inbox to authenticated;      -- rows are added only by kira_capture()

drop policy if exists "read own key" on public.kira_token;
drop policy if exists "make own key" on public.kira_token;
drop policy if exists "drop own key" on public.kira_token;
drop policy if exists "read own inbox" on public.kira_inbox;
drop policy if exists "empty own inbox" on public.kira_inbox;
create policy "read own key" on public.kira_token
  for select to authenticated using (owner = (select auth.uid()));
create policy "make own key" on public.kira_token
  for insert to authenticated with check (owner = (select auth.uid()));
create policy "drop own key" on public.kira_token
  for delete to authenticated using (owner = (select auth.uid()));
create policy "read own inbox" on public.kira_inbox
  for select to authenticated using (owner = (select auth.uid()));
create policy "empty own inbox" on public.kira_inbox
  for delete to authenticated using (owner = (select auth.uid()));

-- Called by the Shortcut without a sign-in, so the key is the only thing that lets a payment in.
-- p_amount is text because Shortcuts hands over amounts like "RM 12.50" or "1,234.50".
create or replace function public.kira_capture(p_token text, p_amount text,
  p_merchant text default '', p_card text default '')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_text text := regexp_replace(coalesce(p_amount, ''), '[^0-9.]', '', 'g');
  v_amount numeric;
  v_merchant text := left(btrim(coalesce(p_merchant, '')), 200);
  v_card text := left(btrim(coalesce(p_card, '')), 200);
begin
  select owner into v_owner from public.kira_token where token = p_token;
  if v_owner is null then raise exception 'Unknown capture key'; end if;
  if v_text !~ '^[0-9]+(\.[0-9]+)?$' then raise exception 'No amount in "%"', left(coalesce(p_amount, ''), 40); end if;
  v_amount := round(v_text::numeric, 2);
  if v_amount <= 0 or v_amount >= 10000000 then raise exception 'Amount out of range'; end if;
  -- shortcut: a repeat is spotted only while the first copy is still waiting in the inbox.
  -- Add a seen-keys table if the Shortcut ever starts sending doubles after Kira has taken them in.
  if exists (select 1 from public.kira_inbox where owner = v_owner and amount = v_amount
      and merchant = v_merchant and card = v_card and at > now() - interval '1 minute') then
    return 'duplicate';
  end if;
  if (select count(*) from public.kira_inbox where owner = v_owner) >= 500 then
    raise exception 'Inbox is full. Open Kira to empty it.';
  end if;
  insert into public.kira_inbox (owner, amount, merchant, card) values (v_owner, v_amount, v_merchant, v_card);
  return 'ok';
end $$;

revoke all on function public.kira_capture(text, text, text, text) from public;
grant execute on function public.kira_capture(text, text, text, text) to anon, authenticated;
