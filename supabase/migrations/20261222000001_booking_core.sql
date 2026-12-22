create extension if not exists btree_gist;

create table room_types (
  id bigint generated always as identity primary key,
  slug text not null unique,
  name_vi text not null,
  name_en text not null,
  max_guests int not null check (max_guests > 0),
  price_vnd bigint not null check (price_vnd > 0)
);

create table rooms (
  id bigint generated always as identity primary key,
  type_id bigint not null references room_types(id),
  number text not null unique
);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  room_id bigint not null references rooms(id),
  guest_email text not null,
  check_in date not null,
  check_out date not null,
  total_vnd bigint not null,
  status text not null default 'hold'
    check (status in ('hold','confirmed','expired','cancelled','refunded')),
  expires_at timestamptz not null default now() + interval '35 minutes',
  created_at timestamptz not null default now(),
  check (check_out > check_in),
  -- '[)' : ngày trả phòng của khách này có thể là ngày nhận của khách sau
  constraint no_double_booking exclude using gist (
    room_id with =,
    daterange(check_in, check_out, '[)') with &&
  ) where (status in ('hold','confirmed'))
);

create table payment_events (
  event_id text primary key,
  booking_id uuid not null references bookings(id),
  received_at timestamptz not null default now()
);

-- Giữ một phòng trống thuộc loại đã chọn, trả về mã đặt phòng.
create function create_hold(p_type bigint, p_in date, p_out date, p_email text)
returns uuid language plpgsql as $$
declare r record; v_id uuid;
begin
  -- Nhả các lượt giữ đã quá hạn ngay lúc cần, nên không phụ thuộc cron.
  update bookings set status = 'expired'
   where status = 'hold' and expires_at < now();

  for r in
    select rooms.id, t.price_vnd from rooms
    join room_types t on t.id = rooms.type_id
    where t.id = p_type order by rooms.id
  loop
    begin
      insert into bookings (room_id, guest_email, check_in, check_out, total_vnd)
      values (r.id, p_email, p_in, p_out, r.price_vnd * (p_out - p_in))
      returning id into v_id;
      return v_id;
    exception when exclusion_violation then
      null; -- phòng này đã có người, thử phòng tiếp theo
    end;
  end loop;
  raise exception 'SOLD_OUT';
end $$;

-- Gọi từ webhook. Stripe có thể gửi lại cùng một event nhiều lần.
create function confirm_booking(p_event text, p_booking uuid)
returns text language plpgsql as $$
begin
  insert into payment_events (event_id, booking_id)
  values (p_event, p_booking) on conflict do nothing;
  if not found then return 'duplicate'; end if;

  update bookings set status = 'confirmed'
   where id = p_booking and status = 'hold';
  if found then return 'confirmed'; end if;
  return 'needs_refund'; -- đã trả tiền nhưng phòng không còn được giữ
end $$;

alter table room_types enable row level security;
alter table rooms enable row level security;
alter table bookings enable row level security;
alter table payment_events enable row level security;
create policy read_types on room_types for select using (true);

revoke execute on function create_hold(bigint, date, date, text) from public;
revoke execute on function confirm_booking(text, uuid) from public;
