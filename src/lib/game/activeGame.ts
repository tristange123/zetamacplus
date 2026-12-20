import prisma from "@/lib/db/prisma";
import { type Prisma } from "@/generated/prisma/client";
import { DAILY_GAME_MODE, MAIN_GAME_MODES, BOUNDS, isMainGameMode } from "@/lib/game/gameModeGlobals";
import { generateProblem } from "@/lib/game/generateProblem";
import { ACTIVE_GAME_PROBLEMS, SUBMIT_GRACE_SECONDS, validateSubmission, type StoredProblem } from "@/lib/game/validateGame";
import { applyCompletedTest } from "@/lib/profile/applyCompletedTest";
import { type MainGameModeName, type Problem, type RankedGameModeName } from "@/types/frontendTypes";

// Active games older than this can no longer be submitted, so they're deleted when the next game starts.
const LONGEST_GAME_SECONDS = Math.max(
    DAILY_GAME_MODE.timeFormat,
    ...Object.values(MAIN_GAME_MODES).map((mode) => mode.timeFormat),
);
const STALE_GAME_MS = (LONGEST_GAME_SECONDS + SUBMIT_GRACE_SECONDS) * 1000 * 2;

export type StartedGame = {
    gameId: string,
    problems: Problem[],
};

export type CompleteGameResult =
    | { ok: true, testId: string, score: number }
    | { ok: false, status: 400 | 404, error: string };

export function rankedTimeFormat(gameMode: string): number | null {
    if (gameMode === "daily") return DAILY_GAME_MODE.timeFormat;
    if (isMainGameMode(gameMode)) return MAIN_GAME_MODES[gameMode].timeFormat;
    return null;
}

function toStoredProblem(problem: Problem, orderNumber: number): StoredProblem {
    return {
        operation: problem.operation,
        firstNum: problem.firstNum,
        secondNum: problem.secondNum,
        answer: problem.answer,
        statement: problem.statement,
        orderNumber,
    };
}

function generateGameProblems(gameMode: MainGameModeName): StoredProblem[] {
    const bounds = BOUNDS[MAIN_GAME_MODES[gameMode].problemType];
    return Array.from({ length: ACTIVE_GAME_PROBLEMS }, (_, i) => toStoredProblem(generateProblem(bounds, i), i));
}

/**
 * Starts a ranked game: the server picks the problems and records the start time.
 * Each start counts as an attempt. The daily game passes in today's shared problems.
 */
export async function createActiveGame(
    userId: string,
    gameMode: RankedGameModeName,
    dailyProblems?: Problem[],
): Promise<StartedGame> {
    let problems: StoredProblem[];
    if (gameMode === "daily") {
        if (!dailyProblems || dailyProblems.length === 0) {
            throw new Error("The daily game needs today's problems");
        }
        problems = dailyProblems.slice(0, ACTIVE_GAME_PROBLEMS).map(toStoredProblem);
    }
    else {
        problems = generateGameProblems(gameMode);
    }

    const startedAt = new Date();
    const [, , game] = await prisma.$transaction([
        prisma.activeGame.deleteMany({
            where: { startedAt: { lt: new Date(startedAt.getTime() - STALE_GAME_MS) } },
        }),
        prisma.profile.updateMany({
            where: { userId },
            data: { testsAttempted: { increment: 1 } },
        }),
        prisma.activeGame.create({
            data: {
                userId,
                gameMode,
                problems: problems as unknown as Prisma.InputJsonArray,
                startedAt,
            },
            select: { id: true },
        }),
    ]);

    return {
        gameId: game.id,
        problems: problems.map((problem) => ({ ...problem, solveTime: null })),
    };
}

/**
 * Submits a finished ranked game. The submission is checked against the stored game, then the
 * active game is deleted and the test, its problems and the profile stats are saved in one
 * transaction. Deleting the active game is what makes each game single-use: a second submit
 * (or two racing at once) finds nothing to delete.
 */
export async function completeActiveGame(
    userId: string,
    gameId: string,
    submittedProblems: unknown,
): Promise<CompleteGameResult> {
    const now = new Date();
    const active = await prisma.activeGame.findFirst({
        where: { id: gameId, userId },
    });
    if (!active) {
        return { ok: false, status: 404, error: "Game not found" };
    }

    const timeFormat = rankedTimeFormat(active.gameMode);
    const validation = timeFormat === null
        ? { ok: false as const, error: "Unknown game mode" }
        : validateSubmission(
            {
                problems: active.problems as unknown as StoredProblem[],
                startedAt: active.startedAt,
                timeFormat,
            },
            submittedProblems,
            now,
        );

    if (!validation.ok) {
        // A rejected submission still uses up the game, so it can't be retried with different data.
        await prisma.activeGame.deleteMany({ where: { id: gameId, userId } });
        return { ok: false, status: 400, error: validation.error };
    }

    const gameMode = active.gameMode as MainGameModeName | "daily";
    const testId = await prisma.$transaction(async (tx) => {
        const deleted = await tx.activeGame.deleteMany({ where: { id: gameId, userId } });
        if (deleted.count !== 1) {
            return null;
        }

        const test = await tx.test.create({
            data: {
                score: validation.score,
                gameMode,
                time: now,
                userId,
                completed: true,
                problems: {
                    createMany: {
                        data: validation.problems.map((problem) => ({
                            operation: problem.operation,
                            firstNum: problem.firstNum,
                            secondNum: problem.secondNum,
                            answer: problem.answer,
                            statement: problem.statement,
                            solveTime: problem.solveTime,
                            orderNumber: problem.orderNumber,
                            gameMode,
                        })),
                    },
                },
            },
            select: { id: true },
        });

        await applyCompletedTest(tx, userId, { id: test.id, score: validation.score, gameMode });
        return test.id;
    }, { timeout: 15_000 });

    if (!testId) {
        return { ok: false, status: 404, error: "Game not found" };
    }
    return { ok: true, testId, score: validation.score };
}
