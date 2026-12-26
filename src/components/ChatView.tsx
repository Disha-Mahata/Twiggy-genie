import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Mic, MicOff, Send, Volume2 } from 'lucide-react';
import {
  apiFetch,
  type CartView,
  type OrderPreviewPayload,
  type OrderRecord,
  type UserPreferences,
} from '../lib/api.ts';

interface ToolTrace {
  tool: string;
  args: Record<string, unknown>;
  resultSummary: string;
  ok: boolean;
  latencyMs: number;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  toolTraces?: ToolTrace[];
  orderPreview?: OrderPreviewPayload;
}

export function ChatView({
  isSignedIn,
  preferences,
  cart,
  initialPrompt,
  onClearInitialPrompt,
  onCartUpdated,
  onOrderPlaced,
  onGoToAuth,
  onToast,
}: {
  isSignedIn: boolean;
  preferences: UserPreferences | null;
  cart: CartView | null;
  initialPrompt: string | null;
  onClearInitialPrompt: () => void;
  onCartUpdated: (c: CartView) => void;
  onOrderPlaced: (o: OrderRecord) => void;
  onGoToAuth: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: 'Hi! I am Genie, your AI food ordering assistant. Tell me what you feel like eating, your budget, spice level, or delivery deadline—I will enforce your dietary and allergen rules using our live server tools and always ask before placing an order.',
    },
  ]);
  const [input, setInput] = useState('');
  const [language, setLanguage] = useState<'en' | 'hinglish'>('en');
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [expandedTrace, setExpandedTrace] = useState<number | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [placingId, setPlacingId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    if (initialPrompt && isSignedIn && !sending) {
      const p = initialPrompt;
      onClearInitialPrompt();
      void sendMessage(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, isSignedIn]);

  async function sendMessage(textToSend?: string) {
    const trimmed = (textToSend ?? input).trim();
    if (!trimmed) return;
    if (!isSignedIn) {
      onGoToAuth();
      return;
    }

    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setSending(true);

    const res = await apiFetch<{
      conversationId?: string;
      reply?: string;
      toolTraces?: ToolTrace[];
      cart?: CartView;
      orderPreview?: OrderPreviewPayload;
      error?: string;
    }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message: trimmed, conversationId, language }),
    });

    setSending(false);
    if (!res.ok) {
      const msg = res.data.error || 'Could not reach Genie AI. Check GEMINI_API_KEY configuration.';
      setMessages((prev) => [...prev, { role: 'assistant', text: msg }]);
      onToast('error', msg);
      return;
    }

    if (res.data.conversationId) setConversationId(res.data.conversationId);
    if (res.data.cart) onCartUpdated(res.data.cart);
    setMessages((prev) => [
      ...prev,
      {
        role: 'assistant',
        text: res.data.reply || 'Done!',
        toolTraces: res.data.toolTraces,
        orderPreview: res.data.orderPreview,
      },
    ]);
  }

  async function confirmOrderFromPreview(preview: OrderPreviewPayload) {
    setPlacingId(preview.confirmationId);
    const res = await apiFetch<{ ok: boolean; order?: OrderRecord; error?: string }>('/api/orders/place', {
      method: 'POST',
      body: JSON.stringify({
        confirmationId: preview.confirmationId,
        highValueApproved: preview.requiresHighValueApproval ? highValueAck : false,
      }),
    });
    setPlacingId(null);
    if (!res.ok || !res.data.order) {
      onToast('error', res.data.error || 'Could not place order.');
      return;
    }
    onToast('success', `Order ${res.data.order.id} placed!`);
    onOrderPlaced(res.data.order);
  }

  function startVoiceInput() {
    const SpeechRec = (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      onToast('info', 'Voice recognition is not supported in this browser.');
      return;
    }
    const recognition = new (SpeechRec as new () => {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    })();
    recognition.lang = language === 'hinglish' ? 'en-IN' : 'en-US';
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || '';
      setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  function speakText(text: string) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = language === 'hinglish' ? 'en-IN' : 'en-US';
    window.speechSynthesis.speak(utter);
  }

  const starterChips = [
    'Order something spicy under ₹300',
    'Make it two',
    'Remove the last item',
    'Keep the entire order below ₹500',
    'Show my usual order',
    'Preview my order',
  ];

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-12">
      {/* Main Chat Pane */}
      <div className="flex h-[calc(100vh-11rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-[#E7E0D5] bg-white lg:col-span-8">
        <div className="flex items-center justify-between border-b border-[#E7E0D5] px-5 py-3.5">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#1C1917]">Genie AI</h1>
            <p className="text-xs text-[#57534E]">
              {preferences
                ? `${preferences.city} · ${preferences.diet}${preferences.allergens.length ? ` · No ${preferences.allergens.join(', ')}` : ''} · Budget ₹${preferences.defaultBudgetInr}`
                : 'Sign in to personalize dietary & allergen guardrails'}
            </p>
          </div>
          <div className="flex items-center rounded-lg bg-[#F3EFE8] p-0.5 text-xs font-medium">
            <button
              onClick={() => setLanguage('en')}
              className={`rounded-md px-2.5 py-1 ${language === 'en' ? 'bg-white text-[#1C1917] shadow-sm' : 'text-[#57534E]'}`}
            >
              English
            </button>
            <button
              onClick={() => setLanguage('hinglish')}
              className={`rounded-md px-2.5 py-1 ${language === 'hinglish' ? 'bg-white text-[#1C1917] shadow-sm' : 'text-[#57534E]'}`}
            >
              Hinglish
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {!isSignedIn && (
            <div className="rounded-xl border border-[#F2C9B2] bg-[#FFF4EE] p-4 text-sm text-[#7C2D12]">
              Please sign in first so Genie can isolate your cart, enforce your dietary preferences, and create secure confirmation tokens.
              <button
                onClick={onGoToAuth}
                className="ml-3 font-semibold underline underline-offset-2"
              >
                Sign in now
              </button>
            </div>
          )}

          {messages.map((m, idx) => (
            <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#1C1917] text-white'
                    : 'border border-[#E7E0D5] bg-[#FAF8F5] text-[#1C1917]'
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>
                {m.role === 'assistant' && (
                  <button
                    onClick={() => speakText(m.text)}
                    aria-label="Read message aloud"
                    className="mt-2 inline-flex items-center gap-1 text-xs text-[#78716C] hover:text-[#1C1917]"
                  >
                    <Volume2 className="h-3.5 w-3.5" /> Listen
                  </button>
                )}
              </div>

              {/* Visible Tool-Call Traces */}
              {m.toolTraces && m.toolTraces.length > 0 && (
                <div className="mt-1.5 w-full max-w-[85%]">
                  <button
                    onClick={() => setExpandedTrace(expandedTrace === idx ? null : idx)}
                    className="flex items-center gap-1 text-xs font-medium text-[#57534E] hover:text-[#1C1917]"
                  >
                    {expandedTrace === idx ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    {m.toolTraces.length} backend tool call{m.toolTraces.length > 1 ? 's' : ''}
                  </button>
                  {expandedTrace === idx && (
                    <div className="mt-1.5 space-y-1.5 rounded-xl border border-[#E7E0D5] bg-white p-3 font-mono text-xs">
                      {m.toolTraces.map((tr, ti) => (
                        <div key={ti} className="border-b border-[#F3EFE8] pb-1.5 last:border-b-0 last:pb-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#1C1917]">{tr.tool}</span>
                            <span className={`tabular-nums ${tr.ok ? 'text-[#2F6F4E]' : 'text-[#991B1B]'}`}>
                              {tr.ok ? 'ok' : 'blocked'} · {tr.latencyMs}ms
                            </span>
                          </div>
                          <div className="mt-0.5 text-[#57534E]">{tr.resultSummary}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Explicit Confirmation Card before placing order */}
              {m.orderPreview && m.orderPreview.ok && (
                <div className="mt-3 w-full max-w-[85%] rounded-2xl border border-[#E85D2A]/40 bg-[#FFF8F5] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#1C1917]">
                      Order Preview — {m.orderPreview.restaurant.name}
                    </span>
                    <span className="font-mono text-xs text-[#57534E]">
                      v{m.orderPreview.cartVersion}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-[#57534E] tabular-nums">
                    {m.orderPreview.items.map((it) => (
                      <div key={it.id} className="flex justify-between">
                        <span>{it.quantity}× {it.name}</span>
                        <span>₹{it.lineTotalInr}</span>
                      </div>
                    ))}
                    <div className="mt-2 border-t border-[#F2C9B2] pt-2 flex justify-between font-semibold text-[#1C1917]">
                      <span>Server Total (incl. tax, fee, discount)</span>
                      <span>₹{m.orderPreview.totalInr}</span>
                    </div>
                  </div>
                  <div className="mt-2 font-mono text-[11px] text-[#78716C] truncate">
                    Confirmation ID: {m.orderPreview.confirmationId}
                  </div>
                  {m.orderPreview.requiresHighValueApproval && (
                    <label className="mt-3 flex items-center gap-2 text-xs font-medium text-[#9A3412]">
                      <input
                        type="checkbox"
                        checked={highValueAck}
                        onChange={(e) => setHighValueAck(e.target.checked)}
                        className="h-4 w-4 accent-[#E85D2A]"
                      />
                      I explicitly approve this order exceeding ₹2,000.
                    </label>
                  )}
                  <button
                    disabled={
                      placingId === m.orderPreview.confirmationId ||
                      (m.orderPreview.requiresHighValueApproval && !highValueAck)
                    }
                    onClick={() => void confirmOrderFromPreview(m.orderPreview!)}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#E85D2A] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C84617] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {placingId === m.orderPreview.confirmationId ? 'Placing order...' : `Confirm & Place Order (₹${m.orderPreview.totalInr})`}
                  </button>
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="text-xs text-[#78716C]">Genie is checking kitchens and safety rules...</div>
          )}
          <div ref={endRef} />
        </div>

        {/* Starter Prompts */}
        <div className="flex gap-2 overflow-x-auto border-t border-[#F3EFE8] px-5 py-2.5">
          {starterChips.map((chip) => (
            <button
              key={chip}
              onClick={() => void sendMessage(chip)}
              className="shrink-0 rounded-lg bg-[#F3EFE8] px-3 py-1.5 text-xs font-medium text-[#57534E] hover:bg-[#E7E0D5] hover:text-[#1C1917] whitespace-nowrap"
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="flex items-center gap-2 border-t border-[#E7E0D5] p-3"
        >
          <button
            type="button"
            onClick={startVoiceInput}
            aria-label="Voice input"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
              listening
                ? 'border-[#E85D2A] bg-[#E85D2A] text-white'
                : 'border-[#DDD4C7] text-[#57534E] hover:bg-[#F3EFE8]'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              language === 'hinglish'
                ? 'Jaise: Spicy veg biryani ₹300 ke andar order karo...'
                : 'Ask Genie: e.g., Spicy veg dinner under ₹300...'
            }
            className="h-11 flex-1 rounded-xl border border-[#DDD4C7] bg-[#FAF8F5] px-4 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#E85D2A] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="flex h-11 items-center gap-1.5 rounded-xl bg-[#E85D2A] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#C84617] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Send
          </button>
        </form>
      </div>

      {/* Live Cart Context Sidebar */}
      <aside className="flex flex-col gap-4 lg:col-span-4">
        <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
          <h2 className="font-display text-lg font-semibold text-[#1C1917]">Live Cart</h2>
          {!cart || cart.items.length === 0 ? (
            <p className="mt-3 text-sm text-[#78716C]">
              Your cart is empty. Ask Genie to add dishes and they will appear here immediately.
            </p>
          ) : (
            <div className="mt-3 space-y-3 text-sm">
              <div className="text-xs font-medium text-[#E85D2A]">{cart.restaurant?.name}</div>
              {cart.items.map((it) => (
                <div key={it.id} className="flex justify-between gap-2 text-xs tabular-nums">
                  <span className="text-[#1C1917]">{it.quantity}× {it.name}</span>
                  <span className="text-[#57534E]">₹{it.lineTotalInr}</span>
                </div>
              ))}
              <div className="border-t border-[#F3EFE8] pt-3 space-y-1 text-xs tabular-nums text-[#57534E]">
                <div className="flex justify-between"><span>Subtotal</span><span>₹{cart.subtotalInr}</span></div>
                {cart.discountInr > 0 && (
                  <div className="flex justify-between text-[#2F6F4E]">
                    <span>Voucher ({cart.appliedVoucher?.code})</span>
                    <span>−₹{cart.discountInr}</span>
                  </div>
                )}
                <div className="flex justify-between"><span>Delivery + 5% tax</span><span>₹{cart.deliveryFeeInr + cart.taxInr}</span></div>
                <div className="flex justify-between pt-1 text-sm font-semibold text-[#1C1917]">
                  <span>Total</span><span>₹{cart.totalInr}</span>
                </div>
              </div>
              {cart.budgetExceeded && (
                <p className="text-xs text-[#9A3412]">
                  Above your ₹{cart.budgetInr} budget. Ask Genie: &ldquo;Find something cheaper&rdquo;.
                </p>
              )}
              <button
                onClick={() => void sendMessage('Preview my order')}
                className="w-full rounded-xl bg-[#1C1917] py-2.5 text-xs font-semibold text-white hover:bg-[#342F2B]"
              >
                Preview & Confirm Order
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
