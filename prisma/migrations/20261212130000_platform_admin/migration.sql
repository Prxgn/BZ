-- Owner's mode. A flag rather than a third Role: Role says what you may do
-- inside your store and is checked by path on every request, while this says
-- whether you run the app itself. Defaults false, so every existing account
-- is unaffected.
ALTER TABLE "User" ADD COLUMN "platformAdmin" BOOLEAN NOT NULL DEFAULT false;
