import type { Metadata } from "next";
import AccountApp from "./AccountApp";

export const metadata: Metadata = {
  title: "บัญชี | KIN Account",
  manifest: "/kinaccount.webmanifest",
  icons: { icon: "/logo-mark.png" },
};

export default function Page() {
  return <AccountApp />;
}
