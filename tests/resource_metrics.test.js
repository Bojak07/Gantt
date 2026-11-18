import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizePersonForMonths, utilizationClass } from '../src/utils/resourceMetrics.js';

test('resource utilization bands distinguish low, balanced, high, and overbooked', () => {
  assert.equal(utilizationClass(59), 'underutilized');
  assert.equal(utilizationClass(60), 'balanced');
  assert.equal(utilizationClass(89), 'balanced');
  assert.equal(utilizationClass(90), 'high');
  assert.equal(utilizationClass(100), 'high');
  assert.equal(utilizationClass(101), 'overbooked');
});

test('resource period summary aggregates selected months and counts overbooked months', () => {
  const summary = summarizePersonForMonths({
    monthlyData: {
      '2026-01': { capacityHours: 100, demandHours: 120, utilizationPct: 120 },
      '2026-02': { capacityHours: 80, demandHours: 40, utilizationPct: 50 },
      '2026-03': { capacityHours: 100, demandHours: 0, utilizationPct: 0 }
    }
  }, ['2026-01', '2026-02']);

  assert.deepEqual(summary, {
    totalCapacity: 180,
    totalDemand: 160,
    utilizationPct: 89,
    maxMonthlyUtilizationPct: 120,
    overbookedMonths: 1,
    underutilized: false
  });
});

test('resource period summary ignores unselected months and avoids marking missing capacity as underutilized', () => {
  const summary = summarizePersonForMonths({
    monthlyData: {
      '2026-01': { capacityHours: 0, demandHours: 0, utilizationPct: 0 },
      '2026-02': { capacityHours: 100, demandHours: 20, utilizationPct: 20 }
    }
  }, ['2026-01']);

  assert.equal(summary.totalCapacity, 0);
  assert.equal(summary.totalDemand, 0);
  assert.equal(summary.underutilized, false);
});

test('resource period summary flags only utilization below 60 percent as underutilized', () => {
  const belowThreshold = summarizePersonForMonths({
    monthlyData: {
      '2026-01': { capacityHours: 100, demandHours: 59, utilizationPct: 59 }
    }
  }, ['2026-01']);
  const atThreshold = summarizePersonForMonths({
    monthlyData: {
      '2026-01': { capacityHours: 100, demandHours: 60, utilizationPct: 60 }
    }
  }, ['2026-01']);

  assert.equal(belowThreshold.underutilized, true);
  assert.equal(atThreshold.underutilized, false);
});
