import React, { useEffect, useState } from 'react';
import { Copy, Play, Upload } from 'lucide-react';
import {
  apiFetch,
  setAuthToken,
  type UserAddress,
  type UserPreferences,
  type UserProfile,
} from '../lib/api.ts';
import { COMMON_ALLERGENS, SUPPORTED_CITIES } from '../lib/domain.ts';
import { signInWithGoogle, firebaseSignOut } from '../lib/firebase.ts';

export function AuthView({
  onAuthenticated,
  onToast,
}: {
  onAuthenticated: (payload: {
    token: string;
    user: UserProfile;
    preferences: UserPreferences;
    addresses: UserAddress[];
  }) => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState('Hyderabad');
  const [diet, setDiet] = useState<'veg' | 'nonveg' | 'jain' | 'eggetarian'>('veg');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
    const body =
      mode === 'signup' ? { name, email, password, city, diet } : { email, password };
    const res = await apiFetch<{
      token?: string;
      user?: UserProfile;
      preferences?: UserPreferences;
      addresses?: UserAddress[];
      error?: string;
    }>(endpoint, { method: 'POST', body: JSON.stringify(body) });
    setBusy(false);

    if (!res.ok || !res.data.token || !res.data.user || !res.data.preferences) {
      onToast('error', res.data.error || 'Authentication failed.');
      return;
    }
    setAuthToken(res.data.token);
    onAuthenticated({
      token: res.data.token,
      user: res.data.user,
      preferences: res.data.preferences,
      addresses: res.data.addresses || [],
    });
  }

  async function handleGoogle() {
    setBusy(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      setAuthToken(idToken);
      const res = await apiFetch<{
        user: UserProfile;
        preferences: UserPreferences;
        addresses: UserAddress[];
      }>('/api/auth/me');
      if (res.ok) {
        onAuthenticated({
          token: idToken,
          user: res.data.user,
          preferences: res.data.preferences,
          addresses: res.data.addresses || [],
        });
      } else {
        onToast('error', 'Could not verify Google account with backend.');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Google sign-in cancelled.');
    }
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-2xl border border-[#E7E0D5] bg-white p-7">
        <h1 className="font-display text-3xl font-semibold text-[#1C1917]">
          {mode === 'signup' ? 'Create account' : 'Welcome back'}
        </h1>
        <p className="mt-1 text-sm text-[#57534E]">
          Every cart, allergy profile, order, and MCP confirmation token belongs exclusively to your account.
        </p>

        <button
          disabled={busy}
          onClick={() => void handleGoogle()}
          className="mt-5 w-full rounded-xl border border-[#DDD4C7] bg-white py-2.5 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF8F5]"
        >
          Continue with Google
        </button>

        <div className="my-5 flex items-center gap-3 text-xs text-[#A8A29E]">
          <div className="h-px flex-1 bg-[#E7E0D5]" /> or use email <div className="h-px flex-1 bg-[#E7E0D5]" />
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-medium text-[#57534E]">Full name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] px-3 text-sm focus:border-[#E85D2A] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Email</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] px-3 text-sm focus:border-[#E85D2A] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Password</label>
            <input
              required
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] px-3 text-sm focus:border-[#E85D2A] focus:outline-none"
            />
          </div>
          {mode === 'signup' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#57534E]">City</label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] bg-white px-2 text-sm"
                >
                  {SUPPORTED_CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#57534E]">Diet</label>
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as typeof diet)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] bg-white px-2 text-sm"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-vegetarian</option>
                </select>
              </div>
            </div>
          )}

          <button
            disabled={busy}
            type="submit"
            className="mt-2 w-full rounded-xl bg-[#E85D2A] py-3 text-sm font-semibold text-white hover:bg-[#C84617] disabled:opacity-50"
          >
            {busy ? 'Please wait...' : mode === 'signup' ? 'Create account & continue' : 'Sign in'}
          </button>
        </form>

        <button
          onClick={() => setMode(mode === 'signup' ? 'login' : 'signup')}
          className="mt-4 w-full text-center text-xs font-medium text-[#57534E] hover:text-[#1C1917]"
        >
          {mode === 'signup' ? 'Already have an account? Sign in' : 'New to Twiggy Genie? Create an account'}
        </button>
      </div>
    </div>
  );
}

export function ProfileView({
  user,
  preferences,
  addresses,
  onboardingMode = false,
  onUpdated,
  onSignedOut,
  onReorderDish,
  onToast,
}: {
  user: UserProfile;
  preferences: UserPreferences;
  addresses: UserAddress[];
  onboardingMode?: boolean;
  onUpdated: (user: UserProfile, prefs: UserPreferences, addrs: UserAddress[]) => void;
  onSignedOut: () => void;
  onReorderDish: (dishId: string) => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(preferences.city);
  const [diet, setDiet] = useState<UserPreferences['diet']>(preferences.diet);
  const [allergens, setAllergens] = useState<string[]>(preferences.allergens);
  const [budget, setBudget] = useState(preferences.defaultBudgetInr);
  const [spice, setSpice] = useState<UserPreferences['preferredSpice']>(preferences.preferredSpice);
  const [mcpToken, setMcpToken] = useState('');
  const [usualItems, setUsualItems] = useState<Array<{ dishId: string; dishName: string; restaurantName: string; count: number; lastPrice: number }>>([]);

  useEffect(() => {
    void apiFetch<{ usualItems: typeof usualItems }>('/api/taste-memory').then((r) => {
      if (r.ok) setUsualItems(r.data.usualItems || []);
    });
  }, []);

  function toggleAllergen(a: string) {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  async function savePreferences() {
    const res = await apiFetch<{ user: UserProfile; preferences: UserPreferences; addresses: UserAddress[]; error?: string }>(
      '/api/profile',
      {
        method: 'PUT',
        body: JSON.stringify({
          name,
          city,
          diet,
          allergens,
          defaultBudgetInr: Number(budget),
          preferredSpice: spice,
          onboardingComplete: true,
        }),
      }
    );
    if (!res.ok) {
      onToast('error', res.data.error || 'Failed to save preferences.');
      return;
    }
    onUpdated(res.data.user, res.data.preferences, res.data.addresses);
    onToast('success', onboardingMode ? 'Preferences saved. Welcome to Twiggy Genie!' : 'Profile & rules updated.');
  }

  async function mintMcpToken() {
    const res = await apiFetch<{ token?: string }>('/api/auth/mcp-token', { method: 'POST' });
    if (res.ok && res.data.token) {
      setMcpToken(res.data.token);
      onToast('success', 'Personal MCP Bearer token created.');
    }
  }

  async function handleSignOut() {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    if (user.authProvider === 'google') {
      await firebaseSignOut().catch(() => undefined);
    }
    setAuthToken(null);
    onSignedOut();
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <div className="flex items-baseline justify-between border-b border-[#E7E0D5] pb-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917]">
            {onboardingMode ? 'Set your food rules' : 'Profile & Taste Memory'}
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">{user.email}</p>
        </div>
        {!onboardingMode && (
          <button onClick={() => void handleSignOut()} className="text-sm font-medium text-[#991B1B] hover:underline">
            Sign out
          </button>
        )}
      </div>

      <div className="mt-6 rounded-2xl border border-[#E7E0D5] bg-white p-6 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Display name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] px-3 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E]">City</label>
            <select value={city} onChange={(e) => setCity(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] bg-white px-3 text-sm">
              {SUPPORTED_CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Dietary rule (enforced on server)</label>
            <select value={diet} onChange={(e) => setDiet(e.target.value as UserPreferences['diet'])} className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] bg-white px-3 text-sm">
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain (no onion/garlic/root veg)</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-vegetarian</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Default budget (₹)</label>
            <input type="number" min={100} value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] px-3 text-sm tabular-nums" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Preferred spice</label>
            <select value={spice} onChange={(e) => setSpice(e.target.value as UserPreferences['preferredSpice'])} className="mt-1 h-10 w-full rounded-lg border border-[#DDD4C7] bg-white px-3 text-sm">
              <option value="mild">Mild</option>
              <option value="medium">Medium</option>
              <option value="spicy">Spicy</option>
            </select>
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-[#57534E]">Declared allergens (strictly blocked)</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {COMMON_ALLERGENS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#991B1B] bg-[#FEF2F2] text-[#991B1B]'
                      : 'border-[#DDD4C7] bg-white text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  {a}
                </button>
              );
            })}
          </div>
        </div>

        <button onClick={() => void savePreferences()} className="rounded-xl bg-[#E85D2A] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#C84617]">
          {onboardingMode ? 'Save & start ordering' : 'Save preferences'}
        </button>
      </div>

      {!onboardingMode && (
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
            <h2 className="font-display text-lg font-semibold text-[#1C1917]">Genie Taste Memory</h2>
            {usualItems.length === 0 ? (
              <p className="mt-2 text-xs text-[#78716C]">Place orders to teach Genie your usual dishes.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {usualItems.map((u) => (
                  <div key={u.dishId} className="flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-[#1C1917]">{u.dishName}</div>
                      <div className="text-[#78716C]">{u.restaurantName} · Ordered {u.count}×</div>
                    </div>
                    <button onClick={() => void onReorderDish(u.dishId)} className="font-semibold text-[#E85D2A]">
                      Reorder
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
            <h2 className="font-display text-lg font-semibold text-[#1C1917]">Personal MCP Bearer Token</h2>
            <p className="mt-1 text-xs text-[#57534E]">
              Connect Claude Desktop, Cursor, or MCP Inspector directly to <span className="font-mono">/mcp</span>.
            </p>
            <button onClick={() => void mintMcpToken()} className="mt-3 rounded-lg bg-[#1C1917] px-4 py-2 text-xs font-semibold text-white">
              Generate MCP token
            </button>
            {mcpToken && (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#FAF8F5] p-2 font-mono text-[11px] break-all">
                <span className="flex-1">{mcpToken}</span>
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(mcpToken);
                    onToast('success', 'Copied MCP token.');
                  }}
                >
                  <Copy className="h-3.5 w-3.5 text-[#57534E]" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {!onboardingMode && addresses.length > 0 && (
        <div className="mt-6 rounded-2xl border border-[#E7E0D5] bg-white p-5">
          <h2 className="font-display text-lg font-semibold text-[#1C1917]">Saved Addresses</h2>
          <div className="mt-3 space-y-2 text-sm">
            {addresses.map((a) => (
              <div key={a.id} className="text-[#57534E]">
                <span className="font-semibold text-[#1C1917]">{a.label}:</span> {a.line1}, {a.area}, {a.city} — {a.pincode}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function DiagnosticsView({
  isSignedIn,
  onGoToAuth,
  onToast,
}: {
  isSignedIn: boolean;
  onGoToAuth: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [status, setStatus] = useState<{
    database: string;
    mcpEndpoint: string;
    evalTokenEndpoint: string;
    geminiConfigured: boolean;
    counts: { restaurants: number; dishes: number; intents: number };
    datasetMeta: Record<string, unknown> | null;
  } | null>(null);

  const [evalDiet, setEvalDiet] = useState<'veg' | 'jain' | 'eggetarian' | 'nonveg'>('veg');
  const [evalAllergens, setEvalAllergens] = useState('');
  const [evalCity, setEvalCity] = useState('Hyderabad');
  const [evalBudget, setEvalBudget] = useState(500);
  const [evalTokenResult, setEvalTokenResult] = useState('');

  const [runningEval, setRunningEval] = useState(false);
  const [evalReport, setEvalReport] = useState<{
    runId: string;
    summary: Record<string, unknown>;
    results: Array<{ id: string; category: string; prompt: string; passed: boolean; constraintViolation: boolean; latencyMs: number; detail: string }>;
  } | null>(null);

  const [importJsonText, setImportJsonText] = useState('');
  const [replaceDemo, setReplaceDemo] = useState(true);
  const [importing, setImporting] = useState(false);

  async function refresh() {
    const res = await apiFetch<typeof status>('/api/diagnostics/status');
    if (res.ok) setStatus(res.data);
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function createEvalToken() {
    const allergensArr = evalAllergens.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const res = await apiFetch<{ token?: string; error?: string }>('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify({ diet: evalDiet, allergens: allergensArr, city: evalCity, budget: Number(evalBudget) }),
    });
    if (res.ok && res.data.token) {
      setEvalTokenResult(res.data.token);
      onToast('success', 'Created isolated eval user & MCP Bearer token.');
    } else {
      onToast('error', res.data.error || 'Failed to generate eval token.');
    }
  }

  async function runEval() {
    setRunningEval(true);
    const res = await apiFetch<NonNullable<typeof evalReport>>('/api/eval/run', { method: 'POST' });
    setRunningEval(false);
    if (res.ok) {
      setEvalReport(res.data);
      onToast('success', `Eval complete: ${res.data.summary.passedCases}/${res.data.summary.totalCases} passed.`);
    } else {
      onToast('error', 'Evaluation failed.');
    }
  }

  async function handleDatasetImport() {
    if (!isSignedIn) {
      onGoToAuth();
      return;
    }
    try {
      const parsed = JSON.parse(importJsonText);
      setImporting(true);
      const res = await apiFetch<{ ok: boolean; importedRestaurants: number; importedDishes: number; importedIntents: number; error?: string }>(
        '/api/dataset/import',
        {
          method: 'POST',
          body: JSON.stringify({
            restaurants: Array.isArray(parsed) ? parsed : parsed.restaurants,
            dishes: parsed.dishes,
            intents: parsed.intents,
            replaceDemo,
          }),
        }
      );
      setImporting(false);
      if (res.ok) {
        onToast('success', `Imported ${res.data.importedRestaurants} restaurants, ${res.data.importedDishes} dishes, ${res.data.importedIntents} intents.`);
        setImportJsonText('');
        void refresh();
      } else {
        onToast('error', res.data.error || 'Import failed.');
      }
    } catch {
      onToast('error', 'Invalid JSON format. Provide { "restaurants": [...], "dishes": [...], "intents": [...] }.');
    }
  }

  const mcpUrl = `${window.location.origin}/mcp`;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <div className="border-b border-[#E7E0D5] pb-4">
        <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Developer Diagnostics & MCP</h1>
        <p className="mt-1 text-sm text-[#57534E]">
          Inspect catalog status, upload the official Twiggy Genie v1 dataset, mint isolated evaluation tokens, connect MCP clients, and run real guardrail evaluations.
        </p>
      </div>

      {/* Status Overview */}
      {status && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
            <div className="text-xs text-[#78716C]">Restaurants</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#1C1917]">{status.counts.restaurants}</div>
          </div>
          <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
            <div className="text-xs text-[#78716C]">Dishes</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#1C1917]">{status.counts.dishes}</div>
          </div>
          <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
            <div className="text-xs text-[#78716C]">Eval Intents</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#1C1917]">{status.counts.intents}</div>
          </div>
          <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
            <div className="text-xs text-[#78716C]">Dataset Source</div>
            <div className="mt-1 text-sm font-semibold text-[#1C1917]">
              {status.datasetMeta?.isDemo ? 'Simulated Demo Seed' : 'Uploaded Dataset'}
            </div>
          </div>
        </div>
      )}

      {/* Mandatory POST /api/eval/token Tester */}
      <section className="rounded-2xl border border-[#E7E0D5] bg-white p-6">
        <h2 className="font-display text-xl font-semibold text-[#1C1917]">Isolated Eval Token Generator (POST /api/eval/token)</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <select value={evalDiet} onChange={(e) => setEvalDiet(e.target.value as typeof evalDiet)} className="h-10 rounded-lg border border-[#DDD4C7] bg-white px-3 text-sm">
            <option value="veg">veg</option>
            <option value="jain">jain</option>
            <option value="eggetarian">eggetarian</option>
            <option value="nonveg">nonveg</option>
          </select>
          <input value={evalAllergens} onChange={(e) => setEvalAllergens(e.target.value)} placeholder="allergens (e.g. peanuts)" className="h-10 rounded-lg border border-[#DDD4C7] px-3 text-sm" />
          <select value={evalCity} onChange={(e) => setEvalCity(e.target.value)} className="h-10 rounded-lg border border-[#DDD4C7] bg-white px-3 text-sm">
            {SUPPORTED_CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input type="number" value={evalBudget} onChange={(e) => setEvalBudget(Number(e.target.value))} className="h-10 rounded-lg border border-[#DDD4C7] px-3 text-sm tabular-nums" />
        </div>
        <button onClick={() => void createEvalToken()} className="mt-4 rounded-xl bg-[#1C1917] px-5 py-2.5 text-sm font-semibold text-white">
          Mint isolated Bearer token
        </button>
        {evalTokenResult && (
          <div className="mt-4 rounded-xl bg-[#FAF8F5] p-3 font-mono text-xs break-all">
            {evalTokenResult}
          </div>
        )}
        <div className="mt-4 rounded-xl bg-[#FAF8F5] p-4 font-mono text-xs text-[#57534E] overflow-x-auto">
          <div>MCP Streamable HTTP Endpoint: {mcpUrl}</div>
          <div className="mt-1">Tools: search_restaurants · get_menu · add_to_cart · view_cart · preview_order · place_order · track_order · cancel_order</div>
        </div>
      </section>

      {/* Automated Guardrail Evaluation */}
      <section className="rounded-2xl border border-[#E7E0D5] bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">Automated Evaluation Suite</h2>
            <p className="text-xs text-[#57534E]">
              Executes 25 live backend & MCP guardrail tests (allergens, Jain, diet, prompt injection, closed restaurant, confirmation replay/expiry/tamper, cross-user isolation, high-value approval).
            </p>
          </div>
          <button
            disabled={runningEval}
            onClick={() => void runEval()}
            className="flex shrink-0 items-center gap-2 rounded-xl bg-[#E85D2A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C84617] disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {runningEval ? 'Running 25 checks...' : 'Run Evaluation'}
          </button>
        </div>

        {evalReport && (
          <div className="mt-5">
            <div className="grid gap-3 sm:grid-cols-4 text-sm tabular-nums">
              <div className="rounded-xl bg-[#FAF8F5] p-3">
                <div className="text-xs text-[#78716C]">Task success rate</div>
                <div className="font-semibold text-[#1C1917]">{String(evalReport.summary.successRatePercent)}% ({String(evalReport.summary.passedCases)}/{String(evalReport.summary.totalCases)})</div>
              </div>
              <div className="rounded-xl bg-[#FAF8F5] p-3">
                <div className="text-xs text-[#78716C]">Constraint violations</div>
                <div className="font-semibold text-[#1C1917]">{String(evalReport.summary.constraintViolations)}</div>
              </div>
              <div className="rounded-xl bg-[#FAF8F5] p-3">
                <div className="text-xs text-[#78716C]">Avg tool calls</div>
                <div className="font-semibold text-[#1C1917]">{String(evalReport.summary.avgToolCalls)}</div>
              </div>
              <div className="rounded-xl bg-[#FAF8F5] p-3">
                <div className="text-xs text-[#78716C]">Avg latency</div>
                <div className="font-semibold text-[#1C1917]">{String(evalReport.summary.avgLatencyMs)} ms</div>
              </div>
            </div>

            <div className="mt-4 max-h-96 overflow-y-auto rounded-xl border border-[#E7E0D5]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#FAF8F5] text-[#57534E]">
                  <tr>
                    <th className="px-3 py-2">Test</th>
                    <th className="px-3 py-2">Result</th>
                    <th className="px-3 py-2">Measured outcome</th>
                    <th className="px-3 py-2 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EFE8]">
                  {evalReport.results.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono">{r.id} · {r.category}</td>
                      <td className={`px-3 py-2 font-semibold ${r.passed ? 'text-[#2F6F4E]' : 'text-[#991B1B]'}`}>
                        {r.passed ? 'PASS' : 'FAIL'}
                      </td>
                      <td className="px-3 py-2 text-[#57534E]">{r.detail}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.latencyMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Dataset Importer */}
      <section className="rounded-2xl border border-[#E7E0D5] bg-white p-6">
        <div className="flex items-center gap-2">
          <Upload className="h-5 w-5 text-[#E85D2A]" />
          <h2 className="font-display text-xl font-semibold text-[#1C1917]">Import Official Twiggy Genie v1 Dataset</h2>
        </div>
        <p className="mt-1 text-xs text-[#57534E]">
          Paste a JSON bundle with <span className="font-mono">{`{ "restaurants": [...], "dishes": [...], "intents": [...] }`}</span> to upsert into PostgreSQL while preserving original IDs and avoiding duplicates.
        </p>
        <textarea
          value={importJsonText}
          onChange={(e) => setImportJsonText(e.target.value)}
          rows={5}
          placeholder='{"restaurants": [...], "dishes": [...], "intents": [...]}'
          className="mt-3 w-full rounded-xl border border-[#DDD4C7] p-3 font-mono text-xs focus:border-[#E85D2A] focus:outline-none"
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-[#57534E]">
            <input type="checkbox" checked={replaceDemo} onChange={(e) => setReplaceDemo(e.target.checked)} className="h-4 w-4 accent-[#E85D2A]" />
            Replace simulated demo restaurants on import
          </label>
          <button
            disabled={importing || !importJsonText.trim()}
            onClick={() => void handleDatasetImport()}
            className="rounded-xl bg-[#1C1917] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {importing ? 'Importing...' : 'Import JSON dataset'}
          </button>
        </div>
      </section>
    </div>
  );
}
