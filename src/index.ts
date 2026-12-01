import { Bot, webhookCallback, session } from "grammy";
import type { Env, MyContext, SessionData } from "./types";
import { mainMenu, persistentMenu } from "./keyboards";
import {
  handleCarsList,
  handleCarSelect,
  handleCarAdd,
  handleMileageUpdate,
  handleCarAddStep,
  handleMileageStep,
} from "./handlers/cars";
import {
  handleMaintenanceStatus,
  handleMaintenanceAdd,
  handleMaintenanceAddStep,
  handleMaintenanceDoneList,
  handleMaintenanceDone,
  handleMaintenanceDoneStep,
} from "./handlers/maintenance";
import {
  handleFuelAdd,
  handleFuelAddStep,
  handleFuelStats,
} from "./handlers/fuel";
import {
  handlePartsList,
  handlePartInstall,
  handlePartInstallStep,
  handlePartRemove,
  handlePartRemoveStep,
  handlePartReinstall,
  handlePartReinstallStep,
} from "./handlers/parts";
import { handleExport, handleImportStart, handleImportFile } from "./handlers/backup";

function validateEnv(env: Env): string | null {
  if (!env.BOT_TOKEN) return "BOT_TOKEN не задан";
  if (!env.BOT_INFO) return "BOT_INFO не задан";
  const uid = parseInt(env.ALLOWED_USER_ID, 10);
  if (isNaN(uid) || uid <= 0) return "ALLOWED_USER_ID не задан или некорректен";
  return null;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const envError = validateEnv(env);
    if (envError) {
      console.error("Ошибка конфигурации:", envError);
      return new Response("Internal Server Error", { status: 500 });
    }

    const bot = new Bot<MyContext>(env.BOT_TOKEN, {
      botInfo: JSON.parse(env.BOT_INFO),
    });

    // KV-backed sessions
    bot.use(
      session<SessionData, MyContext>({
        initial: () => ({}),
        storage: {
          read: async (key) => {
            const val = await env.SESSIONS.get(key);
            return val ? JSON.parse(val) : undefined;
          },
          write: (key, value) => {
            ctx.waitUntil(
              env.SESSIONS.put(key, JSON.stringify(value), { expirationTtl: 3600 })
                .catch((err) => console.error("Session write failed:", err))
            );
            return Promise.resolve();
          },
          delete: (key) => {
            ctx.waitUntil(
              env.SESSIONS.delete(key)
                .catch((err) => console.error("Session delete failed:", err))
            );
            return Promise.resolve();
          },
        },
      })
    );

    // Auth guard
    bot.use(async (ctx, next) => {
      const allowedId = parseInt(env.ALLOWED_USER_ID, 10);
      if (ctx.from?.id !== allowedId) {
        await ctx.reply("⛔ Доступ запрещён.");
        return;
      }
      await next();
    });

    // Attach env to context
    bot.use(async (ctx, next) => {
      (ctx as any).env = env;
      await next();
    });

    // ── Commands ──────────────────────────────────────────────────────────────
    bot.command("start", async (ctx) => {
      await ctx.reply(
        "🚗 *TGGarage* — твой личный автомобильный журнал.",
        {
          parse_mode: "Markdown",
          reply_markup: persistentMenu(),
        }
      );
      await ctx.reply("Выбери действие:", { reply_markup: mainMenu() });
    });

    bot.command("menu", async (ctx) => {
      await ctx.reply("Главное меню:", { reply_markup: mainMenu() });
    });

    bot.command("export", async (ctx) => handleExport(ctx));
    bot.command("import", async (ctx) => handleImportStart(ctx));

    bot.command("cancel", async (ctx) => {
      ctx.session.step = undefined;
      ctx.session.pendingData = undefined;
      ctx.session.carId = undefined;
      await ctx.reply("Отменено.", { reply_markup: mainMenu() });
    });

    // ── Callback queries ──────────────────────────────────────────────────────
    bot.on("callback_query:data", async (ctx) => {
      const data = ctx.callbackQuery.data;

      // Кнопка «Текущий пробег» — подставляет значение как текстовое сообщение
      if (data.startsWith("use_current_mileage:")) {
        const mileage = data.split(":")[1];
        await ctx.answerCallbackQuery();
        // Эмулируем ввод числа через fake message text
        (ctx.message as any) = { text: mileage, from: ctx.from };
        const step = ctx.session.step;
        if (step === "mileage_update") return handleMileageStep(ctx);
        if (step === "part_install_km") return handlePartInstallStep(ctx);
        if (step === "part_remove_km") return handlePartRemoveStep(ctx);
        if (step === "part_reinstall_km") return handlePartReinstallStep(ctx);
        if (step === "maintenance_done_mileage") return handleMaintenanceDoneStep(ctx);
        if (step === "fuel_add_mileage") return handleFuelAddStep(ctx);
        return;
      }

      if (data === "main_menu") {
        await ctx.answerCallbackQuery();
        await ctx.editMessageText("Главное меню:", { reply_markup: mainMenu() });
        return;
      }

      if (data === "cancel") {
        ctx.session.step = undefined;
        ctx.session.pendingData = undefined;
        ctx.session.carId = undefined;
        await ctx.answerCallbackQuery("Отменено");
        await ctx.editMessageText("Главное меню:", { reply_markup: mainMenu() });
        return;
      }

      if (data === "cars_list") return handleCarsList(ctx);
      if (data === "car_add") return handleCarAdd(ctx);

      if (data.startsWith("car_select:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handleCarSelect(ctx, carId);
      }

      if (data.startsWith("mileage_update:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handleMileageUpdate(ctx, carId);
      }

      if (data.startsWith("maintenance_status:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handleMaintenanceStatus(ctx, carId);
      }

      if (data.startsWith("maintenance_add:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handleMaintenanceAdd(ctx, carId);
      }

      if (data.startsWith("maintenance_done_list:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handleMaintenanceDoneList(ctx, carId);
      }

      if (data.startsWith("maintenance_done:")) {
        const [, itemIdStr, carIdStr] = data.split(":");
        const itemId = parseInt(itemIdStr, 10);
        const carId = parseInt(carIdStr, 10);
        if (isNaN(itemId) || isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handleMaintenanceDone(ctx, itemId, carId);
      }

      if (data.startsWith("fuel_add:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handleFuelAdd(ctx, carId);
      }

      if (data.startsWith("fuel_stats:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handleFuelStats(ctx, carId);
      }

      if (data.startsWith("parts_list:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handlePartsList(ctx, carId);
      }

      if (data.startsWith("part_install:")) {
        const carId = parseInt(data.split(":")[1], 10);
        if (isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handlePartInstall(ctx, carId);
      }

      if (data.startsWith("part_remove:")) {
        const [, partIdStr, carIdStr] = data.split(":");
        const partId = parseInt(partIdStr, 10);
        const carId = parseInt(carIdStr, 10);
        if (isNaN(partId) || isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handlePartRemove(ctx, partId, carId);
      }

      if (data.startsWith("part_reinstall:")) {
        const [, partIdStr, carIdStr] = data.split(":");
        const partId = parseInt(partIdStr, 10);
        const carId = parseInt(carIdStr, 10);
        if (isNaN(partId) || isNaN(carId)) { await ctx.answerCallbackQuery("Ошибка"); return; }
        return handlePartReinstall(ctx, partId, carId);
      }

      await ctx.answerCallbackQuery("Неизвестная команда");
    });

    // ── Reply keyboard buttons ────────────────────────────────────────────────
    bot.hears("🚗 Мои авто", async (ctx) => {
      const cars = await (await import("./db")).getCars(ctx.env.DB, ctx.from!.id);
      await ctx.reply("Ваши автомобили:", {
        reply_markup: (await import("./keyboards")).carsKeyboard(cars),
      });
    });

    bot.hears("➕ Добавить авто", async (ctx) => {
      ctx.session.step = "car_add_make";
      ctx.session.pendingData = {};
      await ctx.reply("Введите марку автомобиля (например: Lada):", {
        reply_markup: (await import("./keyboards")).cancelKeyboard(),
      });
    });

    bot.hears("📤 Экспорт", async (ctx) => handleExport(ctx));
    bot.hears("📥 Импорт", async (ctx) => handleImportStart(ctx));

    bot.hears("❌ Отмена", async (ctx) => {
      ctx.session.step = undefined;
      ctx.session.pendingData = undefined;
      ctx.session.carId = undefined;
      await ctx.reply("Отменено.", { reply_markup: mainMenu() });
    });

    // ── Text messages (multi-step flows) ──────────────────────────────────────
    bot.on("message:document", async (ctx) => {
      if (ctx.session.step === "import_waiting_file") {
        return handleImportFile(ctx);
      }
    });

    bot.on("message:text", async (ctx) => {
      const step = ctx.session.step;
      if (!step) {
        await ctx.reply("Используй кнопки меню или команду /menu.");
        return;
      }

      if (step.startsWith("car_add_")) return handleCarAddStep(ctx);
      if (step === "mileage_update") return handleMileageStep(ctx);
      if (step.startsWith("maintenance_add_")) return handleMaintenanceAddStep(ctx);
      if (step.startsWith("maintenance_done_")) return handleMaintenanceDoneStep(ctx);
      if (step.startsWith("fuel_add_")) return handleFuelAddStep(ctx);
      if (step.startsWith("part_install_")) return handlePartInstallStep(ctx);
      if (step === "part_remove_km") return handlePartRemoveStep(ctx);
      if (step === "part_reinstall_km") return handlePartReinstallStep(ctx);
    });

    return webhookCallback(bot, "cloudflare-mod")(request);
  },
};
