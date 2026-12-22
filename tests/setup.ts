import { migrate } from "../scripts/db.mjs";

export default () =>
  migrate(process.env.TEST_DATABASE_URL ?? "postgresql://postgres:demo@127.0.0.1:55432/hotel_test", { reset: true });
