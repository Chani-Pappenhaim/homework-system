-- The AI review as the AI wrote it, so the teacher can restore it after editing the score or comments (null = reviews made before this existed).
ALTER TABLE "Submission" ADD COLUMN "aiOriginalScore" DOUBLE PRECISION, ADD COLUMN "aiOriginalCodeReview" TEXT, ADD COLUMN "aiOriginalVerbalReview" TEXT;
