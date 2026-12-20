import { type Problem } from "@/types/frontendTypes";

// How many problems the server generates for each ranked game. Far more than anyone can solve
// in the longest mode, so a real player never runs out.
export const ACTIVE_GAME_PROBLEMS = 1000;

// Fastest believable time for a single problem, in seconds.
export const MIN_SOLVE_TIME_SECONDS = 0;

// How long after the game's end a submission is still accepted (network, slow page load).
export const SUBMIT_GRACE_SECONDS = 30;

// Allowed clock and rounding slack when checking that the game actually lasted its full length.
const EARLY_SUBMIT_TOLERANCE_SECONDS = 1;
const SOLVE_TIME_SUM_TOLERANCE_SECONDS = 1;

// A problem as the server stores it for an active game: everything except the solve time.
export type StoredProblem = Omit<Problem, "solveTime">;

export type ActiveGameForValidation = {
    problems: StoredProblem[],
    startedAt: Date,
    timeFormat: number,
};

export type ValidatedProblem = StoredProblem & { solveTime: number };

export type ValidationResult =
    | { ok: true, score: number, problems: ValidatedProblem[] }
    | { ok: false, error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function fail(error: string): ValidationResult {
    return { ok: false, error };
}

/**
 * Checks a finished game against what the server handed out. The score is never taken from the
 * client: it is the number of solved problems that pass these checks.
 *
 * - Problems: the i-th submitted problem must be exactly the i-th stored problem.
 * - Solve times: each one must be a believable number, and together they can't exceed the game length.
 * - Start and end times: measured on the server, the game must have run its full length and
 *   been submitted within the grace period after it ended.
 */
export function validateSubmission(
    game: ActiveGameForValidation,
    submitted: unknown,
    now: Date,
): ValidationResult {
    const elapsedSeconds = (now.getTime() - game.startedAt.getTime()) / 1000;
    if (elapsedSeconds < game.timeFormat - EARLY_SUBMIT_TOLERANCE_SECONDS) {
        return fail("Game submitted before it could have ended");
    }
    if (elapsedSeconds > game.timeFormat + SUBMIT_GRACE_SECONDS) {
        return fail("Game expired");
    }

    if (!Array.isArray(submitted)) {
        return fail("Problems must be a list");
    }
    if (submitted.length > game.problems.length) {
        return fail("More problems than the game contains");
    }

    const problems: ValidatedProblem[] = [];
    let totalSolveTime = 0;

    for (let i = 0; i < submitted.length; i++) {
        const entry = submitted[i];
        const stored = game.problems[i];
        if (!isRecord(entry)) {
            return fail(`Problem ${i} is malformed`);
        }

        if (
            entry.orderNumber !== i
            || entry.operation !== stored.operation
            || entry.firstNum !== stored.firstNum
            || entry.secondNum !== stored.secondNum
            || entry.answer !== stored.answer
        ) {
            return fail(`Problem ${i} does not match the game`);
        }

        const solveTime = entry.solveTime;
        if (
            typeof solveTime !== "number"
            || !Number.isFinite(solveTime)
            || solveTime < MIN_SOLVE_TIME_SECONDS
            || solveTime > game.timeFormat
        ) {
            return fail(`Problem ${i} has an impossible solve time`);
        }

        totalSolveTime += solveTime;
        // Saved from the server's copy; only the solve time comes from the client.
        problems.push({ ...stored, orderNumber: i, solveTime });
    }

    if (totalSolveTime > game.timeFormat + SOLVE_TIME_SUM_TOLERANCE_SECONDS) {
        return fail("Solve times add up to more than the game length");
    }

    return { ok: true, score: problems.length, problems };
}
