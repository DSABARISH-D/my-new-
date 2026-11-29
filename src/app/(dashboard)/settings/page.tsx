import { loadCategories, requireContext } from "@/lib/data";
import { todayISO } from "@/lib/analytics";


import { Settings } from "@/components/modules/settings";

export default async function Page() {
  const ctx=await requireContext();
  const today=todayISO(ctx.business.timezone);
  
  const categories=await loadCategories(ctx.business.id);
  return <Settings ctx={ctx} categories={categories} date={today}/>;
}

