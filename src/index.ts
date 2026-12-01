import { Bot, webhookCallback, session } from "grammy";
import type { Env, MyContext, SessionData } from "./types";
import { mainMenu } from "./keyboards";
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
} from "./handlers/parts";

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

    // KV-backed sessions — write через waitUntil чтобы не блокировать ответ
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
              env.SESSIONS.put(key, JSON.stringify(value), {
                expirationTtl: 3600,
              }).catch((err) => console.error("Session write failed:", err))
            );
            return Promise.resolve();
          },
          delete: (key) => {
            ctx.waitUntil(
              env.SESSIONS.delete(key).catch((err) =>
                console.error("Session delete failed:", err)
              )
            );
            return Promise.resolve();
          },
        },
      })
    );

    // Auth guard — явная проверка числового ID
    bot.use(async (ctx, next) => {
      const allowedId = parseInt(env.ALLOWED_USER_ID, 10);
      if (ctx.from?.id !== allowedId) {
        await ctx.reply("⛔ Доступ запрещён.");
        return;
      }
      await next();
    });

    // Прокидываем env в контекст
    bot.use(async (ctx, next) => {
      (ctx as any).env = env;
      await next();
    });

    // ── Commands ─────────────────────────────────────────────────────────────
    bot.command("start", async (ctx) => {
      await ctx.reply(
        "🚗 *TGGarage* — твой личный автомобильный журнал.\n\nВыбери действие:",
        { parse_mode: "Markdown", reply_markup: mainMenu() }
      );
    });

    bot.command("menu", async (ctx) => {
      await ctx.reply("Главное меню:", { reply_markup: mainMenu() });
    });

    bot.command("cancel", async (ctx) => {
      ctx.session.step = undefined;
      ctx.session.pendingData = undefined;
      ctx.session.carId = undefined;
      await ctx.reply("Отменено.", { reply_markup: mainMenu() });
    });

    // ── Callback queries ──────────────────────────────────────────────────────
    bot.on("callback_query:data", async (ctx) => {
      const data = ctx.callbackQuery.data;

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

      await ctx.answerCallbackQuery("Неизвестная команда");
    });

    // ── Text messages (multi-step flows) ──────────────────────────────────────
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
    });

    return webhookCallback(bot, "cloudflare-mod")(request);
  },
};
