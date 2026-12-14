import { sessionMatches } from "@/lib/auth";
import { AppNavbar } from "@/components/AppNavbar";
import AdminWorkspace from "./AdminWorkspace";

export const metadata = { title: "Quản trị · UniWay" };

export default function Page() {
  return (
    <>
      <AppNavbar />
      <AdminWorkspace initialAccess={sessionMatches(["ADMIN"])} />
    </>
  );
}
