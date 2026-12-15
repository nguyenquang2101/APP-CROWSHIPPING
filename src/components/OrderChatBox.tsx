"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Send, ShieldCheck } from "lucide-react";
import { deliveryMessageError, internalOrderMessageError } from "@/lib/delivery-chat";

interface ChatMessage {
  id: string;
  senderRole: string;
  content: string;
  createdAt: string;
  isRead?: boolean;
}

type OrderChatBoxProps = { orderId: string } & (
  | { currentRole: "STUDENT" | "MERCHANT" | "ADMIN"; delivery?: false }
  | { currentRole: "STUDENT"; delivery: true }
  | { currentRole: "RECIPIENT"; delivery: true; recipientToken: string }
);
const labels: Record<string, string> = {
  STUDENT: "Sinh viên",
  MERCHANT: "Cửa hàng",
  ADMIN: "Điều phối",
  RECIPIENT: "Người nhận",
};
const studentReplies = [
  "Mình đang đến điểm lấy.",
  "Mình đã lấy hàng, tem còn nguyên.",
  "Mình đang trên đường đến tủ đích.",
  "Mình sẽ báo khi đến nơi.",
];
const recipientReplies = ["Bạn dự kiến đến lúc nào?", "Nhắn mình khi đến tủ nhé.", "Cảm ơn bạn!"];
const merchantReplies = [
  "Shop đã dán kỹ tem niêm phong, gói hàng gọn nhẹ.",
  "Cảm ơn bạn, nhờ bạn đặt ngay ngắn vào ngăn tủ nhé!",
  "Nếu ngăn tủ kẹt chốt bạn nhắn ngay trên đây nhé.",
];

function messageId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function OrderChatBox(props: OrderChatBoxProps) {
  const { orderId, delivery, currentRole } = props;
  const token = currentRole === "RECIPIENT" ? props.recipientToken : undefined;
  const endpoint =
    "/api/orders/" + encodeURIComponent(orderId) + (delivery ? "/delivery-chat" : "/messages");
  const replies =
    currentRole === "STUDENT"
      ? studentReplies
      : currentRole === "RECIPIENT"
        ? recipientReplies
        : currentRole === "MERCHANT"
          ? merchantReplies
          : [];
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");
  const [closed, setClosed] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const thread = useRef<string>();
  const pending = useRef<{ content: string; requestId: string }>();
  const version = useRef(0);
  const stick = useRef(true);

  const load = useCallback(async () => {
    const seq = ++version.current;
    try {
      const res = await fetch(endpoint, {
        cache: "no-store",
        headers: token ? { "X-Recipient-Token": token } : {},
      });
      const json = await res.json();
      if (seq !== version.current) return;
      if (!res.ok) {
        if ([401, 403, 404, 409].includes(res.status)) {
          setClosed(true);
          setMessages([]);
        }
        throw Error(json.error || "Chưa tải được tin nhắn.");
      }
      if (delivery && thread.current && thread.current !== json.thread) {
        setClosed(true);
        setMessages([]);
        setError("Người giao đã thay đổi. Mở lại để nhắn với sinh viên mới.");
        return;
      }
      thread.current = json.thread;
      const rows: ChatMessage[] = json.messages;
      setMessages(rows);
      setError("");
      setClosed(!!json.privacyScrubbed);
      if (delivery && !document.hidden) {
        const ids = rows.filter((m) => !m.isRead && m.senderRole !== currentRole).map((m) => m.id);
        if (ids.length) {
          const read = await fetch(endpoint, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { "X-Recipient-Token": token } : {}),
            },
            body: JSON.stringify({ ids }),
          });
          if (read.ok && currentRole === "STUDENT")
            window.dispatchEvent(new Event("uniway:notifications-refresh"));
        }
      }
    } catch (err) {
      if (seq === version.current)
        setError(
          err instanceof Error && !(err instanceof TypeError)
            ? err.message
            : "Mất kết nối với hộp thư.",
        );
    } finally {
      if (seq === version.current) setLoading(false);
    }
  }, [currentRole, delivery, endpoint, token]);

  useEffect(() => {
    if (closed || sending) return;
    void load();
    const poll = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(poll, 5000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      version.current++;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [closed, sending, load]);
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    if (stick.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [lastId]);

  async function submit() {
    const content = text.trim();
    if (!content || sending || closed) return;
    const issue = delivery
      ? deliveryMessageError(content)
      : internalOrderMessageError(content, currentRole);
    if (issue) {
      setSendError(issue);
      return;
    }
    setSending(true);
    setSendError("");
    try {
      if (delivery && pending.current?.content !== content)
        pending.current = { content, requestId: messageId() };
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["X-Recipient-Token"] = token;
      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          content,
          thread: thread.current,
          requestId: pending.current?.requestId,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setSendError(result.error || "Chưa gửi được tin nhắn.");
        return;
      }
      pending.current = undefined;
      stick.current = true;
      setMessages((previous) =>
        previous.some((m) => m.id === result.message.id) ? previous : [...previous, result.message],
      );
      setText("");
    } catch {
      setSendError("Chưa xác nhận được tin nhắn. Hãy thử gửi lại.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 rounded-xl bg-brand-soft p-3 text-xs font-medium text-brand-hover">
        <ShieldCheck size={16} className="shrink-0" />
        {delivery
          ? "Chỉ nhắn về chuyến giao. Giữ kín mã mở tủ và thông tin liên hệ."
          : "Trao đổi nội bộ giữa cửa hàng, sinh viên và điều phối."}
      </p>
      <div
        role="log"
        aria-label="Tin nhắn theo đơn"
        aria-busy={loading}
        ref={feed}
        onScroll={(e) => {
          const box = e.currentTarget;
          stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
        className="h-[30dvh] min-h-36 max-h-80 space-y-3 overflow-y-auto rounded-xl border bg-background p-3"
      >
        {loading ? (
          <p role="status">Đang tải tin nhắn…</p>
        ) : !error && !messages.length ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Chưa có tin nhắn.</p>
        ) : null}
        {messages.map((m) => {
          const mine = m.senderRole === currentRole;
          return (
            <div key={m.id} className={"flex flex-col " + (mine ? "items-end" : "items-start")}>
              <span className="mb-1 px-1 text-xs text-muted-foreground">
                {mine ? "Bạn" : (labels[m.senderRole] ?? "UniWay")} ·{" "}
                {new Date(m.createdAt).toLocaleTimeString("vi-VN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
              <p
                className={
                  "max-w-[88%] rounded-2xl px-3 py-2 text-sm [overflow-wrap:anywhere] " +
                  (mine ? "rounded-br-sm bg-brand text-white" : "rounded-bl-sm border bg-white")
                }
              >
                {m.content}
              </p>
            </div>
          );
        })}
      </div>
      {error && (
        <div role="alert" className="text-sm text-red-700">
          {error}{" "}
          {!closed && (
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Thử lại
            </Button>
          )}
        </div>
      )}
      {closed && !error && (
        <p role="status" className="text-sm">
          Đơn đã đóng, cuộc trò chuyện đã kết thúc.
        </p>
      )}
      {!closed && (
        <>
          {replies.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap">
              {replies.map((reply) => (
                <Button
                  key={reply}
                  size="sm"
                  variant="outline"
                  disabled={sending}
                  className="h-auto min-h-10 shrink-0 whitespace-nowrap rounded-2xl px-3 py-1.5 text-left text-xs text-brand-hover"
                  onClick={() => {
                    setText(reply);
                    setSendError("");
                  }}
                >
                  {reply}
                </Button>
              ))}
            </div>
          )}
          <form
            className="sticky bottom-0 flex gap-2 bg-white py-1"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <input
              className="uw-field min-w-0 flex-1"
              type="text"
              aria-label="Nội dung tin nhắn"
              placeholder="Nhập tin nhắn…"
              maxLength={500}
              value={text}
              disabled={sending}
              onChange={(e) => {
                setText(e.target.value);
                setSendError("");
              }}
            />
            <Button type="submit" disabled={loading || sending || !text.trim() || !!error}>
              <Send size={16} />
              {sending ? "Đang gửi…" : "Gửi"}
            </Button>
          </form>
          {sendError && (
            <p role="alert" className="text-sm text-red-700">
              {sendError}
            </p>
          )}
        </>
      )}
    </div>
  );
}
