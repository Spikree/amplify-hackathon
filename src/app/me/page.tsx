import type { Metadata } from "next";
import { MyShifts } from "@/components/me/MyShifts";
import { SiteHeader } from "@/components/SiteHeader";
import { getMyShifts } from "@/lib/me";

export const metadata: Metadata = { title: "Your shifts | Covered", robots: { index: false } };

/**
 * Where a staff link opens: /me#secret. Browsers never send the part after the # to a server, so
 * it stays out of our logs, and apps that fetch a page to preview a link don't get it either.
 */
export default function Page() {
  return (
    <>
      <SiteHeader links={false} />
      <main className="wrap">
        <MyShifts getShifts={getMyShifts} />
      </main>
    </>
  );
}
