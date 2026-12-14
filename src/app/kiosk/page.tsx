import { AppNavbar } from "@/components/AppNavbar";
import LockerConsole from "./LockerConsole";

export const metadata = { title: "Thử mở tủ · UniWay" };

export default function Page() {
  return (
    <>
      <AppNavbar />
      <LockerConsole />
    </>
  );
}
