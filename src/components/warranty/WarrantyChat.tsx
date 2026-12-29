"use client";

import { useState, useRef, useEffect } from "react";
import { api } from "@/lib/api";

type ChatReply = {
  conversationId?: string;
  reply: string;
  options?: string[];
  photoRequest?: { max: number } | null;
};
import { Send, Bot, User, Loader2, Plus } from "lucide-react";
import PromptSuggestions from "./PromptSuggestions";
import PhotoRequestCard from "./PhotoRequestCard";

// The portal assistant may point to the homeowner's manual as [label](/warranty/manual#section).
// Only that path becomes a link; any other Markdown link stays plain text.
const MANUAL_LINK_RE = /\[([^\]\n]{1,80})\]\((\/warranty\/manual(?:#[a-z-]{1,30})?)\)/g;

function withManualLinks(text: string) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MANUAL_LINK_RE)) {
    parts.push(text.slice(last, m.index));
    parts.push(
      <a key={m.index} href={m[2]} target="_blank" rel="noopener" className="font-medium underline underline-offset-2">
        {m[1]}
      </a>,
    );
    last = m.index + m[0].length;
  }
  if (!parts.length) return text;
  parts.push(text.slice(last));
  return parts;
}

interface Message {
  id: string;
  role: "user" | "agent";
  content: string;
  /** Set on the turn the agent asks for photos before filing. */
  photoRequest?: { max: number } | null;
}

interface WarrantyChatProps {
  companyId: string;
  themeColor?: string;
  botName?: string;
  logoUrl?: string;
  /** A person avatar for the assistant; shown instead of the logo when set. */
  avatarUrl?: string;
  tagline?: string;
  homeownerId?: string;
  isWidget?: boolean;
}

function AgentAvatar({
  logoUrl,
  avatarUrl,
  botName,
  themeColor,
  size = 24,
}: {
  logoUrl?: string;
  avatarUrl?: string;
  botName: string;
  themeColor: string;
  size?: number;
}) {
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={botName}
        className="rounded-full object-cover shrink-0"
        style={{ width: size, height: size }}
      />
    );
  }
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={botName}
        className="rounded-full object-contain bg-white shrink-0"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="rounded-full flex items-center justify-center shrink-0 text-white"
      style={{ width: size, height: size, backgroundColor: themeColor }}
    >
      <Bot size={Math.round(size * 0.58)} />
    </div>
  );
}

export default function WarrantyChat({
  companyId,
  themeColor = "#00729e",
  botName = "Warranty Assistant",
  logoUrl,
  avatarUrl,
  tagline = "Tell me what's going on with your home, and I'll help you resolve it or submit a warranty request.",
  homeownerId,
  isWidget = false,
}: WarrantyChatProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [options, setOptions] = useState<string[]>([]);

  const [conversationId, setConversationId] = useState<string | null>(null);

  // The portal goes through the session so the server knows who is logged in;
  // the embed has only a companyId and treats every visitor as a homeowner.
  const chatEndpoint = isWidget ? "/api/public/warranty/chat" : "/api/warranty/chat";

  const hasUserMessages = messages.some((m) => m.role === "user");

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  const sendMessage = async (text: string, { photoStepDone = false }: { photoStepDone?: boolean } = {}) => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;
    if (!companyId) {
      console.error("[WarrantyChat] No companyId — refusing to send.");
      return;
    }

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: trimmed,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    // The question has been answered, so its choices go before the reply lands.
    setOptions([]);
    setIsLoading(true);

    try {
      const data = await api.post<ChatReply>(chatEndpoint, {
        companyId,
        conversationId,
        message: userMessage.content,
        homeownerId,
        photoStepDone,
      });

      if (data.conversationId && data.conversationId !== conversationId) {
        setConversationId(data.conversationId);
      }

      setOptions(Array.isArray(data.options) ? data.options : []);

      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: "agent",
          content: data.reply,
          photoRequest: data.photoRequest || null,
        },
      ]);
    } catch (error) {
      console.error("Chat error:", error);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: "agent",
          content: "Sorry, I'm having trouble connecting right now. Please try again.",
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  return (
    <div className={`relative overflow-hidden flex flex-col w-full h-full bg-white dark:bg-[#020617] ${isWidget ? "" : "rounded-3xl border border-[#dbe8ef] dark:border-slate-800 shadow-sm"}`}>
      {/* Header */}
      <div
        className="flex items-center gap-3 px-4 py-3 border-b border-[#eef3f6] dark:border-slate-800 shrink-0 text-white"
        style={{ backgroundColor: themeColor }}
      >
        <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center overflow-hidden shrink-0">
          {avatarUrl ? (
            <img src={avatarUrl} alt={botName} className="w-full h-full object-cover" />
          ) : logoUrl ? (
            <img src={logoUrl} alt={botName} className="w-full h-full object-contain bg-white" />
          ) : (
            <Bot className="w-5 h-5 text-white" />
          )}
        </div>
        <div className="min-w-0">
          <h2 className="font-semibold text-sm truncate">{botName}</h2>
          <p className="text-xs text-white/80">Online</p>
        </div>

        {/* Starts over: clears the thread and drops the conversation id, so the
            next message opens a new conversation on the server. */}
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              setConversationId(null);
              setInput("");
              setOptions([]);
            }}
            aria-label="Start a new conversation"
            title="New conversation"
            className="ml-auto w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-white/90 hover:text-white hover:bg-white/15 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <Plus className="w-4.5 h-4.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 bg-[#f7fbfd] dark:bg-[#020617]">
        <div className="flex flex-col justify-end min-h-full p-4 gap-4">
          {/* Branding splash */}
          <div
            className={`flex flex-col items-center text-center px-6 ${
              hasUserMessages ? "pb-2" : "my-auto"
            }`}
          >
            <AgentAvatar logoUrl={logoUrl} avatarUrl={avatarUrl} botName={botName} themeColor={themeColor} size={56} />
            <h3 className="mt-3 text-base font-semibold text-[#0e2438] dark:text-slate-100">
              {botName}
            </h3>
            <p className="mt-1 max-w-xs text-xs text-[#7890a3] dark:text-slate-400">
              {tagline}
            </p>
          </div>

          {messages.map((msg) => (
            <div key={msg.id} className="flex flex-col gap-2">
            <div
              className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div className={`flex max-w-[85%] ${msg.role === "user" ? "flex-row-reverse" : "flex-row"} items-end gap-2`}>
                {msg.role === "user" ? (
                  <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 bg-[#e4eef3] dark:bg-slate-700 text-[#3d5468] dark:text-slate-300">
                    <User size={14} />
                  </div>
                ) : (
                  <AgentAvatar logoUrl={logoUrl} avatarUrl={avatarUrl} botName={botName} themeColor={themeColor} />
                )}
                <div
                  className={`px-4 py-2 rounded-2xl text-sm whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "bg-[#e4eef3] dark:bg-slate-800 text-[#0e2438] dark:text-slate-100 rounded-br-sm"
                      : "bg-white dark:bg-slate-900 border border-[#eef3f6] dark:border-slate-800 text-[#0e2438] dark:text-slate-200 shadow-sm rounded-bl-sm"
                  }`}
                >
                  {msg.role === "agent" ? withManualLinks(msg.content) : msg.content}
                </div>
              </div>
            </div>
            {/* Only while it is the latest turn: once the homeowner answers,
                the agent has moved on and the card would be stale. */}
            {msg.photoRequest && msg.id === messages[messages.length - 1]?.id && (
              <PhotoRequestCard
                companyId={companyId}
                endpoint={chatEndpoint}
                conversationId={conversationId}
                max={msg.photoRequest.max}
                themeColor={themeColor}
                disabled={isLoading}
                onFinish={(count) =>
                  sendMessage(
                    count
                      ? `I've added ${count} photo${count === 1 ? "" : "s"}.`
                      : "I can't take photos right now.",
                    { photoStepDone: true },
                  )
                }
              />
            )}
            </div>
          ))}
          {isLoading && (
            <div className="flex justify-start">
              <div className="flex items-end gap-2">
                <AgentAvatar logoUrl={logoUrl} avatarUrl={avatarUrl} botName={botName} themeColor={themeColor} />
                <div className="px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-[#eef3f6] dark:border-slate-800 rounded-bl-sm shadow-sm flex gap-1">
                  <span className="w-2 h-2 bg-[#7890a3] rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                  <span className="w-2 h-2 bg-[#7890a3] rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                  <span className="w-2 h-2 bg-[#7890a3] rounded-full animate-bounce"></span>
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input Form */}
      <div className="p-3 bg-white dark:bg-[#020617] border-t border-[#eef3f6] dark:border-slate-800 shrink-0">
        {/* Only the choices the agent just offered — no starter prompts; homeowners know their problem. */}
        {options.length > 0 && (
          <PromptSuggestions
            title="Choose one"
            items={options}
            onSelect={sendMessage}
            disabled={!companyId || isLoading}
          />
        )}
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your message..."
            className="flex-1 bg-[#f7fbfd] dark:bg-slate-900 border border-[#dbe8ef] dark:border-slate-800 rounded-full px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:border-transparent dark:text-white"
            style={{ "--tw-ring-color": themeColor } as React.CSSProperties}
            disabled={!companyId}
          />
          <button
            type="submit"
            disabled={!companyId || !input.trim() || isLoading}
            className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            style={{ backgroundColor: themeColor }}
          >
            {isLoading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} className="ml-0.5" />}
          </button>
        </form>
      </div>
    </div>
  );
}
