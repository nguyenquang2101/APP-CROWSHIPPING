import { AppNavbar } from "@/components/AppNavbar";
import TrackLookup from "./TrackLookup";

export const metadata = { title: "Tra cứu đơn · UniWay" };

export default function Page() {
  return (
    <>
      <AppNavbar />
      <TrackLookup />
    </>
  );
}
