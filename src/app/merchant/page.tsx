import { sessionMatches } from "@/lib/auth";
import { AppNavbar } from "@/components/AppNavbar";
import MerchantWorkspace from "./MerchantWorkspace";

export const metadata = { title: "Cửa hàng · UniWay" };

export default function Page() {
  return (
    <>
      <AppNavbar />
      <MerchantWorkspace
        allowDemoPhotos={
          process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_PHOTOS === "true"
        }
        initialAccess={sessionMatches(["MERCHANT"])}
      />
    </>
  );
}
