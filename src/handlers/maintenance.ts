import type { MyContext } from "../types";
import {
  getCarById,
  getMaintenanceItems,
  createMaintenanceItem,
  markMaintenanceDone,
  getMaintenanceLog,
  calcDueItems,
} from "../db";
import { InlineKeyboard } from "grammy";
import { backToCarKeyboard, cancelKeyboard } from "../keyboards";

export async function handleMaintenanceStatus(ctx: MyContext, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) {
    await ctx.answerCallbackQuery("Автомобиль не найден");
    return;
  }

  const items = await getMaintenanceItems(ctx.env.DB, carId);
  if (items.length === 0) {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `Для *${car.make} ${car.model}* нет настроенного регламента.\n\nДобавьте позиции обслуживания через «Добавить регламент».`,
      { parse_mode: "Markdown", reply_markup: backToCarKeyboard(carId) }
    );
    return;
  }

  const due = calcDueItems(items, car.mileage);
  let text = `🔧 *Обслуживание: ${car.make} ${car.model}*\n📍 Пробег: ${car.mileage.toLocaleString("ru-RU")} км\n\n`;

  // Show all items
  for (const item of items) {
    const dueItem = due.find((d) => d.item.id === item.id);
    let status = "✅";
    let detail = "";

    if (dueItem) {
      status = dueItem.overdue ? "🔴" : "🟡";
      if (dueItem.kmRemaining != null) {
        detail +=
          dueItem.kmRemaining <= 0
            ? ` просрочено на ${Math.abs(dueItem.kmRemaining).toLocaleString("ru-RU")} км`
            : ` через ${dueItem.kmRemaining.toLocaleString("ru-RU")} км`;
      }
      if (dueItem.monthsRemaining != null) {
        detail +=
          dueItem.monthsRemaining <= 0
            ? `, просрочено по сроку`
            : `, через ${dueItem.monthsRemaining} мес.`;
      }
    } else {
      if (item.last_done_km != null) {
        const nextKm = item.last_done_km + (item.interval_km ?? 0);
        const rem = nextKm - car.mileage;
        detail = ` через ${rem.toLocaleString("ru-RU")} км`;
      }
    }

    text += `${status} *${item.name}*${detail}\n`;
    if (item.last_done_km != null) {
      text += `   _выполнено при ${item.last_done_km.toLocaleString("ru-RU")} км_\n`;
    }
  }

  await ctx.answerCallbackQuery();
  await ctx.editMessageText(text, {
    parse_mode: "Markdown",
    reply_markup: backToCarKeyboard(carId),
  });
}

export async function handleMaintenanceAdd(ctx: MyContext, carId: number) {
  ctx.session.step = "maintenance_add_name";
  ctx.session.carId = carId;
  ctx.session.pendingData = {};
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "Введите название позиции (например: Замена масла двигателя):",
    { reply_markup: cancelKeyboard() }
  );
}

export async function handleMaintenanceAddStep(ctx: MyContext) {
  const text = ctx.message?.text?.trim();
  if (!text) return;

  const step = ctx.session.step;
  const data = ctx.session.pendingData ?? {};
  const carId = ctx.session.carId!;

  if (step === "maintenance_add_name") {
    data.name = text;
    ctx.session.pendingData = data;
    ctx.session.step = "maintenance_add_interval_km";
    await ctx.reply(
      "Интервал замены в км (или `-` если только по сроку):",
      { reply_markup: cancelKeyboard() }
    );
    return;
  }

  if (step === "maintenance_add_interval_km") {
    if (text !== "-") {
      const km = parseInt(text.replace(/\s/g, ""), 10);
      if (isNaN(km) || km <= 0) {
        await ctx.reply("Некорректное число. Введите интервал в км или `-`:");
        return;
      }
      data.interval_km = km;
    }
    ctx.session.pendingData = data;
    ctx.session.step = "maintenance_add_interval_months";
    await ctx.reply(
      "Интервал в месяцах (или `-` если только по пробегу):",
      { reply_markup: cancelKeyboard() }
    );
    return;
  }

  if (step === "maintenance_add_interval_months") {
    if (text !== "-") {
      const months = parseInt(text, 10);
      if (isNaN(months) || months <= 0) {
        await ctx.reply("Некорректное число. Введите интервал в месяцах или `-`:");
        return;
      }
      data.interval_months = months;
    }
    ctx.session.pendingData = data;
    ctx.session.step = "maintenance_add_last_km";
    await ctx.reply(
      "При каком пробеге выполнено последний раз? (или `-` если ещё не выполнялось):",
      { reply_markup: cancelKeyboard() }
    );
    return;
  }

  if (step === "maintenance_add_last_km") {
    let lastKm: number | undefined;
    if (text !== "-") {
      lastKm = parseInt(text.replace(/\s/g, ""), 10);
      if (isNaN(lastKm) || lastKm < 0) {
        await ctx.reply("Некорректное число. Введите пробег или `-`:");
        return;
      }
    }

    await createMaintenanceItem(
      ctx.env.DB,
      carId,
      String(data.name),
      data.interval_km as number | undefined,
      data.interval_months as number | undefined,
      lastKm
    );

    ctx.session.step = undefined;
    ctx.session.pendingData = undefined;

    await ctx.reply(
      `✅ Позиция *${data.name}* добавлена в регламент.`,
      { parse_mode: "Markdown" }
    );
    return;
  }
}

export async function handleMaintenanceDoneList(ctx: MyContext, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) {
    await ctx.answerCallbackQuery("Автомобиль не найден");
    return;
  }

  const items = await getMaintenanceItems(ctx.env.DB, carId);
  if (items.length === 0) {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      "Нет позиций регламента. Сначала добавьте их.",
      { reply_markup: backToCarKeyboard(carId) }
    );
    return;
  }

  const kb = new InlineKeyboard();
  for (const item of items) {
    kb.text(item.name, `maintenance_done:${item.id}:${carId}`).row();
  }
  kb.text("◀️ Назад", `car_select:${carId}`);

  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "Выберите позицию, которую хотите отметить выполненной:",
    { reply_markup: kb }
  );
}

export async function handleMaintenanceDone(
  ctx: MyContext,
  itemId: number,
  carId: number
) {
  ctx.session.step = "maintenance_done_mileage";
  ctx.session.carId = carId;
  ctx.session.pendingData = { itemId };
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "При каком пробеге выполнено обслуживание? (введите число в км):",
    { reply_markup: cancelKeyboard() }
  );
}

export async function handleMaintenanceDoneStep(ctx: MyContext) {
  const text = ctx.message?.text?.trim();
  if (!text) return;

  const step = ctx.session.step;
  const data = ctx.session.pendingData ?? {};
  const carId = ctx.session.carId!;

  if (step === "maintenance_done_mileage") {
    const mileage = parseInt(text.replace(/\s/g, ""), 10);
    if (isNaN(mileage) || mileage < 0) {
      await ctx.reply("Некорректный пробег. Введите число в км:");
      return;
    }
    data.mileage = mileage;
    ctx.session.pendingData = data;
    ctx.session.step = "maintenance_done_description";
    await ctx.reply(
      "Опишите выполненную работу (или `-` чтобы использовать название позиции):",
      { reply_markup: cancelKeyboard() }
    );
    return;
  }

  if (step === "maintenance_done_description") {
    data.description = text;
    ctx.session.pendingData = data;
    ctx.session.step = "maintenance_done_cost";
    await ctx.reply(
      "Стоимость работ в руб. (или `-` если не важно):",
      { reply_markup: cancelKeyboard() }
    );
    return;
  }

  if (step === "maintenance_done_cost") {
    let cost: number | undefined;
    if (text !== "-") {
      cost = parseFloat(text.replace(/\s/g, "").replace(",", "."));
      if (isNaN(cost)) {
        await ctx.reply("Некорректная сумма. Введите число или `-`:");
        return;
      }
    }

    const items = await getMaintenanceItems(ctx.env.DB, carId);
    const item = items.find((i) => i.id === Number(data.itemId));
    const description =
      data.description === "-" ? (item?.name ?? "Обслуживание") : String(data.description);

    await markMaintenanceDone(
      ctx.env.DB,
      Number(data.itemId),
      carId,
      ctx.from!.id,
      Number(data.mileage),
      description,
      cost
    );

    ctx.session.step = undefined;
    ctx.session.pendingData = undefined;

    await ctx.reply(
      `✅ *${description}* отмечено выполненным при *${Number(data.mileage).toLocaleString("ru-RU")} км*.`,
      { parse_mode: "Markdown" }
    );
    return;
  }
}

export async function handleMaintenanceLog(ctx: MyContext, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) {
    await ctx.answerCallbackQuery("Автомобиль не найден");
    return;
  }

  const logs = await getMaintenanceLog(ctx.env.DB, carId);
  if (logs.length === 0) {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      "История обслуживания пуста.",
      { reply_markup: backToCarKeyboard(carId) }
    );
    return;
  }

  let text = `📋 *История обслуживания: ${car.make} ${car.model}*\n\n`;
  for (const log of logs) {
    text += `• *${log.description}*\n`;
    text += `  ${log.mileage.toLocaleString("ru-RU")} км`;
    if (log.cost != null) text += ` | ${log.cost.toLocaleString("ru-RU")} ₽`;
    text += `\n  _${log.done_at.slice(0, 10)}_\n`;
  }

  await ctx.answerCallbackQuery();
  await ctx.editMessageText(text, {
    parse_mode: "Markdown",
    reply_markup: backToCarKeyboard(carId),
  });
}
