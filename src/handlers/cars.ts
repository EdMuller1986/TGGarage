import type { MyContext } from "../types";
import {
  getCars,
  getCarById,
  createCar,
  findDuplicateCar,
  updateMileage,
  getMaintenanceItems,
  calcDueItems,
} from "../db";
import {
  carsKeyboard,
  carActionsKeyboard,
  cancelKeyboard,
  mainMenu,
  mileageKeyboard,
} from "../keyboards";

export async function handleCarsList(ctx: MyContext) {
  const userId = ctx.from!.id;
  const cars = await getCars(ctx.env.DB, userId);

  if (cars.length === 0) {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      "У вас нет добавленных автомобилей. Добавьте первый!",
      { reply_markup: carsKeyboard([]) }
    );
    return;
  }

  await ctx.answerCallbackQuery();
  await ctx.editMessageText("Ваши автомобили:", {
    reply_markup: carsKeyboard(cars),
  });
}

export async function handleCarSelect(ctx: MyContext, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) {
    await ctx.answerCallbackQuery("Автомобиль не найден");
    return;
  }

  const items = await getMaintenanceItems(ctx.env.DB, carId);
  const due = calcDueItems(items, car.mileage);

  let text =
    `🚗 *${car.make} ${car.model}* (${car.year})\n` +
    `📍 Пробег: *${car.mileage.toLocaleString("ru-RU")} км*\n` +
    (car.vin ? `🔑 VIN: \`${car.vin}\`\n` : "");

  if (due.length > 0) {
    text += `\n⚠️ *Требует внимания (${due.length}):*\n`;
    for (const d of due.slice(0, 5)) {
      const marker = d.overdue ? "🔴" : "🟡";
      let detail = "";
      if (d.kmRemaining != null) {
        detail +=
          d.kmRemaining <= 0
            ? ` просрочено на ${Math.abs(d.kmRemaining).toLocaleString("ru-RU")} км`
            : ` через ${d.kmRemaining.toLocaleString("ru-RU")} км`;
      }
      if (d.monthsRemaining != null) {
        detail +=
          d.monthsRemaining <= 0
            ? ` просрочено по сроку`
            : ` через ${d.monthsRemaining} мес.`;
      }
      text += `${marker} ${d.item.name}${detail}\n`;
    }
    if (due.length > 5) text += `_...и ещё ${due.length - 5}_\n`;
  } else if (items.length > 0) {
    text += "\n✅ Всё в порядке, плановое ТО не требуется.";
  } else {
    text += "\n📋 Регламент обслуживания ещё не настроен.";
  }

  await ctx.answerCallbackQuery();
  await ctx.editMessageText(text, {
    parse_mode: "Markdown",
    reply_markup: carActionsKeyboard(carId),
  });
}

export async function handleCarAdd(ctx: MyContext) {
  ctx.session.step = "car_add_make";
  ctx.session.pendingData = {};
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "Введите марку автомобиля (например: Lada):",
    { reply_markup: cancelKeyboard() }
  );
}

export async function handleMileageUpdate(ctx: MyContext, carId: number) {
  const car = await getCarById(ctx.env.DB, carId);
  if (!car) {
    await ctx.answerCallbackQuery("Автомобиль не найден");
    return;
  }
  ctx.session.step = "mileage_update";
  ctx.session.carId = carId;
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    `Текущий пробег: *${car.mileage.toLocaleString("ru-RU")} км*\n\nВведите новый пробег (км) или нажмите кнопку:`,
    { parse_mode: "Markdown", reply_markup: mileageKeyboard(car.mileage) }
  );
}

// ── Text step handlers ────────────────────────────────────────────────────────

export async function handleCarAddStep(ctx: MyContext) {
  const text = ctx.message?.text?.trim();
  if (!text) return;

  const step = ctx.session.step;
  const data = ctx.session.pendingData ?? {};

  if (step === "car_add_make") {
    data.make = text;
    ctx.session.pendingData = data;
    ctx.session.step = "car_add_model";
    await ctx.reply("Введите модель (например: Granta):", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (step === "car_add_model") {
    data.model = text;
    ctx.session.pendingData = data;
    ctx.session.step = "car_add_year";
    await ctx.reply("Введите год выпуска (например: 2025):", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (step === "car_add_year") {
    const year = parseInt(text, 10);
    if (isNaN(year) || year < 1900 || year > new Date().getFullYear() + 1) {
      await ctx.reply("Некорректный год. Попробуйте снова:");
      return;
    }
    data.year = year;
    ctx.session.pendingData = data;
    ctx.session.step = "car_add_mileage";
    await ctx.reply("Введите текущий пробег в км:", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (step === "car_add_mileage") {
    const mileage = parseInt(text.replace(/\s/g, ""), 10);
    if (isNaN(mileage) || mileage < 0) {
      await ctx.reply("Некорректный пробег. Введите число:");
      return;
    }
    data.mileage = mileage;
    ctx.session.pendingData = data;
    ctx.session.step = "car_add_vin";
    await ctx.reply(
      "Введите VIN-номер (или отправьте `-` чтобы пропустить):",
      { reply_markup: cancelKeyboard() }
    );
    return;
  }

  if (step === "car_add_vin") {
    const vin = text === "-" ? undefined : text;

    // Проверка дубля
    const duplicate = await findDuplicateCar(
      ctx.env.DB,
      ctx.from!.id,
      String(data.make),
      String(data.model),
      Number(data.year)
    );
    if (duplicate) {
      ctx.session.step = undefined;
      ctx.session.pendingData = undefined;
      await ctx.reply(
        `⚠️ У тебя уже есть *${data.make} ${data.model} ${data.year}*. Добавление отменено.`,
        { parse_mode: "Markdown", reply_markup: mainMenu() }
      );
      return;
    }

    const carId = await createCar(
      ctx.env.DB,
      ctx.from!.id,
      String(data.make),
      String(data.model),
      Number(data.year),
      Number(data.mileage),
      vin
    );
    ctx.session.step = undefined;
    ctx.session.pendingData = undefined;
    await ctx.reply(
      `✅ Автомобиль *${data.make} ${data.model}* добавлен!`,
      { parse_mode: "Markdown" }
    );
    await handleCarSelect(ctx, carId);
    return;
  }
}

export async function handleMileageStep(ctx: MyContext) {
  const text = ctx.message?.text?.trim();
  if (!text) return;

  const carId = ctx.session.carId!;
  const mileage = parseInt(text.replace(/\s/g, ""), 10);
  if (isNaN(mileage) || mileage < 0) {
    await ctx.reply("Некорректное число. Введите пробег в км:");
    return;
  }

  const result = await updateMileage(ctx.env.DB, carId, ctx.from!.id, mileage);
  if (!result.ok) {
    await ctx.reply(`⚠️ ${result.reason}. Попробуйте снова:`);
    return;
  }

  const items = await getMaintenanceItems(ctx.env.DB, carId);
  const due = calcDueItems(items, mileage);

  ctx.session.step = undefined;
  ctx.session.carId = undefined;

  let reply = `✅ Пробег обновлён: *${mileage.toLocaleString("ru-RU")} км*`;

  if (due.length > 0) {
    reply += `\n\n⚠️ *Требует внимания:*\n`;
    for (const d of due) {
      const marker = d.overdue ? "🔴" : "🟡";
      let detail = "";
      if (d.kmRemaining != null) {
        detail +=
          d.kmRemaining <= 0
            ? ` — просрочено на ${Math.abs(d.kmRemaining).toLocaleString("ru-RU")} км`
            : ` — через ${d.kmRemaining.toLocaleString("ru-RU")} км`;
      }
      if (d.monthsRemaining != null) {
        detail +=
          d.monthsRemaining <= 0
            ? ` — просрочено по сроку`
            : ` — через ${d.monthsRemaining} мес.`;
      }
      reply += `${marker} ${d.item.name}${detail}\n`;
    }
  }

  await ctx.reply(reply, { parse_mode: "Markdown" });
}
