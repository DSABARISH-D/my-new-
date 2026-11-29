import { loadCategories, loadTransactionPage, requireContext } from "@/lib/data";
import { sheetFilters } from "@/lib/transactions";
import { todayISO } from "@/lib/analytics";

import { param, type Query, range } from "@/components/modules/model";
import { DataSheet, DataSheetUnavailable } from "@/components/modules/data-sheet";

export default async function Page({searchParams}:{searchParams:Promise<Query>}) {
  const ctx=await requireContext();
  const today=todayISO(ctx.business.timezone);
  const query=await searchParams;
  const dates = range(param(query,"preset"),today,param(query,"from"),param(query,"to"));
  const filters=sheetFilters(key=>param(query,key));
  const requestedPage=Math.min(2147483647,Math.max(1,parseInt(param(query,"page"),10)||1));
  let data:Awaited<ReturnType<typeof loadTransactionPage>>;
  let categories:Awaited<ReturnType<typeof loadCategories>>=[];
  try {
    [data,categories]=await Promise.all([
      loadTransactionPage(dates.from,dates.to,filters,requestedPage),
      filters.kind==="expenses" ? loadCategories(ctx.business.id) : Promise.resolve([]),
    ]);
  } catch(error) {
    if(error instanceof Error && error.message==="DATA_SHEET_RPC_MISSING") {
      const retry=new URLSearchParams();
      for(const [key,value] of Object.entries(query)) {
        if(Array.isArray(value)) value.forEach(item=>retry.append(key,item));
        else if(value) retry.set(key,value);
      }
      return <DataSheetUnavailable retryHref={"/data-sheet?"+retry}/>;
    }
    throw error;
  }
  return <DataSheet ctx={ctx} data={data} filters={filters} categories={categories} today={today} dates={dates} query={query}/>;
}

