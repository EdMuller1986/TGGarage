import { InlineKeyboard } from "grammy";
import type { Car } from "./types";

export function mainMenu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("🚗 Мои автомобили", "cars_list")
    .text("➕ Добавить авто", "car_add")
    .row()
    .text("⛽ Топливо", "fuel_menu")
    .text("🔧 Обслуживание", "maintenance_menu")
    .row()
    .text("📦 Запчасти", "parts_menu");
}

export function carsKeyboard(cars: Car[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const car of cars) {
    kb.text(`${car.make} ${car.model} (${car.year})`, `car_select:${car.id}`).row();
  }
  kb.text("➕ Добавить авто", "car_add").row();
  kb.text("🏠 Главное меню", "main_menu");
  return kb;
}

export function carActionsKeyboard(carId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("📍 Обновить пробег", `mileage_update:${carId}`)
    .row()
    .text("🔧 Статус обслуживания", `maintenance_status:${carId}`)
    .text("➕ Добавить регламент", `maintenance_add:${carId}`)
    .row()
    .text("✅ Отметить выполненное", `maintenance_done_list:${carId}`)
    .row()
    .text("⛽ Добавить заправку", `fuel_add:${carId}`)
    .text("📊 Расход топлива", `fuel_stats:${carId}`)
    .row()
    .text("📦 Запчасти", `parts_list:${carId}`)
    .text("➕ Установить запчасть", `part_install:${carId}`)
    .row()
    .text("🏠 Главное меню", "main_menu");
}

export function backToCarKeyboard(carId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("◀️ Назад к авто", `car_select:${carId}`)
    .text("🏠 Главное меню", "main_menu");
}

export function cancelKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("❌ Отмена", "cancel");
}
