"use client";
import { RefreshCw } from "lucide-react";
import { Button } from "./button";
export function RetryLoad({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="uw-card mx-auto my-10 max-w-md space-y-3 p-6 text-center">
      <p className="font-semibold">Chưa tải được dữ liệu</p>
      <p className="text-sm text-muted-foreground">Kiểm tra kết nối rồi thử lại nhé.</p>
      <Button onClick={onRetry}>
        <RefreshCw size={16} />
        Thử lại
      </Button>
    </div>
  );
}
