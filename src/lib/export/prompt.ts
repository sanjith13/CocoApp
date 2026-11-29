const trim = (n: number) => String(Number(n.toFixed(2)))

/** Copyable analysis prompt for the yearly workbook (English). */
export function geminiPrompt(p: { year: number; farms: { name: string; acreage: number | null; trees: number }[] }): string {
  const farms = p.farms.length
    ? p.farms.map((f) => `- ${f.name}: ${f.acreage !== null && Number.isFinite(f.acreage) ? `${trim(f.acreage)} acres, ` : ''}${f.trees} trees`).join('\n')
    : '- (no farms)'
  return `You are an agronomy and farm-finance analyst for a coconut farm in Tamil Nadu, India.

I have attached my ${p.year} yearly farm report (Excel workbook). Please read the "Read me" sheet first for definitions (mudi, billable nuts, sale date vs harvest date, NPK basis), then use these sheets: Summary, Production (monthly), Harvests, Sales, Expenses, Profit (monthly), Weather (monthly), Fertilizer, NPK vs target, Pests, Market rates (monthly) and, if present, Mandi prices (monthly).

Farm(s) and year:
${farms}
Year: ${p.year}

Please analyse and explain:
1. Yield trends and per-tree productivity, by farm and by month.
2. What drove revenue, expenses and profit.
3. The best and worst months to sell compared with the market rates.
4. How weather (rainfall, temperature, humidity) and fertilizer affected yield.
5. NPK gaps against the yearly target per tree.
6. 5 concrete actions for next year, in priority order.

State your assumptions and any data gaps clearly. Do not invent numbers that are not in the workbook.`
}
