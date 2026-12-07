-- What the AI reads of a submission holding both a repo link and a file: ALL, GITHUB or FILE.
ALTER TABLE "Assignment" ADD COLUMN "aiReviewTarget" TEXT NOT NULL DEFAULT 'ALL';
