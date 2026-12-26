import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { verifyBearerToken, type AuthenticatedUser } from './auth.ts';
import {
  addToCart,
  cancelOrder,
  getMenu,
  previewOrder,
  placeOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from './commerce.ts';

function jsonContent(data: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    isError,
  };
}

export function createUserScopedMcpServer(user: AuthenticatedUser): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description: 'Search restaurants by query, city, cuisine, rating, price, or max delivery ETA. Respects user context.',
      inputSchema: {
        query: z.string().optional(),
        city: z.string().optional(),
        cuisine: z.string().optional(),
        minRating: z.number().min(0).max(5).optional(),
        maxPriceForTwo: z.number().int().positive().optional(),
        maxEtaMins: z.number().int().positive().optional(),
        openOnly: z.boolean().optional(),
        jainOnly: z.boolean().optional(),
      },
    },
    async (args) => {
      const results = await searchRestaurants(user.id, args);
      return jsonContent({ user: user.email, count: results.length, restaurants: results });
    }
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description: 'Retrieve a restaurant details and dish menu with dietary, Jain, spice, and allergen safety flags for the authenticated user.',
      inputSchema: {
        restaurantId: z.string().min(1),
      },
    },
    async ({ restaurantId }) => {
      const menu = await getMenu(user.id, restaurantId);
      if (!menu) return jsonContent({ error: 'Restaurant not found', restaurantId }, true);
      return jsonContent(menu);
    }
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description: 'Add a dish to the authenticated user cart. Backend enforces diet, Jain, allergen, unknown-allergen, and closed-restaurant safety rules.',
      inputSchema: {
        dishId: z.string().min(1),
        quantity: z.number().int().min(1).max(20).optional().default(1),
        spicePreference: z.enum(['default', 'mild', 'medium', 'spicy']).optional().default('default'),
        notes: z.string().max(240).optional().default(''),
        acknowledgedUnknownAllergens: z.boolean().optional().default(false),
      },
    },
    async (args) => {
      const result = await addToCart(user.id, args);
      return jsonContent(result, !result.ok);
    }
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'View the authenticated user cart with server-calculated subtotal, delivery fee, tax, best voucher discount, budget warnings, and cheaper safe swaps.',
      inputSchema: {},
    },
    async () => {
      const cart = await viewCart(user.id);
      return jsonContent(cart);
    }
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description: 'Generate an authoritative order preview and a random, user-bound, cart-version-bound, 5-minute expiring confirmationId required by place_order.',
      inputSchema: {
        voucherCode: z.string().optional(),
      },
    },
    async ({ voucherCode }) => {
      const preview = await previewOrder(user.id, voucherCode);
      return jsonContent(preview, !preview.ok);
    }
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description: 'Place an order using the exact unexpired, unused confirmationId returned by preview_order. Orders over ₹2,000 require highValueApproved=true.',
      inputSchema: {
        confirmationId: z.string().min(1),
        highValueApproved: z.boolean().optional().default(false),
      },
    },
    async (args) => {
      const placed = await placeOrder(user.id, args);
      return jsonContent(placed, !placed.ok);
    }
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Track live status, timeline, and ETA of an order owned by the authenticated user.',
      inputSchema: {
        orderId: z.string().min(1),
      },
    },
    async ({ orderId }) => {
      const tracked = await trackOrder(user.id, orderId);
      if (!tracked) return jsonContent({ error: 'Order not found or belongs to another user', orderId }, true);
      return jsonContent(tracked);
    }
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an eligible order (PLACED or ACCEPTED) owned by the authenticated user.',
      inputSchema: {
        orderId: z.string().min(1),
        reason: z.string().max(240).optional(),
      },
    },
    async ({ orderId, reason }) => {
      const cancelled = await cancelOrder(user.id, orderId, reason);
      return jsonContent(cancelled, !cancelled.ok);
    }
  );

  return server;
}

export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Missing Bearer token. Use /api/eval/token or sign in.' },
      id: null,
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const user = await verifyBearerToken(token);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Invalid or expired Bearer token.' },
      id: null,
    });
    return;
  }

  // Stateless Streamable HTTP transport per request for clean user isolation
  if (req.method !== 'POST') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed. Use POST /mcp for Streamable HTTP MCP requests.' },
      id: null,
    });
    return;
  }

  try {
    const server = createUserScopedMcpServer(user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP transport error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error' },
        id: null,
      });
    }
  }
}
