import { getMe } from "@/lib/session";
import PageShell from "@/components/page-shell";

const configured =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function ConfigNotice() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-10 text-center">
      <div className="w-14 h-14 rounded-2xl bg-[rgba(0,0,0,0.06)] flex items-center justify-center mb-5 text-[24px]">
        💼
      </div>
      <h1 className="text-[19px] font-bold">Supabase isn’t configured</h1>
      <p className="text-[14px] font-semibold t-secondary leading-relaxed mt-2">
        Copy <b className="t-primary">.env.example</b> to{" "}
        <b className="t-primary">.env.local</b>, add your project URL and anon key, then run
        the migrations in <b className="t-primary">supabase/migrations/</b>.
      </p>
    </div>
  );
}

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  if (!configured) {
    return <ConfigNotice />;
  }

  await getMe();

  return <PageShell>{children}</PageShell>;
}