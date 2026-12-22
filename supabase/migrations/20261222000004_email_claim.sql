-- When a server last started sending this email. An old time on a pending row means it never finished.
alter table emails add column claimed_at timestamptz not null default now();
