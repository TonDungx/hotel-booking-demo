-- Puts the demo back to its first-day state. Called by seed.sql and by the daily cron.
create function reset_demo() returns void language plpgsql as $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  r record; d date; n int; k int;
begin
  truncate bookings, payment_events, emails;

  insert into room_types (slug, name_vi, name_en, max_guests, price_vnd, size_m2, image,
    beds_vi, beds_en, description_vi, description_en) values
  ('garden', 'Phòng Vườn', 'Garden Room', 2, 1150000, 22, '/images/garden.jpg',
   'Một giường đôi', 'One double bed',
   'Phòng ở tầng trệt, mở cửa là ra vườn cẩm tú cầu. Buổi sáng yên tĩnh, chỉ nghe tiếng chim và tiếng chổi quét lá.',
   'On the ground floor, with a door that opens straight onto the hydrangea garden. Mornings are quiet here: birds, and someone sweeping leaves.'),
  ('pine-veranda', 'Phòng Hiên Thông', 'Pine Veranda Room', 2, 1650000, 28, '/images/pine-veranda.jpg',
   'Một giường đôi lớn', 'One queen bed',
   'Phòng tầng hai có hiên riêng nhìn ra đồi thông. Trên hiên có sẵn hai ghế, một ấm trà và chăn mỏng cho những hôm trời lạnh.',
   'Upstairs, with a private veranda facing the pines. Two chairs, a teapot and a light blanket are waiting for cold evenings.'),
  ('family', 'Phòng Gia Đình', 'Family Room', 4, 2300000, 40, '/images/family.jpg',
   'Một giường đôi và hai giường đơn', 'One double bed and two singles',
   'Phòng rộng cho gia đình bốn người, có bàn ăn nhỏ và bồn tắm. Cần nôi cho em bé thì báo trước, khách sạn chuẩn bị miễn phí.',
   'Space for a family of four, with a small dining table and a bathtub. Ask ahead for a baby cot and we will set one up at no charge.'),
  ('attic', 'Phòng Áp Mái', 'Attic Suite', 3, 3400000, 48, '/images/attic.jpg',
   'Một giường đôi và một giường đơn', 'One double bed and one single',
   'Cả khách sạn chỉ có hai phòng này. Trần dốc theo mái ngói, có ô cửa sổ nhỏ nhìn xuống thung lũng và một góc đọc sách.',
   'There are only two of these. The ceiling follows the slope of the roof, a small window looks down the valley, and there is a corner to read in.')
  on conflict (slug) do update set
    name_vi = excluded.name_vi, name_en = excluded.name_en, max_guests = excluded.max_guests,
    price_vnd = excluded.price_vnd, size_m2 = excluded.size_m2, image = excluded.image,
    beds_vi = excluded.beds_vi, beds_en = excluded.beds_en,
    description_vi = excluded.description_vi, description_en = excluded.description_en;

  insert into rooms (type_id, number)
  select t.id, x.number from (
    select 'garden' slug, g::text number from generate_series(101, 108) g
    union all select 'pine-veranda', g::text from generate_series(201, 206) g
    union all select 'family', g::text from generate_series(207, 210) g
    union all select 'attic', g::text from generate_series(301, 302) g
  ) x join room_types t using (slug)
  on conflict (number) do nothing;

  -- Fictional stays, packed by a small fixed formula so every reset looks the same.
  for r in select rooms.id, rooms.number, t.price_vnd, t.max_guests
             from rooms join room_types t on t.id = rooms.type_id order by rooms.number loop
    k := r.number::int;
    d := today - 9 + k % 4;
    while d < today + 40 loop
      k := (k * 37 + 11) % 1009;
      n := 1 + k % 4;
      insert into bookings (room_id, guest_email, check_in, check_out, total_vnd, status,
                            guests, locale, payment_ref, created_at, expires_at)
      values (r.id, 'guest' || k || '@example.com', d, d + n, r.price_vnd * n,
              case when k % 11 = 0 then 'refunded' else 'confirmed' end,
              1 + k % r.max_guests, case when k % 3 = 0 then 'en' else 'vi' end,
              'sim_seed_' || r.number || '_' || d,
              now() - make_interval(days => 12 + k % 20), now() - interval '11 days');
      d := d + n + (k / 7) % 4;
    end loop;
  end loop;
end $$;

revoke execute on function reset_demo() from public, anon, authenticated;
grant execute on function reset_demo() to service_role;
