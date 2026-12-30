-- Roles at the register.
--
-- An employee can be marked a manager: signed in to ring with their own
-- PIN, they approve a return, a void or a deep discount themselves, and
-- the sale says who approved it by name. And a store can ask everybody to
-- sign in before they ring.
--
-- Additive only, and written so it can be run twice: it is applied by
-- hand, to two databases. Both default to false, so a store that touches
-- neither switch works exactly as it did.

ALTER TABLE "Cashier" ADD COLUMN IF NOT EXISTS "manager" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "signInToRing" BOOLEAN NOT NULL DEFAULT false;
