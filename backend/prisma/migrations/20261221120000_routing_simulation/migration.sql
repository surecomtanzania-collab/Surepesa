-- CreateEnum
CREATE TYPE "RoutePriceBook" AS ENUM ('TARGET', 'PUBLISHED', 'CONTRACTED');

-- CreateEnum
CREATE TYPE "RouteTariffComponent" AS ENUM ('COLLECTION', 'EXECUTION', 'OTHER', 'MARGIN');

-- CreateEnum
CREATE TYPE "RoutingSimulationStatus" AS ENUM ('QUOTED', 'PROCESSING', 'CONFIRMED', 'FAILED');

-- CreateTable
CREATE TABLE "route_tariffs" (
    "id" UUID NOT NULL,
    "book" "RoutePriceBook" NOT NULL,
    "component" "RouteTariffComponent" NOT NULL,
    "code" TEXT NOT NULL,
    "bands" JSONB NOT NULL,
    "note" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "route_tariffs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routing_simulations" (
    "id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "book" "RoutePriceBook" NOT NULL,
    "reference" TEXT NOT NULL,
    "active_reference" TEXT,
    "institution" TEXT NOT NULL,
    "payer_name" TEXT,
    "description" TEXT,
    "amount" BIGINT NOT NULL,
    "quotes" JSONB NOT NULL,
    "quote_expires_at" TIMESTAMP(3) NOT NULL,
    "bill_valid_until" TIMESTAMP(3),
    "status" "RoutingSimulationStatus" NOT NULL DEFAULT 'QUOTED',
    "source" TEXT,
    "rail" TEXT,
    "fee" BIGINT,
    "cost" BIGINT,
    "attempts" JSONB,
    "receipt_number" TEXT,
    "failure_reason" TEXT,
    "authorised_at" TIMESTAMP(3),
    "confirm_due_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "routing_simulations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "route_tariffs_book_component_code_effective_from_idx" ON "route_tariffs"("book", "component", "code", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "routing_simulations_token_key" ON "routing_simulations"("token");

-- CreateIndex
CREATE UNIQUE INDEX "routing_simulations_active_reference_key" ON "routing_simulations"("active_reference");

-- CreateIndex
CREATE UNIQUE INDEX "routing_simulations_receipt_number_key" ON "routing_simulations"("receipt_number");

-- CreateIndex
CREATE INDEX "routing_simulations_created_at_idx" ON "routing_simulations"("created_at");

