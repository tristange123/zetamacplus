-- CreateTable
CREATE TABLE "ActiveGame" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gameMode" TEXT NOT NULL,
    "problems" JSONB NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActiveGame_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ActiveGame_userId_idx" ON "ActiveGame"("userId");

-- CreateIndex
CREATE INDEX "ActiveGame_startedAt_idx" ON "ActiveGame"("startedAt");

-- AddForeignKey
ALTER TABLE "ActiveGame" ADD CONSTRAINT "ActiveGame_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
