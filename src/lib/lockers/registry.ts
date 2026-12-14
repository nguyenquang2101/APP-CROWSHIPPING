import { ViettelSmartBoxAdapter } from "./viettel-smartbox.adapter";
import { VnPostSmartAdapter } from "./vnpost-postsmart.adapter";
import { SantaPocketAdapter } from "./santapocket.adapter";
import { PudoCounterAdapter } from "./pudo-counter.adapter";
import type {
  LockerProviderAdapter,
  LockerProviderCode,
  StationIntegrationMode,
} from "./types";

const adapters: Record<LockerProviderCode, LockerProviderAdapter> = {
  VIETTEL_SMARTBOX: new ViettelSmartBoxAdapter(),
  VNPOST_POSTSMART: new VnPostSmartAdapter(),
  SANTAPOCKET: new SantaPocketAdapter(),
  UNIWAY_PUDO: new PudoCounterAdapter(),
};

/**
 * Resolves the unified LockerProviderAdapter for any station based on its provider & integrationMode.
 */
export function getLockerAdapter(
  provider?: string | null,
  integrationMode?: StationIntegrationMode | string | null
): LockerProviderAdapter {
  if (integrationMode === "PUDO_COUNTER" || provider === "UNIWAY_PUDO") {
    return adapters.UNIWAY_PUDO;
  }
  if (provider === "VNPOST_POSTSMART") {
    return adapters.VNPOST_POSTSMART;
  }
  if (provider === "SANTAPOCKET") {
    return adapters.SANTAPOCKET;
  }
  return adapters.VIETTEL_SMARTBOX;
}

export * from "./types";
