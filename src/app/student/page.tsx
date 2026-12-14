import { sessionMatches } from "@/lib/auth";
import { AppNavbar } from "@/components/AppNavbar";
import StudentPortal from "./StudentPortal";

export const dynamic = "force-dynamic";
export const metadata = { title: "Giao hàng tiện đường · UniWay" };

export default function Page() {
  return (
    <>
      <AppNavbar />
      <StudentPortal
        initialAccess={sessionMatches(["STUDENT"])}
        allowDemoPhotos={
          process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_PHOTOS === "true"
        }
      />
    </>
  );
}
