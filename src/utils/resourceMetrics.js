export const UNDERUTILIZED_THRESHOLD = 60;

export function utilizationClass(pct) {
  const value = Number(pct) || 0;
  if (value > 100) return 'overbooked';
  if (value >= 90) return 'high';
  if (value >= UNDERUTILIZED_THRESHOLD) return 'balanced';
  return 'underutilized';
}

export function summarizePersonForMonths(personMetrics, months) {
  const monthlyData = months
    .map((month) => personMetrics.monthlyData[month])
    .filter(Boolean);
  const totalCapacity = monthlyData.reduce((sum, month) => sum + month.capacityHours, 0);
  const totalDemand = monthlyData.reduce((sum, month) => sum + month.demandHours, 0);
  const utilizationPct = totalCapacity > 0
    ? Math.round((totalDemand / totalCapacity) * 100)
    : 0;

  return {
    totalCapacity,
    totalDemand,
    utilizationPct,
    maxMonthlyUtilizationPct: Math.max(0, ...monthlyData.map((month) => month.utilizationPct)),
    overbookedMonths: monthlyData.filter((month) => month.utilizationPct > 100).length,
    underutilized: totalCapacity > 0 && utilizationPct < UNDERUTILIZED_THRESHOLD
  };
}
