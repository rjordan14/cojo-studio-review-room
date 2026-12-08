import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { currentReviewer } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentReviewer()) redirect("/");
  const { error } = await searchParams;
  const google = !!(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  return (
    <main>
      <div className="signin">
        <p className="eyebrow">CoJo Studio</p>
        <h1 className="page">Review Room</h1>
        <p className="sub" style={{ marginBottom: 28 }}>Private. For Ryan and Todd only.</p>
        {error && (
          <p className="notice" role="alert" style={{ textAlign: "left" }}>
            {error === "AccessDenied"
              ? "That account isn’t authorized for the Review Room. Sign in with the email address the studio has on file."
              : "Sign-in didn’t complete. Please try again."}
          </p>
        )}
        {google ? (
          <form
            action={async () => {
              "use server";
              await signIn("google", { redirectTo: "/" });
            }}
          >
            <button className="btn" type="submit">Continue with Google</button>
          </form>
        ) : (
          <p className="notice">Sign-in isn’t configured yet.</p>
        )}
      </div>
    </main>
  );
}
