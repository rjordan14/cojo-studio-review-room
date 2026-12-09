import Link from "next/link";
import { signOut } from "@/auth";
import type { Reviewer } from "@/lib/reviewers";

export default function Shell({ me, active, children }: { me: Reviewer; active: "today" | "vault" | "shortlist" | "genome" | "market"; children: React.ReactNode }) {
  const tab = (key: typeof active, href: string, label: string) => (
    <Link href={href} aria-current={active === key ? "page" : undefined}>{label}</Link>
  );
  return (
    <>
      <header className="top">
        <div className="top-inner">
          <Link href="/" className="brand">CoJo <span>Review Room</span></Link>
          <nav className="nav" aria-label="Main">
            {tab("today", "/", "Today's Ideas")}
            {tab("vault", "/vault", "Idea Vault")}
            {tab("shortlist", "/shortlist", "Love It / Shortlist")}
            {tab("genome", "/genome", "Genome")}
            {tab("market", "/market", "Market")}
          </nav>
          <form
            className="who"
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/signin" });
            }}
          >
            {me.name}
            <button type="submit">Sign out</button>
          </form>
        </div>
      </header>
      <main>{children}</main>
    </>
  );
}
