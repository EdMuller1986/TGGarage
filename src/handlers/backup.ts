import type { MyContext } from "../types";
import { InputFile } from "grammy";
import { getCars, getMaintenanceItems, getMaintenanceLog, getParts, getFuelLogs } from "../db";

export interface BackupData {
  version: number;
  exported_at: string;
  cars: Array<{
    make: string;
    model: string;
    year: number;
    vin?: string;
    mileage: number;
    maintenance_items: Array<{
      name: string;
      interval_km?: number;
      interval_months?: number;
      last_done_km?: number;
      last_done_date?: string;
      notes?: string;
    }>;
    maintenance_log: Array<{
      description: string;
      mileage: number;
      done_at: string;
      cost?: number;
      notes?: string;
    }>;
    parts: Array<{
      name: string;
      installed_km: number;
      installed_at: string;
      removed_km?: number;
      removed_at?: string;
      notes?: string;
    }>;
    fuel_log: Array<{
      mileage: number;
      liters: number;
      price_per_l?: number;
      full_tank: boolean;
      filled_at: string;
      notes?: string;
    }>;
  }>;
}

export async function handleExport(ctx: MyContext) {
  const userId = ctx.from!.id;
  const cars = await getCars(ctx.env.DB, userId);

  if (cars.length === 0) {
    await ctx.reply("Нет данных для экспорта.");
    return;
  }

  const backup: BackupData = {
    version: 1,
    exported_at: new Date().toISOString(),
    cars: [],
  };

  for (const car of cars) {
    const [items, log, parts, fuel] = await Promise.all([
      getMaintenanceItems(ctx.env.DB, car.id, userId),
      getMaintenanceLog(ctx.env.DB, car.id, 1000),
      getParts(ctx.env.DB, car.id),
      getFuelLogs(ctx.env.DB, car.id, 1000),
    ]);

    backup.cars.push({
      make: car.make,
      model: car.model,
      year: car.year,
      vin: car.vin ?? undefined,
      mileage: car.mileage,
      maintenance_items: items.map((i) => ({
        name: i.name,
        interval_km: i.interval_km ?? undefined,
        interval_months: i.interval_months ?? undefined,
        last_done_km: i.last_done_km ?? undefined,
        last_done_date: i.last_done_date ?? undefined,
        notes: i.notes ?? undefined,
      })),
      maintenance_log: log.map((l) => ({
        description: l.description,
        mileage: l.mileage,
        done_at: l.done_at,
        cost: l.cost ?? undefined,
        notes: l.notes ?? undefined,
      })),
      parts: parts.map((p) => ({
        name: p.name,
        installed_km: p.installed_km,
        installed_at: p.installed_at,
        removed_km: p.removed_km ?? undefined,
        removed_at: p.removed_at ?? undefined,
        notes: p.notes ?? undefined,
      })),
      fuel_log: fuel.map((f) => ({
        mileage: f.mileage,
        liters: f.liters,
        price_per_l: f.price_per_l ?? undefined,
        full_tank: f.full_tank === 1,
        filled_at: f.filled_at,
        notes: f.notes ?? undefined,
      })),
    });
  }

  const json = JSON.stringify(backup, null, 2);
  const filename = `tggarage_backup_${new Date().toISOString().slice(0, 10)}.json`;
  const bytes = new TextEncoder().encode(json);

  await ctx.replyWithDocument(
    new InputFile(bytes, filename),
    { caption: `📤 Резервная копия от ${new Date().toLocaleDateString("ru-RU")}\n${cars.length} авто` }
  );
}

export async function handleImportStart(ctx: MyContext) {
  ctx.session.step = "import_waiting_file";
  await ctx.reply(
    "📥 Отправьте файл JSON резервной копии.\n\n_Существующие данные не удаляются — данные из файла добавляются поверх._",
    { parse_mode: "Markdown" }
  );
}

export async function handleImportFile(ctx: MyContext) {
  const doc = ctx.message?.document;
  if (!doc) return;

  if (!doc.file_name?.endsWith(".json")) {
    await ctx.reply("⚠️ Нужен файл с расширением .json");
    return;
  }

  if (doc.file_size && doc.file_size > 512 * 1024) {
    await ctx.reply("⚠️ Файл слишком большой (максимум 512 КБ)");
    return;
  }

  const file = await ctx.getFile();
  const url = `https://api.telegram.org/file/bot${ctx.env.BOT_TOKEN}/${file.file_path}`;
  const response = await fetch(url);
  if (!response.ok) {
    await ctx.reply("⚠️ Не удалось загрузить файл. Попробуйте снова.");
    return;
  }

  let backup: BackupData;
  try {
    const text = await response.text();
    backup = JSON.parse(text);
  } catch {
    await ctx.reply("⚠️ Некорректный JSON. Проверьте файл.");
    return;
  }

  if (backup.version !== 1 || !Array.isArray(backup.cars)) {
    await ctx.reply("⚠️ Неподдерживаемый формат файла резервной копии.");
    return;
  }

  ctx.session.step = undefined;

  const userId = ctx.from!.id;
  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const carData of backup.cars) {
    try {
      // Проверяем дубль
      const existing = await ctx.env.DB
        .prepare("SELECT id FROM cars WHERE user_id = ? AND LOWER(make) = LOWER(?) AND LOWER(model) = LOWER(?) AND year = ?")
        .bind(userId, carData.make, carData.model, carData.year)
        .first<{ id: number }>();

      let carId: number;
      if (existing) {
        carId = existing.id;
        skipped++;
      } else {
        const result = await ctx.env.DB
          .prepare("INSERT INTO cars (user_id, make, model, year, mileage, vin) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
          .bind(userId, carData.make, carData.model, carData.year, carData.mileage, carData.vin ?? null)
          .first<{ id: number }>();
        carId = result!.id;
        imported++;
      }

      // Maintenance items
      for (const item of carData.maintenance_items ?? []) {
        const exists = await ctx.env.DB
          .prepare("SELECT id FROM maintenance_items WHERE car_id = ? AND LOWER(name) = LOWER(?)")
          .bind(carId, item.name)
          .first();
        if (!exists) {
          await ctx.env.DB
            .prepare("INSERT INTO maintenance_items (car_id, name, interval_km, interval_months, last_done_km, last_done_date, notes) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(carId, item.name, item.interval_km ?? null, item.interval_months ?? null, item.last_done_km ?? null, item.last_done_date ?? null, item.notes ?? null)
            .run();
        }
      }

      // Maintenance log
      for (const log of carData.maintenance_log ?? []) {
        await ctx.env.DB
          .prepare("INSERT INTO maintenance_log (car_id, description, mileage, done_at, cost, notes) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(carId, log.description, log.mileage, log.done_at, log.cost ?? null, log.notes ?? null)
          .run();
      }

      // Parts
      for (const part of carData.parts ?? []) {
        await ctx.env.DB
          .prepare("INSERT INTO parts (car_id, name, installed_km, installed_at, removed_km, removed_at, notes) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(carId, part.name, part.installed_km, part.installed_at, part.removed_km ?? null, part.removed_at ?? null, part.notes ?? null)
          .run();
      }

      // Fuel log
      for (const fuel of carData.fuel_log ?? []) {
        await ctx.env.DB
          .prepare("INSERT INTO fuel_log (car_id, mileage, liters, price_per_l, full_tank, filled_at, notes) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(carId, fuel.mileage, fuel.liters, fuel.price_per_l ?? null, fuel.full_tank ? 1 : 0, fuel.filled_at, fuel.notes ?? null)
          .run();
      }
    } catch (err) {
      errors.push(`${carData.make} ${carData.model}: ${err}`);
    }
  }

  let reply = `📥 *Импорт завершён*\n\n`;
  reply += `✅ Добавлено авто: ${imported}\n`;
  if (skipped > 0) reply += `⏭️ Пропущено (уже есть): ${skipped}\n`;
  if (errors.length > 0) reply += `\n⚠️ Ошибки:\n${errors.slice(0, 3).join("\n")}`;

  await ctx.reply(reply, { parse_mode: "Markdown" });
}
