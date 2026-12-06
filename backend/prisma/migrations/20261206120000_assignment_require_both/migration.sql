-- An assignment that allows both a repo link and a file can require both of them.
ALTER TABLE "Assignment" ADD COLUMN "requireBoth" BOOLEAN NOT NULL DEFAULT false;
