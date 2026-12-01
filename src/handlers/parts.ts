import type { MyContext } from "../types";
import { getCarById, getParts, installPart, removePart } from "../db";
import { InlineKeyboard } from "grammy";
import { backToCarKeyboard, cancelKeyboard, mileageKeyboard } from "../keyboards";

export async function handlePartsList(ctx: MyContext, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) {
    await ctx.answerCallbackQuery("Автомобиль не найден");
    return;
  }

  const parts = await getParts(ctx.env.DB, carId);

  if (parts.length === 0) {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `Для *${car.make} ${car.model}* нет записей о запчастях.`,
      { parse_mode: "Markdown", reply_markup: backToCarKeyboard(carId) }
    );
    return;
  }

  let text = `📦 *Запчасти: ${car.make} ${car.model}*\n\n`;
  const active = parts.filter((p) => p.removed_km == null);
  const removed = parts.filter((p) => p.removed_km != null);

  if (active.length > 0) {
    text += "*Установлены сейчас:*\n";
    for (const p of active) {
      const km = car.mileage - p.installed_km;
      text += `🟢 *${p.name}*\n`;
      text += `   Установлено при ${p.installed_km.toLocaleString("ru-RU")} км`;
      text += ` | пробег на детали: *${km.toLocaleString("ru-RU")} км*\n`;
      if (p.notes) text += `   _${p.notes}_\n`;
    }
  }

  if (removed.length > 0) {
    text += "\n*Снятые запчасти:*\n";
    for (const p of removed.slice(0, 10)) {
      const km = p.removed_km! - p.installed_km;
      text += `⚫ *${p.name}* — прослужила *${km.toLocaleString("ru-RU")} км*`;
      text += ` _(снята при ${p.removed_km!.toLocaleString("ru-RU")} км)_\n`;
    }
  }

  const kb = new InlineKeyboard();
  // Active parts: can be removed
  for (const p of active) {
    kb.text(`🔴 Снять: ${p.name}`, `part_remove:${p.id}:${carId}`).row();
  }
  // Removed parts: can be reinstalled
  for (const p of removed.slice(0, 5)) {
    kb.text(`♻️ Переустановить: ${p.name}`, `part_reinstall:${p.id}:${carId}`).row();
  }
  kb.text("➕ Новая запчасть", `part_install:${carId}`).row();
  kb.text("◀️ Назад", `car_select:${carId}`);

  await ctx.answerCallbackQuery();
  await ctx.editMessageText(text, {
    parse_mode: "Markdown",
    reply_markup: kb,
  });
}

export async function handlePartInstall(ctx: MyContext, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) { await ctx.answerCallbackQuery("Автомобиль не найден"); return; }

  ctx.session.step = "part_install_name";
  ctx.session.carId = carId;
  ctx.session.pendingData = {};
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "Введите название запчасти (например: Шины летние Nokian R15):",
    { reply_markup: cancelKeyboard() }
  );
}

export async function handlePartInstallStep(ctx: MyContext) {
  const text = ctx.message?.text?.trim();
  if (!text) return;

  const step = ctx.session.step;
  const data = ctx.session.pendingData ?? {};
  const carId = ctx.session.carId!;

  if (step === "part_install_name") {
    data.name = text;
    ctx.session.pendingData = data;
    ctx.session.step = "part_install_km";
    const car = await getCarById(ctx.env.DB, carId);
    await ctx.reply(
      "При каком пробеге установлена запчасть?",
      { reply_markup: car ? mileageKeyboard(car.mileage) : cancelKeyboard() }
    );
    return;
  }

  if (step === "part_install_km") {
    const km = parseInt(text.replace(/\s/g, ""), 10);
    if (isNaN(km) || km < 0) {
      await ctx.reply("Некорректный пробег. Введите число:");
      return;
    }
    data.installed_km = km;
    ctx.session.pendingData = data;
    ctx.session.step = "part_install_notes";
    await ctx.reply("Заметки (производитель, артикул и т.д.) или `-`:", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (step === "part_install_notes") {
    const notes = text === "-" ? undefined : text;
    await installPart(ctx.env.DB, carId, String(data.name), Number(data.installed_km), notes);
    ctx.session.step = undefined;
    ctx.session.pendingData = undefined;
    await ctx.reply(
      `✅ Запчасть *${data.name}* установлена при *${Number(data.installed_km).toLocaleString("ru-RU")} км*.`,
      { parse_mode: "Markdown" }
    );
    return;
  }
}

export async function handlePartRemove(ctx: MyContext, partId: number, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) { await ctx.answerCallbackQuery("Автомобиль не найден"); return; }

  ctx.session.step = "part_remove_km";
  ctx.session.carId = carId;
  ctx.session.pendingData = { partId };
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "При каком пробеге снята запчасть?",
    { reply_markup: mileageKeyboard(car.mileage) }
  );
}

export async function handlePartRemoveStep(ctx: MyContext) {
  const text = ctx.message?.text?.trim();
  if (!text) return;

  const data = ctx.session.pendingData ?? {};
  const carId = ctx.session.carId!;

  const km = parseInt(text.replace(/\s/g, ""), 10);
  if (isNaN(km) || km < 0) {
    await ctx.reply("Некорректный пробег. Введите число:");
    return;
  }

  const result = await removePart(ctx.env.DB, Number(data.partId), carId, ctx.from!.id, km);
  if (!result.ok) {
    await ctx.reply(`⚠️ ${result.reason}`);
    ctx.session.step = undefined;
    ctx.session.pendingData = undefined;
    return;
  }

  ctx.session.step = undefined;
  ctx.session.pendingData = undefined;
  await ctx.reply(
    `✅ Запчасть снята при *${km.toLocaleString("ru-RU")} км*. Пробег детали записан.`,
    { parse_mode: "Markdown" }
  );
}

/** Переустановить ранее снятую запчасть (например, летние шины весной) */
export async function handlePartReinstall(ctx: MyContext, partId: number, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) { await ctx.answerCallbackQuery("Автомобиль не найден"); return; }

  // Получаем имя снятой детали для подсказки
  const parts = await getParts(ctx.env.DB, carId);
  const part = parts.find((p) => p.id === partId);
  if (!part) { await ctx.answerCallbackQuery("Запчасть не найдена"); return; }

  ctx.session.step = "part_reinstall_km";
  ctx.session.carId = carId;
  ctx.session.pendingData = { partName: part.name, partNotes: part.notes ?? "" };
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    `♻️ Переустановка: *${part.name}*\n\nПри каком пробеге устанавливаете снова?`,
    { parse_mode: "Markdown", reply_markup: mileageKeyboard(car.mileage) }
  );
}

export async function handlePartReinstallStep(ctx: MyContext) {
  const text = ctx.message?.text?.trim();
  if (!text) return;

  const data = ctx.session.pendingData ?? {};
  const carId = ctx.session.carId!;

  const km = parseInt(text.replace(/\s/g, ""), 10);
  if (isNaN(km) || km < 0) {
    await ctx.reply("Некорректный пробег. Введите число:");
    return;
  }

  // Создаём новую запись установки той же детали
  await installPart(
    ctx.env.DB,
    carId,
    String(data.partName),
    km,
    String(data.partNotes) || undefined
  );

  ctx.session.step = undefined;
  ctx.session.pendingData = undefined;
  await ctx.reply(
    `✅ *${data.partName}* переустановлена при *${km.toLocaleString("ru-RU")} км*.`,
    { parse_mode: "Markdown" }
  );
}
