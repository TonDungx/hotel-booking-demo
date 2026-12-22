-- hold_key: a repeat of the same form gets the hold it already has. held_from: a keyed hash of the
-- guest's address, used to limit unpaid holds.
alter table bookings add column hold_key text, add column held_from text;
create unique index one_hold_per_form on bookings (hold_key) where status = 'hold';

-- 'cancelled': the booking was refunded before its email went out, so the email never will.
alter table emails drop constraint emails_status_check;
alter table emails add constraint emails_status_check
  check (status in ('pending','sent','simulated','failed','cancelled'));
-- Goes up when staff retry a refused email, so the retry gets a new idempotency key.
alter table emails add column attempt int not null default 0;

update emails set status = 'cancelled' from bookings
 where bookings.id = emails.booking_id and bookings.status = 'refunded' and emails.status = 'pending';
