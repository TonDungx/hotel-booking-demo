-- The bank can send a refund back days later. The room is already released, so this is its own status
-- and not 'confirmed' again: the guest is still owed the money.
alter table bookings drop constraint bookings_status_check;
alter table bookings add constraint bookings_status_check
  check (status in ('hold','confirmed','expired','cancelled','refunded','refund_failed'));
