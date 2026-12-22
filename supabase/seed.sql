select reset_demo();

-- Accounts used by the simulated sign-in. On Supabase, add rows with real Auth user ids instead.
insert into staff (user_id, role) values
  ('00000000-0000-4000-8000-000000000001', 'reception'),
  ('00000000-0000-4000-8000-000000000002', 'manager')
on conflict do nothing;
