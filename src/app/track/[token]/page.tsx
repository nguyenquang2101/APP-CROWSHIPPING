import { AppNavbar } from "@/components/AppNavbar";
import ShipmentDetails from "./ShipmentDetails";

export const metadata = { title: "Hành trình đơn hàng · UniWay" };

export default function Page({ params }: { params: { token: string } }) {
  return (
    <>
      <AppNavbar />
      <ShipmentDetails
        params={params}
        allowDemoPhotos={
          process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_PHOTOS === "true"
        }
      />
    </>
  );
}
