import { redirect } from "next/navigation";
import CardForm from "@/components/card-form";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { CardItem } from "@/lib/types";

export default async function EditCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, cardsRes] = await Promise.all([getMe(), getPeople(), supabase.rpc("fp_list_cards")]);
  const card = ((cardsRes.data ?? []) as CardItem[]).find((c) => c.id === id && c.mine);
  if (!card) redirect("/app/cards");
  return <CardForm card={card} meId={me.id} members={people.filter((p) => p.id !== me.id)} />;
}
