"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Send, ShieldCheck } from "lucide-react";

interface ChatMessageItem {
  id: string;
  senderRole: string;
  content: string;
  createdAt: string;
}

interface OrderChatBoxProps {
  orderId: string;
  currentRole: "STUDENT" | "MERCHANT" | "ADMIN";
}

const STUDENT_QUICK_REPLIES = [
  "Mình đang tới tủ lấy hàng trong 5 phút",
  "Đã lấy kiện, tem niêm phong nguyên vẹn 100%",
  "Đang trên chuyến Metro/Buýt, sắp tới trạm đích",
  "Đã nạp kiện vào tủ đích an toàn rồi ạ!",
];

const ROLE_META: Record<string, { label: string; bubble: string }> = {
  STUDENT: { label: "Sinh viên", bubble: "bg-brand text-white" },
  MERCHANT: { label: "Nhà bán hàng", bubble: "bg-amber-100 text-amber-950" },
  ADMIN: { label: "Điều phối Admin", bubble: "bg-indigo-100 text-indigo-950" },
};

export function OrderChatBox({ orderId, currentRole }: OrderChatBoxProps) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [privacyScrubbed, setPrivacyScrubbed] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const loadMessages = useCallback(async () => {
    const res = await fetch(`/api/orders/${orderId}/messages`, { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setMessages(json.messages ?? []);
      setPrivacyScrubbed(Boolean(json.privacyScrubbed));
    }
  }, [orderId]);

  useEffect(() => {
    void loadMessages();
    const timer = setInterval(() => void loadMessages(), 5000);
    return () => clearInterval(timer);
  }, [loadMessages]);

  async function sendText(content: string) {
    const trimmed = content.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: trimmed }),
      });
      if (res.ok) {
        const json = await res.json();
        setMessages((prev) => [...prev, json.message]);
        setText("");
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-brand-soft border border-emerald-200 px-3 py-2 text-xs text-brand flex items-center gap-1.5 font-medium">
        <ShieldCheck className="h-3.5 w-3.5 text-brand shrink-0" />
        <span>
          {privacyScrubbed
            ? "Dữ liệu liên hệ đã được bảo vệ & ẩn tự động sau khi hoàn tất đơn hàng."
            : "Kênh chat ẩn danh nội bộ Shop – Sinh viên – Admin (bảo mật 100% số điện thoại)."}
        </span>
      </div>

      {/* Messages Feed */}
      <div className="h-60 overflow-y-auto rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2.5 text-xs">
        {messages.length === 0 ? (
          <p className="text-muted-foreground text-center py-10">
            Chưa có tin nhắn. Hãy gửi cập nhật nhanh bên dưới!
          </p>
        ) : (
          messages.map((m) => {
            const isMine = m.senderRole === currentRole;
            const meta = ROLE_META[m.senderRole] ?? {
              label: m.senderRole,
              bubble: "bg-slate-200 text-slate-900",
            };
            return (
              <div key={m.id} className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}>
                <span className="text-xs font-semibold text-muted-foreground mb-0.5 px-1">
                  {meta.label} ·{" "}
                  {new Date(m.createdAt).toLocaleTimeString("vi-VN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 leading-relaxed ${
                    isMine ? "bg-brand text-white rounded-br-sm" : `${meta.bubble} rounded-bl-sm`
                  }`}
                >
                  {m.content}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 4 One-Tap Quick Replies for Students (also helpful shortcuts) */}
      {currentRole === "STUDENT" && (
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Gửi nhanh 1 chạm (Quick Replies)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {STUDENT_QUICK_REPLIES.map((qr) => (
              <button
                key={qr}
                type="button"
                disabled={sending}
                onClick={() => void sendText(qr)}
                className="text-left rounded-full border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 px-3 py-1.5 text-xs font-semibold transition-transform"
              >
                {qr}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input Form */}
      {!privacyScrubbed && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendText(text);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Nhập tin nhắn ẩn danh..."
            className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:border-emerald-500 focus:outline-none"
          />
          <Button type="submit" size="sm" disabled={sending || !text.trim()} className="h-10 px-4">
            <Send className="h-3.5 w-3.5" />
            Gửi
          </Button>
        </form>
      )}
    </div>
  );
}
