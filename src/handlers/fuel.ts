import type { MyContext } from "../types";
import { getCarById, addFuelLog, getFuelStats, updateMileage } from "../db";
import { backToCarKeyboard, cancelKeyboard } from "../keyboards";

export async function handleFuelAdd(ctx: MyContext, carId: number) {
  ctx.session.step = "fuel_add_mileage";
  ctx.session.carId = carId;
  ctx.session.pendingData = {};
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "Введите текущий пробег при заправке (км):",
    { reply_markup: cancelKeyboard() }
  );
}

export async function handleFuelAddStep(ctx: MyContext) {
  const text = ctx.message?.text?.trim();
  if (!text) return;

  const step = ctx.session.step;
  const data = ctx.session.pendingData ?? {};
  const carId = ctx.session.carId!;

  if (step === "fuel_add_mileage") {
    const mileage = parseInt(text.replace(/\s/g, ""), 10);
    if (isNaN(mileage) || mileage < 0) {
      await ctx.reply("Некорректный пробег. Введите число:");
      return;
    }
    data.mileage = mileage;
    ctx.session.pendingData = data;
    ctx.session.step = "fuel_add_liters";
    await ctx.reply("Сколько литров залито?", { reply_markup: cancelKeyboard() });
    return;
  }

  if (step === "fuel_add_liters") {
    const liters = parseFloat(text.replace(",", "."));
    if (isNaN(liters) || liters <= 0) {
      await ctx.reply("Некорректное количество. Введите число литров:");
      return;
    }
    data.liters = liters;
    ctx.session.pendingData = data;
    ctx.session.step = "fuel_add_price";
    await ctx.reply("Цена за литр (руб.) или `-` чтобы пропустить:", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (step === "fuel_add_price") {
    if (text !== "-") {
      const price = parseFloat(text.replace(",", "."));
      if (isNaN(price) || price <= 0) {
        await ctx.reply("Некорректная цена. Введите число или `-`:");
        return;
      }
      data.price_per_l = price;
    }
    ctx.session.pendingData = data;
    ctx.session.step = "fuel_add_full";
    await ctx.reply("Бак заправлен полностью? (да / нет):", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (step === "fuel_add_full") {
    const full = ["да", "yes", "1", "y"].includes(text.toLowerCase());
    const mileage = Number(data.mileage);

    await addFuelLog(
      ctx.env.DB,
      carId,
      mileage,
      Number(data.liters),
      data.price_per_l as number | undefined,
      full
    );

    // Also update car mileage
    const car = await getCarById(ctx.env.DB, carId);
    if (car && mileage > car.mileage) {
      await updateMileage(ctx.env.DB, carId, ctx.from!.id, mileage);
    }

    ctx.session.step = undefined;
    ctx.session.pendingData = undefined;

    const cost =
      data.price_per_l != null
        ? ` | ${(Number(data.liters) * Number(data.price_per_l)).toLocaleString("ru-RU")} ₽`
        : "";

    await ctx.reply(
      `⛽ Заправка записана: *${Number(data.liters)} л*${cost} при *${mileage.toLocaleString("ru-RU")} км*.`,
      { parse_mode: "Markdown" }
    );
    return;
  }
}

export async function handleFuelStats(ctx: MyContext, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) {
    await ctx.answerCallbackQuery("Автомобиль не найден");
    return;
  }

  const stats = await getFuelStats(ctx.env.DB, carId);

  if (stats.fillUps === 0) {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      "Записей о заправках ещё нет.",
      { reply_markup: backToCarKeyboard(carId) }
    );
    return;
  }

  let text = `⛽ *Топливо: ${car.make} ${car.model}*\n\n`;
  text += `📊 Заправок: ${stats.fillUps}\n`;
  text += `💧 Всего литров: ${stats.totalLiters.toFixed(1)} л\n`;
  if (stats.totalCost != null) {
    text += `💰 Всего потрачено: ${stats.totalCost.toLocaleString("ru-RU")} ₽\n`;
  }
  if (stats.avgConsumption != null) {
    text += `🔥 Средний расход: *${stats.avgConsumption.toFixed(1)} л/100 км*\n`;
  } else {
    text +=
      "🔥 Расход: недостаточно полных заправок для расчёта (нужно минимум 2 с полным баком)\n";
  }
  if (stats.truncated) {
    text += `\n_⚠️ Статистика по последним 100 заправкам_\n`;
  }

  await ctx.answerCallbackQuery();
  await ctx.editMessageText(text, {
    parse_mode: "Markdown",
    reply_markup: backToCarKeyboard(carId),
  });
}
