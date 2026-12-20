import { expect, test } from "@playwright/test";
import prisma from "@/lib/db/prisma";
import { addUtcDays, getUtcDayStart } from "@/lib/time/utcDate";
import { DAILY_GAME_MODE } from "@/lib/game/gameModeGlobals";
import LoginPage from "../pages/LoginPage";

test("daily streak carries over from yesterday and a game can only be submitted once", async ({page}) => {
    test.setTimeout(90_000);

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const email = `daily-streak-${suffix}@example.com`;
    const username = `daily-streak-${suffix}`;
    const loginPage = new LoginPage(page);

    await loginPage.goto();
    await loginPage.register(username, email, "pizza2122", "pizza2122");
    await expect(page.getByText("Email verification required")).toBeVisible();
    await prisma.user.update({
        where: {email},
        data: {emailVerified: true},
    });

    const user = await prisma.user.findUniqueOrThrow({where: {email}});
    const today = getUtcDayStart();
    const yesterday = addUtcDays(today, -1);
    const twoDaysAgo = addUtcDays(today, -2);

    await prisma.test.createMany({
        data: [
            {
                score: 2,
                time: twoDaysAgo,
                gameMode: "daily",
                userId: user.id,
                completed: true,
            },
            {
                score: 3,
                time: yesterday,
                gameMode: "daily",
                userId: user.id,
                completed: true,
            },
        ],
    });
    await prisma.profile.update({
        where: {userId: user.id},
        data: {
            dailyStreak: 2,
            dailyLongestStreak: 2,
            dailyLastCompletedAt: yesterday,
        },
    });

    // Yesterday's streak is still shown, but the flame is only red once today's daily is played
    await page.goto("/");
    // The home page renders a daily card for small screens and one in the wide-screen sidebar; only one is visible.
    const streakBadge = page.getByLabel(/^Current streak:/).filter({visible: true});
    await expect(streakBadge).toHaveAttribute("aria-label", "Current streak: 2 days");
    await expect(streakBadge.locator("svg")).toHaveClass(/text-gray-400/);

    // Today's daily, already played: the server started it just over two minutes ago.
    const activeGame = await prisma.activeGame.create({
        data: {
            userId: user.id,
            gameMode: "daily",
            problems: [],
            startedAt: new Date(Date.now() - (DAILY_GAME_MODE.timeFormat + 1) * 1000),
        },
    });

    // The score comes from the server, so a client-sent score is ignored, and a game can only be submitted once.
    const submission = {gameId: activeGame.id, problems: [], score: 50};
    const firstSubmit = await page.request.post("/api/game/complete", {data: submission});
    const duplicateSubmit = await page.request.post("/api/game/complete", {data: submission});
    expect(firstSubmit.status()).toBe(201);
    expect(await firstSubmit.json()).toMatchObject({score: 0});
    expect(duplicateSubmit.status()).toBe(404);

    const profile = await prisma.profile.findUniqueOrThrow({
        where: {userId: user.id},
    });
    expect(profile.dailyStreak).toBe(3);
    expect(profile.dailyLongestStreak).toBe(3);
    expect(profile.dailyTotalTests).toBe(3);
    expect(profile.dailyLastCompletedAt?.toISOString()).toBe(today.toISOString());

    await page.reload();
    await expect(streakBadge).toHaveAttribute("aria-label", "Current streak: 3 days");
    await expect(streakBadge.locator("svg")).toHaveClass(/fill-red-500/);

    await page.goto("/stats");
    await expect(page.getByText("Current streak", {exact: true}).locator("..")).toContainText("3 days");
    await expect(page.getByText("Best streak", {exact: true}).locator("..")).toContainText("3 days");
});
