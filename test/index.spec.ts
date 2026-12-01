import { describe, it, expect } from "vitest";
import { calcDueItems } from "../src/db";
import type { MaintenanceItem } from "../src/types";

// ── calcDueItems ──────────────────────────────────────────────────────────────

describe("calcDueItems", () => {
  const base: Omit<MaintenanceItem, "id" | "car_id"> = {
    name: "Замена масла",
    interval_km: 10000,
    interval_months: undefined,
    last_done_km: undefined,
    last_done_date: undefined,
    notes: undefined,
  };

  function item(overrides: Partial<MaintenanceItem>): MaintenanceItem {
    return { id: 1, car_id: 1, ...base, ...overrides };
  }

  it("не показывает позицию если до замены далеко", () => {
    const result = calcDueItems(
      [item({ last_done_km: 0, interval_km: 10000 })],
      5000
    );
    expect(result).toHaveLength(0);
  });

  it("показывает жёлтый если осталось ≤ 1000 км", () => {
    const result = calcDueItems(
      [item({ last_done_km: 0, interval_km: 10000 })],
      9500
    );
    expect(result).toHaveLength(1);
    expect(result[0].overdue).toBe(false);
    expect(result[0].kmRemaining).toBe(500);
  });

  it("показывает красный если пробег превышен", () => {
    const result = calcDueItems(
      [item({ last_done_km: 0, interval_km: 10000 })],
      11000
    );
    expect(result).toHaveLength(1);
    expect(result[0].overdue).toBe(true);
    expect(result[0].kmRemaining).toBe(-1000);
  });

  it("помечает как overdue если никогда не делалось", () => {
    const result = calcDueItems(
      [item({ last_done_km: undefined, interval_km: 10000 })],
      1000
    );
    expect(result).toHaveLength(1);
    expect(result[0].overdue).toBe(true);
  });

  it("сортирует: overdue первыми, затем по kmRemaining", () => {
    const items = [
      item({ id: 1, name: "Масло", last_done_km: 0, interval_km: 10000 }),      // через 500 км (жёлтый при 9500)
      item({ id: 2, name: "Фильтр", last_done_km: 0, interval_km: 10000 }),     // тот же
      item({ id: 3, name: "Тормоза", last_done_km: undefined, interval_km: 20000 }), // overdue (не делалось)
    ];
    const result = calcDueItems(items, 9500);
    expect(result[0].item.name).toBe("Тормоза"); // overdue идёт первым
  });

  it("учитывает интервал по месяцам", () => {
    const pastDate = new Date();
    pastDate.setMonth(pastDate.getMonth() - 13);
    const result = calcDueItems(
      [item({
        interval_km: undefined,
        interval_months: 12,
        last_done_date: pastDate.toISOString().slice(0, 10),
      })],
      0
    );
    expect(result).toHaveLength(1);
    expect(result[0].overdue).toBe(true);
  });

  it("не срабатывает по месяцам если срок не вышел", () => {
    const futureBase = new Date();
    futureBase.setMonth(futureBase.getMonth() - 6);
    const result = calcDueItems(
      [item({
        interval_km: undefined,
        interval_months: 12,
        last_done_date: futureBase.toISOString().slice(0, 10),
      })],
      0
    );
    expect(result).toHaveLength(0);
  });
});

// ── Fuel consumption ──────────────────────────────────────────────────────────

import { getFuelStats } from "../src/db";
import type { FuelLog } from "../src/types";

describe("getFuelStats (расчёт расхода)", () => {
  // Мок D1 — возвращает заданные записи
  function mockDb(logs: FuelLog[]): D1Database {
    return {
      prepare: () => ({
        bind: () => ({
          all: async () => ({ results: logs }),
          first: async () => null,
          run: async () => ({}),
        }),
      }),
    } as unknown as D1Database;
  }

  it("возвращает null при отсутствии записей", async () => {
    const stats = await getFuelStats(mockDb([]), 1);
    expect(stats.fillUps).toBe(0);
    expect(stats.avgConsumption).toBeNull();
    expect(stats.truncated).toBe(false);
  });

  it("считает средний расход по полным заправкам", async () => {
    // Две полные заправки: проехали 500 км, залили 50 л → 10 л/100 км
    const logs: FuelLog[] = [
      { id: 2, car_id: 1, mileage: 1500, liters: 50, price_per_l: null, full_tank: 1, filled_at: "2026-01-02", notes: null },
      { id: 1, car_id: 1, mileage: 1000, liters: 40, price_per_l: null, full_tank: 1, filled_at: "2026-01-01", notes: null },
    ];
    const stats = await getFuelStats(mockDb(logs), 1);
    expect(stats.avgConsumption).toBeCloseTo(10, 1);
    expect(stats.truncated).toBe(false);
  });

  it("не считает расход при одной полной заправке", async () => {
    const logs: FuelLog[] = [
      { id: 1, car_id: 1, mileage: 1000, liters: 40, price_per_l: null, full_tank: 1, filled_at: "2026-01-01", notes: null },
    ];
    const stats = await getFuelStats(mockDb(logs), 1);
    expect(stats.avgConsumption).toBeNull();
  });

  it("считает общую стоимость если есть цена", async () => {
    const logs: FuelLog[] = [
      { id: 1, car_id: 1, mileage: 1000, liters: 40, price_per_l: 60, full_tank: 1, filled_at: "2026-01-01", notes: null },
    ];
    const stats = await getFuelStats(mockDb(logs), 1);
    expect(stats.totalCost).toBeCloseTo(2400);
  });

  it("выставляет truncated=true если записей больше 100", async () => {
    const logs: FuelLog[] = Array.from({ length: 101 }, (_, i) => ({
      id: i + 1,
      car_id: 1,
      mileage: 1000 + i * 500,
      liters: 40,
      price_per_l: null,
      full_tank: 1,
      filled_at: "2026-01-01",
      notes: null,
    }));
    const stats = await getFuelStats(mockDb(logs), 1);
    expect(stats.truncated).toBe(true);
    expect(stats.fillUps).toBe(100);
  });
});
