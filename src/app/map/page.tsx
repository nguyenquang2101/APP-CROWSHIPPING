import { AppNavbar } from "@/components/AppNavbar";
import StationExplorer from "./StationExplorer";

export const metadata = { title: "Bản đồ tủ · UniWay" };

export default function Page() {
  return (
    <>
      <AppNavbar />
      <StationExplorer />
    </>
  );
}
