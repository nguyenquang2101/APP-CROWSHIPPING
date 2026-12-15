"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fromRecipient } from "@/lib/delivery-chat";
import {
  Bell,
  CheckCheck,
  Wallet,
  PackageCheck,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  Box,
} from "lucide-react";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  order?: { trackingCode: string } | null;
  orderId?: string | null;
  isRead: boolean;
  createdAt: string;
}

function getNotifIcon(type: string) {
  switch (type) {
    case "DEPOSIT_PAID":
    case "WALLET_REWARD":
    case "WITHDRAWAL_DECISION":
      return <Wallet className="h-4 w-4 text-brand shrink-0" />;
    case "ORDER_MATCHED":
      return <PackageCheck className="h-4 w-4 text-blue-600 shrink-0" />;
    case "ORDER_DROPPED_DEST":
      return <Box className="h-4 w-4 text-teal-600 shrink-0" />;
    case "KYC_DECISION":
      return <ShieldCheck className="h-4 w-4 text-indigo-600 shrink-0" />;
    case "INCIDENT_UPDATE":
      return <ShieldAlert className="h-4 w-4 text-amber-800 shrink-0" />;
    default:
      return <Sparkles className="h-4 w-4 text-brand shrink-0" />;
  }
}

export function NotificationBell({ userKey }: { userKey: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.notifications ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch {
      // ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadNotifications();
      }
    }, 10000);
    const onRefresh = () => {
      void loadNotifications();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadNotifications();
      }
    };
    window.addEventListener("uniway:notifications-refresh", onRefresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      window.removeEventListener("uniway:notifications-refresh", onRefresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loadNotifications, userKey]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", handleOutside);
      window.addEventListener("keydown", handleEscape);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  async function mark(item?: NotificationItem) {
    if (saving) return;
    setSaving(true);
    setNotice("");
    try {
      if (!item?.isRead) {
        const res = await fetch("/api/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item ? { id: item.id } : { markAll: true }),
        });
        if (!res.ok) throw Error();
        setUnreadCount((await res.json()).unreadCount);
        setItems((prev) =>
          prev.map((n) => (!item || n.id === item.id ? { ...n, isRead: true } : n)),
        );
      }
      const code = item?.order?.trackingCode;
      if (code) {
        setOpen(false);
        if (item.type === fromRecipient && item.orderId) {
          router.push("/student?chat=" + encodeURIComponent(item.orderId));
          return;
        }
        router.push(
          item.type === "ROUTE_MATCH"
            ? "/student?order=" +
                encodeURIComponent(item.orderId || "") +
                "&code=" +
                encodeURIComponent(code)
            : "/track/" + encodeURIComponent(code),
        );
      }
    } catch {
      setNotice("Chưa đánh dấu được. Hãy thử lại.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications();
        }}
        title="Thông báo"
        aria-label="Thông báo"
        aria-expanded={open}
        aria-haspopup="true"
        className="relative h-10 w-10 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-transform"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-xs font-extrabold flex items-center justify-center shadow-sm">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed right-3 mt-2 w-[calc(100vw-24px)] sm:absolute sm:right-0 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
            <div>
              <p className="text-xs font-bold text-slate-900">Thông báo UniWay</p>
              <p className="text-xs text-muted-foreground">
                {unreadCount > 0 ? `${unreadCount} chưa đọc` : "Bạn đã xem hết thông báo"}
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void mark()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Đánh dấu đã đọc
              </button>
            )}
          </div>

          {notice && (
            <p role="alert" className="p-3 text-xs text-red-800">
              {notice}
            </p>
          )}
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8">
                Chưa có thông báo nào.
              </p>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={saving || (item.isRead && !item.order)}
                  onClick={() => void mark(item)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-2.5 transition-transform hover:bg-slate-50 ${
                    item.isRead ? "bg-white" : "bg-emerald-50/50"
                  }`}
                >
                  <div className="mt-0.5">{getNotifIcon(item.type)}</div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={`text-xs leading-snug ${
                          item.isRead ? "font-semibold text-slate-700" : "font-bold text-slate-900"
                        }`}
                      >
                        {item.title}
                      </p>
                      {!item.isRead && (
                        <span className="h-2 w-2 rounded-full bg-red-500 shrink-0 mt-1" />
                      )}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.message}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(item.createdAt).toLocaleString("vi-VN")}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
