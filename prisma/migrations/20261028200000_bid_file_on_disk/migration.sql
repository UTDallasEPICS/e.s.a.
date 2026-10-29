-- Bid files are now saved as real files under UPLOAD_STORAGE_PATH; the table keeps the path.
-- "rows" stays (now optional) only for files uploaded before this change.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_BidFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "semesterId" TEXT NOT NULL,
    "meetingDay" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "storagePath" TEXT,
    "rows" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BidFile_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "Semester" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_BidFile" ("id", "semesterId", "meetingDay", "fileName", "rows", "createdAt", "updatedAt") SELECT "id", "semesterId", "meetingDay", "fileName", "rows", "createdAt", "updatedAt" FROM "BidFile";
DROP TABLE "BidFile";
ALTER TABLE "new_BidFile" RENAME TO "BidFile";
CREATE UNIQUE INDEX "BidFile_semesterId_meetingDay_key" ON "BidFile"("semesterId", "meetingDay");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
