"use client";
import { useEffect, useState } from "react";
import { Check, Trophy, Leaf, Medal, Download, Copy } from "lucide-react";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { Button } from "@/components/ui/button";
import { RetryLoad } from "@/components/ui/RetryLoad";
import type { Community, Ranking } from "@/lib/eco";
import type { StudentDashboardData } from "./types";

export function GreenCommunity({ data }: { data: StudentDashboardData }) {
  const [info, setInfo] = useState<Community | null>(null);
  const [error, setError] = useState(false);
  const [reload, retry] = useState(0);
  const [group, choose] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setError(false);
    fetch("/api/student/community", { cache: "no-store", signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const result = await res.json();
        if (!ctrl.signal.aborted) setInfo(result);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, [reload]);
  if (error) return <RetryLoad onRetry={() => retry((x) => x + 1)} />;
  if (!info) return <div className="uw-card h-64 animate-pulse p-5">Đang tải bảng xanh…</div>;
  const quests: [string, number, number][] = [
    ["Giao 3 đơn không gặp sự cố", info.clean, 3],
    ["Giao một đơn bằng Metro", info.metro, 1],
    ["Mời một bạn cùng trường đăng ký", info.friends, 1],
  ];
  const areas: Ranking[] = data.areaLeaderboard
    .map((a) => ({ label: a.shortName, orders: a.totalOrders, kg: a.totalCo2Kg }))
    .sort((a, b) => b.orders - a.orders || b.kg - a.kg);
  const rows = [areas, info.lines, info.leaders][group];
  return (
    <div className="grid items-start gap-4 md:grid-cols-[0.85fr_1.15fr]">
      <section className="uw-card space-y-5 p-5">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Leaf size={20} className="text-brand" />
          Nhiệm vụ tuần
        </h2>
        <p className="text-xs text-muted-foreground">
          Từ {new Date(info.start).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} ·
          Làm mới mỗi thứ Hai
        </p>
        {quests.map(([label, n, goal]) => (
          <div key={label}>
            <div className="mb-2 flex items-center gap-2 text-sm font-medium">
              {n >= goal && <Check className="text-brand" size={18} />}
              {label}
              <span className="ml-auto text-brand">
                {Math.min(n, goal)}/{goal}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={label}
              aria-valuenow={Math.min(n, goal)}
              aria-valuemax={goal}
              className="h-2 overflow-hidden rounded-full bg-slate-100"
            >
              <div
                className="h-full origin-left rounded-full bg-brand transition-transform"
                style={{ transform: "scaleX(" + Math.min(1, n / goal) + ")" }}
              />
            </div>
          </div>
        ))}
        <p className="border-t pt-4 text-sm">
          Mã mời của bạn ·{" "}
          <b className="text-brand">
            {data.referralSummary?.referralCode || data.user.referralCode || "Chưa có mã"}
          </b>
        </p>
      </section>
      <section className="uw-card space-y-4 p-5">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Trophy className="text-amber-700" size={20} />
          Bảng xếp hạng xanh
        </h2>
        <div className="flex rounded-xl bg-slate-100 p-1">
          {["Cụm trường", "Tuyến", "Sinh viên"].map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={group === i}
              onClick={() => choose(i)}
              className="min-h-11 flex-1 rounded-lg text-xs font-semibold aria-pressed:bg-white aria-pressed:text-brand aria-pressed:shadow-sm"
            >
              {label}
            </button>
          ))}
        </div>
        {rows.map(({ label, orders, kg }, i) => (
          <div key={label} className="flex items-center gap-3 border-b pb-3 text-sm">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft font-semibold text-brand">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <b>{label}</b>
              {label === data.user.campusArea && (
                <span className="block text-xs text-brand">Cụm của bạn</span>
              )}
            </div>
            <div className="text-right font-semibold">
              {orders} đơn
              <div className="text-xs font-normal text-muted-foreground">
                {kg.toLocaleString("vi-VN", { maximumFractionDigits: 2 })} kg CO₂
              </div>
            </div>
          </div>
        ))}
        {!rows.length && <p>Chưa có đơn hoàn tất.</p>}
        <p className="text-xs text-muted-foreground">
          {group === 1
            ? "Tính theo đơn đã đến điểm trả. Mục Xe buýt gồm tất cả các tuyến buýt."
            : "Tổng tích lũy · Xếp theo số đơn, sau đó theo lượng CO₂ giảm được."}
        </p>
      </section>
    </div>
  );
}

export function Achievement({ data }: { data: StudentDashboardData }) {
  const [image, setImage] = useState(""),
    [message, notify] = useState(""),
    [busy, setBusy] = useState(false);
  const { user } = data;
  const tier = user.trustTier === "GOLD" ? "Vàng" : user.trustTier === "SILVER" ? "Bạc" : "Đồng";
  const rawReferralCode = user.referralCode || data.referralSummary?.referralCode || "";
  const code = rawReferralCode || "Chưa có mã";
  const kg = user.totalCo2Saved.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  const text =
    "UniWay · " +
    user.completedOrders +
    " đơn xanh · Giảm " +
    kg +
    " kg CO₂ · Hạng " +
    tier +
    " · Mã mời " +
    code;
  async function create() {
    setBusy(true);
    notify("");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 720;
      const c = canvas.getContext("2d");
      if (!c) throw Error();
      await document.fonts.ready;
      const font = getComputedStyle(document.body).fontFamily;
      const line = (s: string, x: number, y: number, size: number, color = "#fff", max = 950) => {
        c.font = "700 " + size + "px " + font;
        c.fillStyle = color;
        c.fillText(s, x, y, max);
      };
      c.fillStyle = "#065f46";
      c.fillRect(0, 0, 1080, 720);
      c.beginPath();
      c.arc(947, 48, 207, 0, Math.PI * 2);
      c.fillStyle = "#047857";
      c.fill();
      c.fillStyle = "#fde68a";
      c.beginPath();
      c.arc(923, 112, 48, 0, Math.PI * 2);
      c.fill();
      line("UniWay   /   HÀ NỘI", 64, 91, 32, "#a7f3d0");
      line("Những chuyến đi xanh", 64, 191, 64);
      line(String(user.completedOrders), 64, 348, 106, "white", 415);
      line(kg, 550, 348, 106, "#fef3c7", 455);
      line("đơn đã giao", 64, 404, 34);
      line("kg CO₂ đã giảm", 550, 404, 34);
      c.strokeStyle = "#a7f3d0";
      c.lineWidth = 9;
      c.lineJoin = "round";
      c.beginPath();
      c.moveTo(65, 512);
      c.lineTo(366, 512);
      c.lineTo(426, 464);
      c.lineTo(1010, 464);
      c.stroke();
      for (const [x, y] of [
        [80, 512],
        [320, 512],
        [550, 464],
        [780, 464],
        [1000, 464],
      ]) {
        c.beginPath();
        c.arc(x, y, 13, 0, Math.PI * 2);
        c.fillStyle = "white";
        c.fill();
        c.stroke();
      }
      c.fillStyle = "#ecfdf5";
      c.fillRect(0, 570, 1080, 150);
      line("Uy tín · " + tier, 64, 663, 37, "#065f46", 410);
      line("Mã mời · " + code, 550, 663, 34, "#065f46", 460);
      setImage(canvas.toDataURL("image/png"));
    } catch {
      notify("Chưa tạo được ảnh. Hãy thử lại.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="outline" disabled={busy} onClick={create}>
        <Medal size={18} />
        {busy ? "Đang tạo ảnh…" : "Tạo Thẻ Thành Tích Xanh"}
      </Button>
      {!image && message && <p role="status">{message}</p>}
      <ResponsiveSheet
        open={!!image}
        title="Thẻ thành tích xanh"
        onClose={() => {
          setImage("");
          notify("");
        }}
      >
        {image && <img src={image} alt={text} width={1080} height={720} className="rounded-2xl" />}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild>
            <a download="UniWay-thanh-tich.png" href={image}>
              <Download size={16} />
              Tải ảnh PNG
            </a>
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              try {
                const shareLink = rawReferralCode
                  ? `${location.origin}/login?ref=${encodeURIComponent(rawReferralCode)}`
                  : `${location.origin}/login`;
                await navigator.clipboard.writeText(`${text} · ${shareLink}`);
                notify("Đã sao chép lời chia sẻ.");
              } catch {
                notify(text);
              }
            }}
          >
            <Copy size={16} />
            Sao chép chia sẻ
          </Button>
        </div>
        <p role="status" className="mt-3 select-text break-words text-sm">
          {message}
        </p>
      </ResponsiveSheet>
    </>
  );
}
