-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "delivery_link_id" TEXT;

-- AlterTable
ALTER TABLE "assistant_events" ADD COLUMN     "delivery" TEXT NOT NULL DEFAULT 'in_app',
ADD COLUMN     "delivery_link_id" TEXT;

-- CreateIndex
CREATE INDEX "assistant_events_delivery_createdAt_idx" ON "assistant_events"("delivery", "createdAt");

