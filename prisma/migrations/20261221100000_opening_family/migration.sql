-- The opening family groups a game's opening name ("Sicilian Defense: Najdorf Variation" is in "Sicilian Defense").
ALTER TABLE "Game" ADD COLUMN "openingFamily" TEXT;
CREATE INDEX "Game_ownerId_openingFamily_idx" ON "Game"("ownerId", "openingFamily");
