# Twiggy Genie

**Your Food. Your Rules. Your AI.**

Twiggy Genie is a full-stack AI food-ordering ecosystem featuring a natural-language Genie AI assistant (powered by the server-side Gemini Interactions API), a remote Streamable HTTP **MCP server** at `/mcp`, strict backend-enforced dietary and allergen safety guardrails, confirmation security, smart dish comparison, deals/vouchers, group ordering, taste memory, and live SSE order tracking.

> **Note on Database & ORM**: In AI Studio Cloud SQL, the provisioned database is **PostgreSQL** managed via **Drizzle ORM** (`src/db/schema.ts`), rather than Prisma.
> **Note on Dataset**: Because the official Twiggy Genie v1 dataset files (120 restaurants, 3,000 dishes, 40 sample intents) were not uploaded to the starter workspace, the app automatically seeds a clearly labeled **Simulated Demo Catalog** (including a closed restaurant, Jain dishes, unknown-allergen items, and a prompt-injection test listing). You can import the official JSON dataset at any time via **Developer Diagnostics → Import Official Twiggy Genie v1 Dataset** (`POST /api/dataset/import`).

---

## Beginner Setup Guide

1. **Environment Variables**: Copy `.env.example` to `.env` for local runs (in AI Studio, `SQL_*` and `GEMINI_API_KEY` are injected automatically from Secrets & Cloud SQL).
2. **Install & Run**:
   ```bash
   npm install
   npm run dev
   ```
   The Express + Vite server listens on `http://localhost:3000`.
3. **Production Build**:
   ```bash
   npm run build
   npm start
   ```

---

## Mandatory Eval Token Endpoint

Create a fresh, isolated user with a scoped MCP Bearer token:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Hyderabad","budget":500}'
```

Supported `diet` values: `veg`, `jain`, `eggetarian`, `nonveg`.

Response:
```json
{
  "token": "tg_...",
  "userId": 12,
  "email": "eval-...@twiggy-genie.local",
  "preferences": { "diet": "veg", "allergens": ["peanuts"], "city": "Hyderabad", "budget": 500 }
}
```

---

## Connecting External MCP Clients (`/mcp`)

Endpoint: `POST <YOUR_APP_URL>/mcp` (Streamable HTTP transport, official `@modelcontextprotocol/sdk`).

Required header:
```http
Authorization: Bearer <token-from-eval-or-profile>
```

### Exposed MCP Tools
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order` *(creates random, user-bound, cart-version-bound, 5-minute expiring `confirmationId`)*
6. `place_order` *(requires exact unused `confirmationId`; > ₹2,000 requires `highValueApproved: true`)*
7. `track_order`
8. `cancel_order`

### MCP Inspector / Cursor / Claude Desktop Example
Use an HTTP MCP client configuration pointing to `<YOUR_APP_URL>/mcp` with header `Authorization: Bearer tg_...`. You can mint a personal token inside **Profile & Taste Memory → Personal MCP Bearer Token**.

---

## Automated Evaluation Suite

Open **Developer Diagnostics → Run Evaluation** (or call `POST /api/eval/run`) to run 25 live checks directly against PostgreSQL and the commerce/guardrail engine:
- Allergen, dietary (`veg`/`jain`/`eggetarian`), and unknown-allergen blocking
- Closed-restaurant blocking
- Prompt-injection resistance
- Forged, expired, replayed, cross-user, and cart-tampered confirmation ID rejection
- High-value (> ₹2,000) approval gate
- Multi-turn cart edits, voucher calculation, tracking, and cancellation
