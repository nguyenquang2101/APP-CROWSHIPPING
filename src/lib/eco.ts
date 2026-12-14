export const pulseLabels = {
  CLEAR: "Thoáng",
  BUSY: "Hơi đông",
  CROWDED: "Rất đông",
  SPACE: "Còn nhiều ngăn trống",
} as const;
export type PulseValue = keyof typeof pulseLabels;
export type Signal = { value: PulseValue; scope: string; reportedAt: string; votes: number };
export type Ranking = { label: string; orders: number; kg: number };
export type Community = {
  lines: Ranking[];
  leaders: Ranking[];
  clean: number;
  metro: number;
  friends: number;
  start: string;
};
export function routeLabel(o: { transitMode: string; recommendedLine: string }) {
  if (o.transitMode === "BUS") {
    const routes = o.recommendedLine.split("(")[0].match(/\b\d+[a-z]?\b/gi);
    return routes ? "Buýt " + routes.join(" / ") : "Xe buýt";
  }
  return /2A/i.test(o.recommendedLine) ? "Metro 2A" : "Metro 3";
}
export function localDay(d: Date) {
  return new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}
export function weekStart() {
  const date = new Date(localDay(new Date()) + "T00:00:00Z");
  return new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * 86400000 - 7 * 3600000);
}
