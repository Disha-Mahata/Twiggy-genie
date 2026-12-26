# Twiggy Genie Architecture

## Layers
1. **Frontend (`src/`)**: React 19, TypeScript, Tailwind CSS v4. Uses in-memory Bearer tokens (no `localStorage` session token storage) and modular views for Discovery, Restaurant Details, Genie AI Chat (with Web Speech input/output & English/Hinglish), Smart Comparison, Deals, Smart Cart, Live Order Tracking (SSE), Group Ordering, Profile/Taste Memory, and Developer Diagnostics.
2. **Backend API (`server.ts`, `src/server/`)**: Express + TypeScript handling authentication (`scrypt` password hashing + Firebase Admin ID token verification + SHA-256 hashed server sessions), commerce operations, voucher evaluation, group orders, SSE broadcasting, dataset import, and automated evaluations.
3. **Database (`src/db/schema.ts`, `src/db/index.ts`)**: PostgreSQL (Cloud SQL) via Drizzle ORM with 20 normalized tables covering users, sessions, addresses, preferences, restaurants, dishes, carts, cart items, order confirmations, orders, order items, vouchers, redemptions, conversations, group orders/members/items, eval intents, eval runs, and dataset metadata.
4. **Safety & Guardrails (`src/server/safety.ts`)**: Enforced strictly in server code before any cart write or order placement. Covers closed restaurants, dietary preference rules, Jain ingredient checks, declared allergen blocking, unknown-allergen uncertainty flagging, server-side price recalculation, confirmation ID binding, high-value (> ₹2,000) approval, and `<untrusted_data>` prompt-injection isolation.
5. **Remote MCP Server (`src/server/mcp.ts`)**: Official `@modelcontextprotocol/sdk` `McpServer` over `StreamableHTTPServerTransport` at `/mcp` (stateless per-request user isolation).
6. **Genie AI Agent (`src/server/agent.ts`)**: Server-side `@google/genai` Interactions API (`gemini-helium`) with multi-turn function calling wired directly to the commerce tools and visible tool traces.

## ETA Estimation Method
`ETA = prepTimeMins + ceil((haversineKm * 1.32 / 22 km/h) * 60) + 5m dispatch buffer`

## Confirmation Security Flow
1. `preview_order` verifies cart safety and creates a 24-byte cryptographically random `confirmationId` stored in `order_confirmations` bound to `(userId, cartId, cartVersion, subtotalInr, totalInr, expiresAt = +5 min)`.
2. `place_order` executes inside a PostgreSQL transaction, validating ownership, non-expiry, unused state (`usedAt IS NULL`), exact `cartVersion`, live price parity, restaurant open status, and high-value approval before atomically consuming the confirmation ID and inserting the order.
