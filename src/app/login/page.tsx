import { AppNavbar } from "@/components/AppNavbar";
import AccountForm from "./AccountForm";

export const metadata = { title: "Đăng nhập · UniWay" };

export default function Page() {
  return (
    <>
      <AppNavbar />
      <AccountForm />
    </>
  );
}
