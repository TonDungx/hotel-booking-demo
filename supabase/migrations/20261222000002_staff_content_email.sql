-- Concurrent inserts that check the same exclusion constraint can deadlock: 20 guests racing for the
-- last room took 17-19 seconds and most got "deadlock detected". The constraint still decides who
-- gets the room; this lock only makes the others wait their turn, and is released at commit.
-- ponytail: one lock for the whole hotel, use one per room type if holds ever queue up.
alter function create_hold(bigint, date, date, text) rename to take_free_room;
create function create_hold(p_type bigint, p_in date, p_out date, p_email text)
returns uuid language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('create_hold'));
  return take_free_room(p_type, p_in, p_out, p_email);
end $$;

-- Room content the manager can edit.
alter table room_types
  add column description_vi text not null default '',
  add column description_en text not null default '',
  add column beds_vi text not null default '',
  add column beds_en text not null default '',
  add column size_m2 int not null default 20 check (size_m2 > 0),
  add column image text not null default '';

alter table bookings
  add column guests int not null default 1 check (guests > 0),
  add column locale text not null default 'vi' check (locale in ('vi','en')),
  add column checkout_url text,
  add column payment_ref text; -- Stripe PaymentIntent, or sim_... when simulated

-- user_id is the Supabase Auth user id. No foreign key, so plain PostgreSQL works too.
create table staff (
  user_id uuid primary key,
  role text not null check (role in ('reception','manager'))
);

-- One row per booking: the primary key is what stops a second confirmation email.
create table emails (
  booking_id uuid primary key references bookings(id),
  recipient text not null,
  subject text not null,
  html text not null,
  status text not null default 'pending' check (status in ('pending','sent','simulated','failed')),
  error text,
  created_at timestamptz not null default now()
);

-- Security definer so that policies can read staff without recursing into its own policy.
create function staff_role() returns text
language sql stable security definer set search_path = '' as
$$ select role from public.staff where user_id = auth.uid() $$;

alter table staff enable row level security;
alter table emails enable row level security;

create policy own_row on staff for select to authenticated using (user_id = auth.uid());
create policy staff_read on rooms for select to authenticated using (staff_role() is not null);
create policy staff_read on bookings for select to authenticated using (staff_role() is not null);
create policy staff_read on emails for select to authenticated using (staff_role() is not null);
create policy manager_edit on room_types for update to authenticated
  using (staff_role() = 'manager') with check (staff_role() = 'manager');

-- Start from nothing, then grant only what each role needs. No role may write to
-- bookings: confirming and refunding go through the server, never the public API.
revoke all on room_types, rooms, bookings, payment_events, staff, emails from anon, authenticated;
grant select on room_types to anon, authenticated;
grant select on rooms, bookings, staff, emails to authenticated;
grant update (name_vi, name_en, description_vi, description_en, price_vnd) on room_types to authenticated;

revoke execute on function create_hold(bigint, date, date, text) from public, anon, authenticated;
revoke execute on function take_free_room(bigint, date, date, text) from public, anon, authenticated;
revoke execute on function confirm_booking(text, uuid) from anon, authenticated;
grant execute on function create_hold(bigint, date, date, text) to service_role;
grant execute on function take_free_room(bigint, date, date, text) to service_role;
grant execute on function confirm_booking(text, uuid) to service_role;
revoke execute on function staff_role() from public, anon;
grant execute on function staff_role() to authenticated;
