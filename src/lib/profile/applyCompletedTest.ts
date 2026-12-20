import { type Prisma } from "@/generated/prisma/client";
import { buildProfileStats } from "@/lib/profile/buildProfileStats";
import { type MainGameModeName } from "@/types/frontendTypes";

export class ProfileNotFoundError extends Error {
    constructor() {
        super("Profile not found");
    }
}

type CompletedTest = {
    id: string,
    score: number,
    gameMode: MainGameModeName | "daily",
};

/**
 * Updates the cached stats on a profile for a newly saved test. Runs inside the caller's
 * transaction, and locks the profile row first so two games finishing at once can't
 * overwrite each other's update.
 */
export async function applyCompletedTest(
    tx: Prisma.TransactionClient,
    userId: string,
    test: CompletedTest,
): Promise<void> {
    await tx.$executeRaw`SELECT 1 FROM "Profile" WHERE "userId" = ${userId} FOR UPDATE`;

    const profile = await tx.profile.findUnique({ where: { userId } });
    if (!profile) {
        throw new ProfileNotFoundError();
    }

    if (test.gameMode === "daily") {
        // Daily stats include streaks, so rebuild them from every test.
        const userTests = await tx.test.findMany({
            where: { userId },
            select: {
                id: true,
                score: true,
                time: true,
                gameMode: true,
                userId: true,
                completed: true,
            },
            orderBy: [
                { time: "desc" },
                { id: "desc" },
            ],
        });

        await tx.profile.update({
            where: { userId },
            data: buildProfileStats(userTests),
        });
        return;
    }

    const gameMode = test.gameMode;

    const pastTenTests = [...profile[`${gameMode}PastTenTests`]];
    pastTenTests.unshift(test.score);
    if (pastTenTests.length > 10) {
        pastTenTests.pop();
    }

    let totalTests = profile[`${gameMode}TotalTests`];
    const average = (profile[`${gameMode}Average`] * totalTests + test.score) / (totalTests + 1);
    totalTests += 1;

    let first = profile[`${gameMode}_1`];
    let second = profile[`${gameMode}_2`];
    let third = profile[`${gameMode}_3`];
    const currentTopTestIds = [first, second, third].filter((testId): testId is string => testId !== null);
    const currentTopTests = await tx.test.findMany({
        where: {
            id: { in: currentTopTestIds },
            userId,
        },
        select: { id: true, score: true },
    });
    const scoreByTestId = new Map(currentTopTests.map((topTest) => [topTest.id, topTest.score]));
    const firstScore = first ? scoreByTestId.get(first) ?? Number.NEGATIVE_INFINITY : Number.NEGATIVE_INFINITY;
    const secondScore = second ? scoreByTestId.get(second) ?? Number.NEGATIVE_INFINITY : Number.NEGATIVE_INFINITY;
    const thirdScore = third ? scoreByTestId.get(third) ?? Number.NEGATIVE_INFINITY : Number.NEGATIVE_INFINITY;

    if (test.score > firstScore) {
        third = second;
        second = first;
        first = test.id;
    }
    else if (test.score > secondScore) {
        third = second;
        second = test.id;
    }
    else if (test.score > thirdScore) {
        third = test.id;
    }

    await tx.profile.update({
        where: { userId },
        data: {
            [`${gameMode}PastTenTests`]: pastTenTests,
            [`${gameMode}Average`]: average,
            [`${gameMode}TotalTests`]: totalTests,
            [`${gameMode}_1`]: first,
            [`${gameMode}_2`]: second,
            [`${gameMode}_3`]: third,
            [`${gameMode}ProblemsSolved`]: { increment: test.score },
            testsCompleted: { increment: 1 },
        },
    });
}
