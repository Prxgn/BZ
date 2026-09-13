-- Tasks, messages and attachments — the employee side of the app.
--
-- This migration also carries four earlier changes that were applied directly
-- to the database because `prisma migrate` cannot reach the non-pooled Neon
-- endpoint from the environment they were made in. They are written with
-- IF NOT EXISTS / guarded DO blocks so this file is correct whether it runs
-- against that database or a brand new one.

-- Book.slot: the physical bin on the rack.
ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "slot" INTEGER;

-- BookStatus.FREE: out and selling, but no cash settled for it.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'BookStatus' AND e.enumlabel = 'FREE'
  ) THEN
    ALTER TYPE "BookStatus" ADD VALUE 'FREE';
  END IF;
END $$;

-- DailyReport.debits: card taken on online sales, already inside grossSales.
ALTER TABLE "DailyReport" ADD COLUMN IF NOT EXISTS "debits" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- User.disabled: access switched off without deleting the account.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "disabled" BOOLEAN NOT NULL DEFAULT false;

-- New enums.
DO $$ BEGIN
  CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'DONE', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "AttachmentKind" AS ENUM ('IMAGE', 'FILE', 'RECORD');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "RecordKind" AS ENUM ('LOTTERY_DAY', 'LOTTERY_BOOK', 'DAILY_SALE', 'SHIFT', 'POS_DAY', 'EXPENSE', 'BANK_TXN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "Task" (
  "id"           TEXT NOT NULL,
  "storeId"      TEXT NOT NULL,
  "title"        TEXT NOT NULL,
  "detail"       TEXT NOT NULL DEFAULT '',
  "assignedToId" TEXT,
  "createdById"  TEXT,
  "dueDate"      TEXT,
  "status"       "TaskStatus" NOT NULL DEFAULT 'OPEN',
  "doneAt"       TIMESTAMP(3),
  "doneById"     TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Thread" (
  "id"            TEXT NOT NULL,
  "storeId"       TEXT NOT NULL,
  "subject"       TEXT NOT NULL,
  "staffId"       TEXT,
  "createdById"   TEXT,
  "taskId"        TEXT,
  "closed"        BOOLEAN NOT NULL DEFAULT false,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Thread_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Message" (
  "id"        TEXT NOT NULL,
  "threadId"  TEXT NOT NULL,
  "storeId"   TEXT NOT NULL,
  "authorId"  TEXT,
  "body"      TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MessageRead" (
  "id"        TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "readAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MessageRead_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Attachment" (
  "id"         TEXT NOT NULL,
  "messageId"  TEXT NOT NULL,
  "kind"       "AttachmentKind" NOT NULL,
  "name"       TEXT,
  "mimeType"   TEXT,
  "sizeBytes"  INTEGER,
  "data"       BYTEA,
  "recordKind" "RecordKind",
  "recordId"   TEXT,
  "snapshot"   TEXT,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Task_storeId_status_idx"       ON "Task"("storeId", "status");
CREATE INDEX IF NOT EXISTS "Task_storeId_assignedToId_idx" ON "Task"("storeId", "assignedToId");
CREATE INDEX IF NOT EXISTS "Thread_storeId_lastMessageAt_idx" ON "Thread"("storeId", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "Thread_storeId_staffId_idx"    ON "Thread"("storeId", "staffId");
CREATE INDEX IF NOT EXISTS "Message_threadId_createdAt_idx" ON "Message"("threadId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "MessageRead_messageId_userId_key" ON "MessageRead"("messageId", "userId");
CREATE INDEX IF NOT EXISTS "MessageRead_userId_idx"        ON "MessageRead"("userId");
CREATE INDEX IF NOT EXISTS "Attachment_messageId_idx"      ON "Attachment"("messageId");

DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Task" ADD CONSTRAINT "Task_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Thread" ADD CONSTRAINT "Thread_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Thread" ADD CONSTRAINT "Thread_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Thread" ADD CONSTRAINT "Thread_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Thread" ADD CONSTRAINT "Thread_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Message" ADD CONSTRAINT "Message_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "Thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Message" ADD CONSTRAINT "Message_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "MessageRead" ADD CONSTRAINT "MessageRead_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "MessageRead" ADD CONSTRAINT "MessageRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
