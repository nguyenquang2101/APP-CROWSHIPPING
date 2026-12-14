import { sessionMatches } from "@/lib/auth";
import { AppNavbar } from "@/components/AppNavbar";
import CounterWorkspace from "./CounterWorkspace";

export const metadata = { title: "Điểm ký gửi · UniWay" };

export default function Page() {
  return (
    <>
      <AppNavbar />
      <CounterWorkspace initialAccess={sessionMatches(["PUDO_PARTNER", "ADMIN"])} />
    </>
  );
}
