-- Illinois and Kentucky as lottery states.
--
-- LotteryState drives three things: which barcode layout the scanner uses,
-- which label the store settings show, and what the seed scripts accept. A
-- store in a state that isn't in this enum had to be filed as OTHER, which
-- works but gives it the generic barcode guess and no name of its own.
--
-- Guarded so the file is correct whether it runs against the live database or
-- a brand new one, matching the convention the inbox migration set.

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'LotteryState' AND e.enumlabel = 'IL'
  ) THEN
    ALTER TYPE "LotteryState" ADD VALUE 'IL';
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'LotteryState' AND e.enumlabel = 'KY'
  ) THEN
    ALTER TYPE "LotteryState" ADD VALUE 'KY';
  END IF;
END $$;
