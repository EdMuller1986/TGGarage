import type {
  Car,
  DueItem,
  FuelLog,
  MaintenanceItem,
  MaintenanceLog,
  Part,
} from "./types";

// ── Date helpers — единый формат ISO 8601 во всём проекте ───────────────────

/** YYYY-MM-DD */
export function isoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/** YYYY-MM-DDTHH:MM:SSZ */
export function isoTimestamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

// ── Cars ────────────────────────────────────────────────────────────────────

export async function getCars(db: D1Database, userId: number): Promise<Car[]> {
  const { results } = await db
    .prepare("SELECT * FROM cars WHERE user_id = ? ORDER BY id")
    .bind(userId)
    .all<Car>();
  return results;
}

export async function getCarById(
  db: D1Database,
  carId: number
): Promise<Car | null> {
  return db
    .prepare("SELECT * FROM cars WHERE id = ?")
    .bind(carId)
    .first<Car>();
}

export async function findDuplicateCar(
  db: D1Database,
  userId: number,
  make: string,
  model: string,
  year: number
): Promise<Car | null> {
  return db
    .prepare(
      "SELECT * FROM cars WHERE user_id = ? AND LOWER(make) = LOWER(?) AND LOWER(model) = LOWER(?) AND year = ?"
    )
    .bind(userId, make, model, year)
    .first<Car>();
}

export async function createCar(
  db: D1Database,
  userId: number,
  make: string,
  model: string,
  year: number,
  mileage: number,
  vin?: string
): Promise<number> {
  const result = await db
    .prepare(
      "INSERT INTO cars (user_id, make, model, year, mileage, vin) VALUES (?, ?, ?, ?, ?, ?) RETURNING id"
    )
    .bind(userId, make, model, year, mileage, vin ?? null)
    .first<{ id: number }>();
  return result!.id;
}

export async function updateMileage(
  db: D1Database,
  carId: number,
  userId: number,
  mileage: number
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const car = await getCarById(db, carId);
  if (!car || car.user_id !== userId) {
    return { ok: false, reason: "Автомобиль не найден" };
  }
  if (mileage < car.mileage) {
    return { ok: false, reason: `Пробег не может быть меньше текущего (${car.mileage.toLocaleString("ru-RU")} км)` };
  }
  await db.batch([
    db.prepare("UPDATE cars SET mileage = ? WHERE id = ?").bind(mileage, carId),
    db.prepare("INSERT INTO mileage_log (car_id, mileage) VALUES (?, ?)").bind(carId, mileage),
  ]);
  return { ok: true };
}

// ── Maintenance items ────────────────────────────────────────────────────────

export async function getMaintenanceItems(
  db: D1Database,
  carId: number,
  userId?: number
): Promise<MaintenanceItem[]> {
  if (userId != null) {
    const car = await getCarById(db, carId);
    if (!car || car.user_id !== userId) return [];
  }
  const { results } = await db
    .prepare("SELECT * FROM maintenance_items WHERE car_id = ? ORDER BY name")
    .bind(carId)
    .all<MaintenanceItem>();
  return results;
}

export async function createMaintenanceItem(
  db: D1Database,
  carId: number,
  name: string,
  intervalKm?: number,
  intervalMonths?: number,
  lastDoneKm?: number,
  lastDoneDate?: string
): Promise<number> {
  const result = await db
    .prepare(
      `INSERT INTO maintenance_items
         (car_id, name, interval_km, interval_months, last_done_km, last_done_date)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING id`
    )
    .bind(
      carId,
      name,
      intervalKm ?? null,
      intervalMonths ?? null,
      lastDoneKm ?? null,
      lastDoneDate ?? null
    )
    .first<{ id: number }>();
  return result!.id;
}

export async function markMaintenanceDone(
  db: D1Database,
  itemId: number,
  carId: number,
  userId: number,
  mileage: number,
  description: string,
  cost?: number,
  notes?: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
  // Verify item belongs to this car and car belongs to this user
  const car = await getCarById(db, carId);
  if (!car || car.user_id !== userId) {
    return { ok: false, reason: "Автомобиль не найден" };
  }
  const item = await db
    .prepare("SELECT id FROM maintenance_items WHERE id = ? AND car_id = ?")
    .bind(itemId, carId)
    .first<{ id: number }>();
  if (!item) {
    return { ok: false, reason: "Позиция регламента не найдена" };
  }

  const now = isoDate();
  await db.batch([
    db
      .prepare(
        "UPDATE maintenance_items SET last_done_km = ?, last_done_date = ? WHERE id = ?"
      )
      .bind(mileage, now, itemId),
    db
      .prepare(
        `INSERT INTO maintenance_log (car_id, item_id, description, mileage, cost, notes)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(carId, itemId, description, mileage, cost ?? null, notes ?? null),
  ]);
  return { ok: true };
}

export async function getMaintenanceLog(
  db: D1Database,
  carId: number,
  limit = 20
): Promise<MaintenanceLog[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM maintenance_log WHERE car_id = ? ORDER BY mileage DESC LIMIT ?"
    )
    .bind(carId, limit)
    .all<MaintenanceLog>();
  return results;
}

// ── Due items calculation ─────────────────────────────────────────────────────

export function calcDueItems(
  items: MaintenanceItem[],
  currentMileage: number
): DueItem[] {
  const due: DueItem[] = [];
  const now = new Date();

  for (const item of items) {
    let kmOverdue = false;
    let monthsOverdue = false;
    let kmRemaining: number | undefined;
    let monthsRemaining: number | undefined;

    if (item.interval_km != null && item.last_done_km != null) {
      const nextKm = item.last_done_km + item.interval_km;
      kmRemaining = nextKm - currentMileage;
      if (kmRemaining <= 0) kmOverdue = true;
    } else if (item.interval_km != null && item.last_done_km == null) {
      // Never done — flag as due
      kmOverdue = true;
    }

    if (item.interval_months != null && item.last_done_date != null) {
      const lastDate = new Date(item.last_done_date);
      const nextDate = new Date(lastDate);
      nextDate.setMonth(nextDate.getMonth() + item.interval_months);
      const msRemaining = nextDate.getTime() - now.getTime();
      monthsRemaining = Math.round(msRemaining / (1000 * 60 * 60 * 24 * 30));
      if (msRemaining <= 0) monthsOverdue = true;
    } else if (item.interval_months != null && item.last_done_date == null) {
      monthsOverdue = true;
    }

    const overdue = kmOverdue || monthsOverdue;
    const isDue =
      overdue ||
      (kmRemaining != null && kmRemaining <= 1000) ||
      (monthsRemaining != null && monthsRemaining <= 1);

    if (isDue) {
      due.push({ item, overdue, kmRemaining, monthsRemaining });
    }
  }

  // Sort: overdue first, then by smallest kmRemaining
  return due.sort((a, b) => {
    if (a.overdue && !b.overdue) return -1;
    if (!a.overdue && b.overdue) return 1;
    return (a.kmRemaining ?? 0) - (b.kmRemaining ?? 0);
  });
}

// ── Parts ────────────────────────────────────────────────────────────────────

export async function getParts(
  db: D1Database,
  carId: number
): Promise<Part[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM parts WHERE car_id = ? ORDER BY installed_at DESC"
    )
    .bind(carId)
    .all<Part>();
  return results;
}

export async function installPart(
  db: D1Database,
  carId: number,
  name: string,
  installedKm: number,
  notes?: string
): Promise<number> {
  const result = await db
    .prepare(
      "INSERT INTO parts (car_id, name, installed_km, notes) VALUES (?, ?, ?, ?) RETURNING id"
    )
    .bind(carId, name, installedKm, notes ?? null)
    .first<{ id: number }>();
  return result!.id;
}

export async function removePart(
  db: D1Database,
  partId: number,
  carId: number,
  userId: number,
  removedKm: number
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const car = await getCarById(db, carId);
  if (!car || car.user_id !== userId) {
    return { ok: false, reason: "Автомобиль не найден" };
  }
  const part = await db
    .prepare("SELECT id FROM parts WHERE id = ? AND car_id = ?")
    .bind(partId, carId)
    .first<{ id: number }>();
  if (!part) {
    return { ok: false, reason: "Запчасть не найдена" };
  }
  await db
    .prepare("UPDATE parts SET removed_km = ?, removed_at = ? WHERE id = ?")
    .bind(removedKm, isoTimestamp(), partId)
    .run();
  return { ok: true };
}

// ── Fuel ─────────────────────────────────────────────────────────────────────

export async function addFuelLog(
  db: D1Database,
  carId: number,
  mileage: number,
  liters: number,
  pricePerL?: number,
  fullTank = true,
  notes?: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO fuel_log (car_id, mileage, liters, price_per_l, full_tank, notes)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(carId, mileage, liters, pricePerL ?? null, fullTank ? 1 : 0, notes ?? null)
    .run();
}

export async function getFuelLogs(
  db: D1Database,
  carId: number,
  limit = 10
): Promise<FuelLog[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM fuel_log WHERE car_id = ? ORDER BY mileage DESC LIMIT ?"
    )
    .bind(carId, limit)
    .all<FuelLog>();
  return results;
}

export interface FuelStats {
  avgConsumption: number | null;
  totalLiters: number;
  totalCost: number | null;
  fillUps: number;
  truncated: boolean; // true если записей больше FUEL_STATS_LIMIT
}

/** Максимум записей для расчёта статистики. При превышении — предупреждение. */
const FUEL_STATS_LIMIT = 100;

export async function getFuelStats(
  db: D1Database,
  carId: number
): Promise<FuelStats> {
  const logs = await getFuelLogs(db, carId, FUEL_STATS_LIMIT + 1);
  const truncated = logs.length > FUEL_STATS_LIMIT;
  const workingLogs = truncated ? logs.slice(0, FUEL_STATS_LIMIT) : logs;

  const fullTankLogs = workingLogs.filter((l) => l.full_tank === 1);

  let avgConsumption: number | null = null;
  if (fullTankLogs.length >= 2) {
    const kmDriven =
      fullTankLogs[0].mileage - fullTankLogs[fullTankLogs.length - 1].mileage;
    const litersUsed = fullTankLogs
      .slice(0, -1)
      .reduce((s, l) => s + l.liters, 0);
    if (kmDriven > 0) {
      avgConsumption = (litersUsed / kmDriven) * 100;
    }
  }

  const totalLiters = workingLogs.reduce((s, l) => s + l.liters, 0);
  const totalCost = workingLogs.some((l) => l.price_per_l != null)
    ? workingLogs.reduce(
        (s, l) => s + (l.price_per_l != null ? l.liters * l.price_per_l : 0),
        0
      )
    : null;

  return {
    avgConsumption,
    totalLiters,
    totalCost,
    fillUps: workingLogs.length,
    truncated,
  };
}
