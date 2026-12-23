import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/session";
import type { Family, UserRow } from "@/lib/types";
import ProfileView from "@/components/profile-view";

export default async function ProfilePage() {
  const supabase = await createClient();
  const me = await getMe();
  const [familyRes, membersRes] = await Promise.all([
    supabase.from("families").select("*").eq("id", me.family_id!).maybeSingle(),
    supabase.from("users").select("*").order("created_at"),
  ]);
  return (
    <ProfileView
      me={me}
      family={familyRes.data as Family | null}
      members={(membersRes.data ?? []) as UserRow[]}
      defaultEmail={me.email}
    />
  );
}
