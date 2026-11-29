export const reports={
  "daily-sales":["Daily sales","sales","day"],"weekly-sales":["Weekly sales","sales","week"],"monthly-sales":["Monthly sales","sales","month"],
  "daily-expenses":["Daily expenses","expenses","day"],"monthly-expenses":["Monthly expenses","expenses","month"],
  "categories":["Expenses by category","categories","day"],"channels":["Cash vs UPI","channels","day"],"reconciliation":["Cash reconciliation","reconciliation","day"],"surplus":["Operating surplus","surplus","month"],
} as const;

export function reportSpec(selected:string) {
  const key=Object.hasOwn(reports,selected)?selected as keyof typeof reports:"daily-sales";
  const [name,kind,group]=reports[key];
  const scope=kind==="expenses"||kind==="categories"?"expenseReport":kind==="reconciliation"?"reconciliation":kind==="surplus"?"surplusReport":"salesReport";
  return {key,name,kind,group,scope} as const;
}
