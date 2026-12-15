"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { EASE_OUT_EXPO, SPRING_SNAPPY } from "@/components/motion/MotionPrimitives";
import {
  Bot,
  X,
  Send,
  Headphones,
  Sparkles,
  FileWarning,
  ShieldCheck,
  Loader2,
  Copy,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";

export interface CopilotDraftIssue {
  issueTitle: string;
  suggestedCategory:
    | "LOCKER_FAULT"
    | "DAMAGED_SEAL"
    | "WEATHER_EMERGENCY"
    | "DELAY_TRANSIT"
    | "WET_BOX"
    | "INNER_DAMAGE";
  draftBody: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  draftIssue?: CopilotDraftIssue | null;
  piiRedacted?: boolean;
  fallback?: boolean;
}

interface UniWayCopilotDrawerProps {
  roleContext: "RECEIVER" | "STUDENT";
  trackingCode?: string;
  trackToken?: string;
  orderId?: string;
  bottomOffsetClass?: string;
  onApplySupportDraft?: (draft: CopilotDraftIssue) => void;
  onEscalateToHuman?: (draft?: CopilotDraftIssue | null) => void;
}

const RECEIVER_STARTERS = [
  "Đơn hàng của tôi đang ở đâu và đã lấy chưa?",
  "Hướng dẫn lối đi & cách mở tủ đích",
  "Tóm tắt báo lỗi kẹt tủ để gửi hỗ trợ",
];

const STUDENT_STARTERS = [
  "Hướng dẫn lối đi & cách mở tủ đơn đang giao",
  "Đơn hàng hiện tại còn hạn giao đến mấy giờ?",
  "Soạn nhanh báo lỗi tủ hỏng gửi điều hành",
];

export function UniWayCopilotDrawer({
  roleContext,
  trackingCode,
  trackToken,
  orderId,
  bottomOffsetClass = "bottom-5 right-5",
  onApplySupportDraft,
  onEscalateToHuman,
}: UniWayCopilotDrawerProps) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      content:
        roleContext === "STUDENT"
          ? "Chào bạn! Tôi có thể tra cứu nhanh đơn bạn đang giao, hướng dẫn đường tới tủ khóa và soạn giúp báo cáo sự cố gửi điều hành."
          : "Chào bạn! Tôi có thể kiểm tra hành trình đơn hàng hiện tại, chỉ đường đến tủ gửi đồ tự động và soạn nhanh yêu cầu hỗ trợ nếu cần.",
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const starters = roleContext === "STUDENT" ? STUDENT_STARTERS : RECEIVER_STARTERS;

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function sendMessage(textRaw: string) {
    const text = textRaw.trim();
    if (!text || sending) return;

    setErrorMsg(null);
    setHandoffNotice(null);
    setInput("");

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
    };

    const nextHistory = [...messages, userMsg]
      .filter((m) => m.id !== "welcome")
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    try {
      const res = await fetch("/api/ai/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          roleContext,
          trackingCode,
          trackToken,
          orderId,
          history: nextHistory.slice(0, -1),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || "Trợ lý AI tạm thời không phản hồi.");
        return;
      }

      const aiMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: json.reply || "Tôi chưa có đủ thông tin để trả lời câu hỏi này.",
        draftIssue: json.draftIssue ?? null,
        piiRedacted: Boolean(json.piiRedacted),
        fallback: Boolean(json.fallback),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch {
      setErrorMsg("Không kết nối được tới Trợ lý AI. Bạn có thể bấm Chuyển nhân viên hỗ trợ.");
    } finally {
      setSending(false);
    }
  }

  function handleEscalate(draft?: CopilotDraftIssue | null) {
    if (onEscalateToHuman) {
      setOpen(false);
      onEscalateToHuman(draft);
      return;
    }
    setHandoffNotice(
      "Tổng đài hỗ trợ UniWay Hà Nội: 1900 6868 (06:00–22:00) hoặc gửi yêu cầu trực tiếp ngay trên trang đơn hàng."
    );
  }

  async function handleCopyDraft(id: string, body: string) {
    try {
      await navigator.clipboard.writeText(body);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <>
      {/* Floating launcher button */}
      {!open && (
        <motion.button
          data-motion=""
          type="button"
          whileHover={reduce ? undefined : { y: -2, scale: 1.02 }}
          whileTap={reduce ? undefined : { scale: 0.96 }}
          transition={SPRING_SNAPPY}
          onClick={() => setOpen(true)}
          data-tour="copilot-launcher"
          aria-label="Mở Trợ lý AI UniWay"
          className={`fixed ${bottomOffsetClass} z-[1005] inline-flex items-center gap-2 rounded-full bg-brand hover:bg-brand-hover text-white px-3.5 sm:px-4 h-12 shadow-glow border border-emerald-600/30 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2`}
        >
          <Bot className="h-5 w-5" strokeWidth={1.9} />
          <span className="hidden sm:inline">Trợ lý AI</span>
        </motion.button>
      )}

      {/* Slide-over Copilot Drawer */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduce ? undefined : { opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[1150] flex justify-end bg-[#0F241D]/35 backdrop-blur-[2px]"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <motion.section
              initial={reduce ? false : { x: "100%" }}
              animate={{ x: 0 }}
              exit={reduce ? undefined : { x: "100%" }}
              transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
              role="dialog"
              aria-modal="true"
              aria-label="Ngăn kéo Trợ lý AI UniWay"
              className="flex h-full w-full max-w-md flex-col bg-white border-l border-border shadow-2xl"
            >
              {/* Header with mandatory AI transparency label */}
              <header className="flex items-center justify-between gap-3 border-b border-border bg-background px-4 py-3.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand border border-emerald-200/80">
                    <Bot className="h-5 w-5" strokeWidth={1.9} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      Trợ lý AI UniWay • Hỗ trợ tự động
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {trackingCode
                        ? `Đang hỗ trợ đơn ${trackingCode}`
                        : roleContext === "STUDENT"
                          ? "Hỗ trợ lộ trình & tủ gửi đồ"
                          : "Tra cứu hành trình & hướng dẫn nhận tủ"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Đóng Trợ lý AI"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-white text-muted-foreground hover:text-foreground shrink-0"
                >
                  <X className="h-4 w-4" strokeWidth={1.9} />
                </button>
              </header>

              {/* Safety & Privacy note */}
              <div className="flex items-center gap-2 border-b border-border bg-brand-soft/65 px-4 py-2 text-xs text-brand">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
                <span>
                  Tự động ẩn email/SĐT cá nhân. Trợ lý chỉ đọc đơn của bạn, không tự mở tủ hay xử lý
                  ví.
                </span>
              </div>

              {/* 3 one-tap starter question pills */}
              <div className="border-b border-border bg-white px-4 py-2.5">
                <p className="text-[11px] font-semibold text-muted-foreground mb-1.5 flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-brand" strokeWidth={1.9} />
                  Câu hỏi gợi ý 1 chạm
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {starters.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendMessage(q)}
                      className="rounded-xl border border-border bg-background hover:bg-brand-soft hover:border-emerald-300 hover:text-brand px-2.5 py-1.5 text-left text-xs font-medium text-foreground disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              {/* Chat message list */}
              <div
                ref={scrollRef}
                className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-background"
              >
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                        msg.role === "user"
                          ? "bg-brand text-white shadow-sm"
                          : "bg-white text-foreground border border-border shadow-card"
                      }`}
                    >
                      {msg.content}
                    </div>

                    {msg.piiRedacted && (
                      <span className="mt-1 text-[11px] text-muted-foreground">
                        Đã tự động che thông tin liên hệ cá nhân để bảo mật.
                      </span>
                    )}

                    {msg.draftIssue && (
                      <div className="mt-2 w-full max-w-[92%] rounded-xl border border-amber-200 bg-[#FEF9E7] p-3 text-xs space-y-2">
                        <div className="flex items-center gap-1.5 font-semibold text-[#B45309]">
                          <FileWarning className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                          <span>{msg.draftIssue.issueTitle}</span>
                        </div>
                        <p className="text-foreground whitespace-pre-line leading-relaxed bg-white/85 rounded-lg p-2 border border-amber-200/70">
                          {msg.draftIssue.draftBody}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {onApplySupportDraft && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setOpen(false);
                                onApplySupportDraft(msg.draftIssue!);
                              }}
                              className="h-9 text-xs"
                            >
                              Điền vào mẫu báo lỗi
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void handleCopyDraft(msg.id, msg.draftIssue!.draftBody)
                            }
                            className="h-9 text-xs bg-white"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-brand" />
                                Đã sao chép
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                Sao chép nội dung
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {sending && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground pl-1">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
                    <span>Trợ lý đang tra cứu dữ liệu đơn hàng...</span>
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-xl border border-red-200 bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                    {errorMsg}
                  </div>
                )}

                {handoffNotice && (
                  <div className="rounded-xl border border-emerald-200 bg-brand-soft px-3 py-2.5 text-xs text-brand leading-relaxed">
                    {handoffNotice}
                  </div>
                )}
              </div>

              {/* Footer: Input + Escalate to human button */}
              <footer className="border-t border-border bg-white p-3.5 space-y-2.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage(input);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    maxLength={500}
                    placeholder="Nhập câu hỏi về đơn hàng hoặc tủ gửi đồ..."
                    className="uw-field h-11 flex-1 text-base sm:text-sm"
                  />
                  <Button
                    type="submit"
                    disabled={sending || !input.trim()}
                    className="h-11 px-4 shrink-0"
                    aria-label="Gửi câu hỏi"
                  >
                    <Send className="h-4 w-4" strokeWidth={1.9} />
                  </Button>
                </form>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const lastDraft = [...messages]
                      .reverse()
                      .find((m) => m.draftIssue)?.draftIssue;
                    handleEscalate(lastDraft ?? null);
                  }}
                  className="w-full min-h-[44px] text-xs font-semibold"
                >
                  <Headphones className="h-4 w-4 text-brand" strokeWidth={1.9} />
                  <span>Chuyển nhân viên hỗ trợ</span>
                </Button>
              </footer>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
