import { Bot } from "grammy";
import { Database } from "bun:sqlite";

const token = process.env.BOT_TOKEN;

if (!token) {
  throw new Error("BOT_TOKEN не знайдено. Додай токен у файл .env");
}

const bot = new Bot(token);

// Створюємо базу даних
const db = new Database("database.sqlite");

// Таблиця users
db.run(`
  CREATE TABLE IF NOT EXISTS users (
    telegram_id INTEGER PRIMARY KEY,
    age INTEGER,
    weight REAL,
    height REAL,
    sex TEXT,
    activity_level TEXT,
    bmr REAL,
    tdee REAL
  )
`);

// Таблиця meals
db.run(`
  CREATE TABLE IF NOT EXISTS meals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    raw_text TEXT,
    calories_estimated REAL,
    timestamp TEXT
  )
`);

type Sex = "male" | "female";
type Activity = "low" | "light" | "medium" | "high";

type UserState = {
  mode: "set_profile" | "add_meal" | "delete_meal";
  step?: "age" | "height" | "weight" | "sex" | "activity";
  data?: {
    age?: number;
    height?: number;
    weight?: number;
    sex?: Sex;
    activity?: Activity;
  };
};

const userStates = new Map<number, UserState>();

function calculateBMR(weight: number, height: number, age: number, sex: Sex): number {
  if (sex === "male") {
    return 10 * weight + 6.25 * height - 5 * age + 5;
  }

  return 10 * weight + 6.25 * height - 5 * age - 161;
}

function calculateTDEE(bmr: number, activity: Activity): number {
  const activityLevels: Record<Activity, number> = {
    low: 1.2,
    light: 1.375,
    medium: 1.55,
    high: 1.725,
  };

  return bmr * activityLevels[activity];
}

bot.command("start", async (ctx) => {
  await ctx.reply(
    "Привіт! Я бот для підрахунку калорій 🧮🤖\n\n" +
      "Команди:\n" +
      "/set_profile — створити або оновити профіль\n" +
      "/my_profile — показати профіль\n" +
      "/add_meal — додати прийом їжі\n" +
      "/today — показати їжу за сьогодні\n" +
      "/delete_meal — видалити прийом їжі"
  );
});

bot.command("help", async (ctx) => {
  await ctx.reply(
    "Доступні команди:\n\n" +
      "/start — запуск бота\n" +
      "/help — список команд\n" +
      "/set_profile — ввести дані користувача\n" +
      "/my_profile — переглянути профіль\n" +
      "/add_meal — записати прийом їжі\n" +
      "/today — показати прийоми їжі за сьогодні\n" +
      "/delete_meal — видалити прийом їжі"
  );
});

bot.command("set_profile", async (ctx) => {
  const userId = ctx.from?.id;

  if (!userId) {
    await ctx.reply("Не вдалося визначити користувача.");
    return;
  }

  userStates.set(userId, {
    mode: "set_profile",
    step: "age",
    data: {},
  });

  await ctx.reply("Введи свій вік:");
});

bot.command("my_profile", async (ctx) => {
  const userId = ctx.from?.id;

  if (!userId) {
    await ctx.reply("Не вдалося визначити користувача.");
    return;
  }

  const profile = db
    .query("SELECT * FROM users WHERE telegram_id = ?")
    .get(userId) as any;

  if (!profile) {
    await ctx.reply("Профіль ще не створено. Спочатку введи /set_profile");
    return;
  }

  await ctx.reply(
    "Твій профіль 👤\n\n" +
      `Вік: ${profile.age}\n` +
      `Зріст: ${profile.height} см\n` +
      `Вага: ${profile.weight} кг\n` +
      `Стать: ${profile.sex}\n` +
      `Активність: ${profile.activity_level}\n\n` +
      `BMR: ${Math.round(profile.bmr)} kcal\n` +
      `TDEE: ${Math.round(profile.tdee)} kcal`
  );
});

bot.command("add_meal", async (ctx) => {
  const userId = ctx.from?.id;

  if (!userId) {
    await ctx.reply("Не вдалося визначити користувача.");
    return;
  }

  userStates.set(userId, {
    mode: "add_meal",
  });

  await ctx.reply("Що ви їли?");
});

bot.command("today", async (ctx) => {
  const userId = ctx.from?.id;

  if (!userId) {
    await ctx.reply("Не вдалося визначити користувача.");
    return;
  }

  const today = new Date().toISOString().slice(0, 10);

  const meals = db
    .query(`
      SELECT * FROM meals
      WHERE user_id = ?
      AND date(timestamp) = date(?)
      ORDER BY timestamp ASC
    `)
    .all(userId, today) as any[];

  if (meals.length === 0) {
    await ctx.reply("Сьогодні ще немає записаних прийомів їжі.");
    return;
  }

  const totalCalories = meals.reduce((sum, meal) => {
    return sum + Number(meal.calories_estimated);
  }, 0);

  const mealsList = meals
    .map((meal, index) => {
      const time = new Date(meal.timestamp).toLocaleTimeString("uk-UA", {
        hour: "2-digit",
        minute: "2-digit",
      });

      return `${index + 1}. ${meal.raw_text} — ${meal.calories_estimated} kcal, ${time}`;
    })
    .join("\n");

  await ctx.reply(
    "Сьогодні ви зʼїли:\n\n" +
      mealsList +
      `\n\nВсього: ${totalCalories} kcal`
  );
});

bot.command("delete_meal", async (ctx) => {
  const userId = ctx.from?.id;

  if (!userId) {
    await ctx.reply("Не вдалося визначити користувача.");
    return;
  }

  const today = new Date().toISOString().slice(0, 10);

  const meals = db
    .query(`
      SELECT * FROM meals
      WHERE user_id = ?
      AND date(timestamp) = date(?)
      ORDER BY timestamp ASC
    `)
    .all(userId, today) as any[];

  if (meals.length === 0) {
    await ctx.reply("Сьогодні немає прийомів їжі для видалення.");
    return;
  }

  const mealsList = meals
    .map((meal) => {
      const time = new Date(meal.timestamp).toLocaleTimeString("uk-UA", {
        hour: "2-digit",
        minute: "2-digit",
      });

      return `ID ${meal.id}: ${meal.raw_text} — ${time}`;
    })
    .join("\n");

  userStates.set(userId, {
    mode: "delete_meal",
  });

  await ctx.reply(
    "Оберіть ID прийому їжі, який потрібно видалити:\n\n" + mealsList
  );
});

bot.on("message:text", async (ctx) => {
  const userId = ctx.from?.id;

  if (!userId) {
    await ctx.reply("Не вдалося визначити користувача.");
    return;
  }

  const state = userStates.get(userId);
  const text = ctx.message.text.trim().toLowerCase();

  if (!state) {
    await ctx.reply("Я отримав твоє повідомлення. Для списку команд введи /help");
    return;
  }

  if (state.mode === "delete_meal") {
    const mealId = Number(text);

    if (isNaN(mealId)) {
      await ctx.reply("Введи числовий ID прийому їжі.");
      return;
    }

    const meal = db
      .query(`
        SELECT * FROM meals
        WHERE id = ?
        AND user_id = ?
      `)
      .get(mealId, userId) as any;

    if (!meal) {
      await ctx.reply("Прийом їжі з таким ID не знайдено. Спробуй ще раз:");
      return;
    }

    db.run(
      `
      DELETE FROM meals
      WHERE id = ?
      AND user_id = ?
    `,
      [mealId, userId]
    );

    userStates.delete(userId);

    await ctx.reply("Прийом їжі видалено ✅");
    return;
  }

  if (state.mode === "add_meal") {
    const rawText = ctx.message.text.trim();
    const timestamp = new Date().toISOString();

    db.run(
      `
      INSERT INTO meals (user_id, raw_text, calories_estimated, timestamp)
      VALUES (?, ?, ?, ?)
    `,
      [userId, rawText, 0, timestamp]
    );

    userStates.delete(userId);

    await ctx.reply("Прийом їжі збережено ✅");
    return;
  }

  if (state.mode === "set_profile") {
    if (state.step === "age") {
      const age = Number(text);

      if (isNaN(age) || age < 10 || age > 100) {
        await ctx.reply("Вік має бути числом від 10 до 100. Введи вік ще раз:");
        return;
      }

      state.data!.age = age;
      state.step = "height";

      await ctx.reply("Введи свій зріст у сантиметрах:");
      return;
    }

    if (state.step === "height") {
      const height = Number(text);

      if (isNaN(height) || height < 100 || height > 250) {
        await ctx.reply("Зріст має бути числом від 100 до 250. Введи зріст ще раз:");
        return;
      }

      state.data!.height = height;
      state.step = "weight";

      await ctx.reply("Введи свою вагу в кілограмах:");
      return;
    }

    if (state.step === "weight") {
      const weight = Number(text);

      if (isNaN(weight) || weight < 30 || weight > 300) {
        await ctx.reply("Вага має бути числом від 30 до 300. Введи вагу ще раз:");
        return;
      }

      state.data!.weight = weight;
      state.step = "sex";

      await ctx.reply("Введи свою стать: male або female");
      return;
    }

    if (state.step === "sex") {
      if (text !== "male" && text !== "female") {
        await ctx.reply("Стать потрібно ввести як male або female. Спробуй ще раз:");
        return;
      }

      state.data!.sex = text;
      state.step = "activity";

      await ctx.reply(
        "Введи рівень активності:\n\n" +
          "low — низька активність\n" +
          "light — легка активність\n" +
          "medium — середня активність\n" +
          "high — висока активність"
      );
      return;
    }

    if (state.step === "activity") {
      if (text !== "low" && text !== "light" && text !== "medium" && text !== "high") {
        await ctx.reply("Введи один із варіантів: low, light, medium, high");
        return;
      }

      state.data!.activity = text;

      const age = state.data!.age!;
      const height = state.data!.height!;
      const weight = state.data!.weight!;
      const sex = state.data!.sex!;
      const activity = state.data!.activity!;

      const bmr = calculateBMR(weight, height, age, sex);
      const tdee = calculateTDEE(bmr, activity);

      db.run(
        `
        INSERT INTO users (
          telegram_id,
          age,
          weight,
          height,
          sex,
          activity_level,
          bmr,
          tdee
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(telegram_id) DO UPDATE SET
          age = excluded.age,
          weight = excluded.weight,
          height = excluded.height,
          sex = excluded.sex,
          activity_level = excluded.activity_level,
          bmr = excluded.bmr,
          tdee = excluded.tdee
      `,
        [userId, age, weight, height, sex, activity, bmr, tdee]
      );

      userStates.delete(userId);

      await ctx.reply(
        "Профіль збережено в базу даних ✅\n\n" +
          `Вік: ${age}\n` +
          `Зріст: ${height} см\n` +
          `Вага: ${weight} кг\n` +
          `Стать: ${sex}\n` +
          `Активність: ${activity}\n\n` +
          `BMR: ${Math.round(bmr)} kcal\n` +
          `TDEE: ${Math.round(tdee)} kcal`
      );
    }
  }
});

bot.start();

console.log("Бот запущений...");