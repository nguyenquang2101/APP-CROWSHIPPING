import { PARCEL_LIMITS } from "./hanoi-constants";

// Weight is checked in grams, rounding each parcel up rather than understating a load.
export function loadKg(weights: number[]) {
  return weights.reduce((g, kg) => g + Math.ceil(kg * 1000 - 1e-9), 0) / 1000;
}
export function validLoad(weights: number[]) {
  return (
    weights.length > 0 &&
    weights.every((kg) => Number.isFinite(kg) && kg > 0) &&
    loadKg(weights) <= PARCEL_LIMITS.MAX_WEIGHT_KG
  );
}

// Validate input before a schema parser drops unknown COD fields (including CSV headers).
export function requestsCod(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, item]) => {
    const name = key.replace(/[ _-]/g, "").toLowerCase();
    if (name === "iszerocod" || name === "zerocod") return ![true, 1, "true", "1"].includes(item);
    if (
      [
        "cod",
        "codamount",
        "codamountvnd",
        "codvnd",
        "codvalue",
        "iscod",
        "collectcod",
        "cashondelivery",
        "thuhộ",
        "thuho",
      ].includes(name)
    )
      return ![null, false, 0, "0", "false", ""].includes(item);
    return (
      (name === "extradropoffs" || name === "rows") && Array.isArray(item) && item.some(requestsCod)
    );
  });
}
