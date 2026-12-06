-- The teacher's choice of Gemini model, and her general instructions for every AI review (null = not set).
ALTER TABLE "AppSettings" ADD COLUMN "aiModel" TEXT, ADD COLUMN "aiGeneralInstructions" TEXT;
