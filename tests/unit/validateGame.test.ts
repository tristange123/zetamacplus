import {
    SUBMIT_GRACE_SECONDS,
    validateSubmission,
    type ActiveGameForValidation,
    type StoredProblem,
} from "@/lib/game/validateGame";

const STARTED_AT = new Date("2026-12-20T12:00:00.000Z");
const TIME_FORMAT = 10;

function stored(orderNumber: number): StoredProblem {
    const firstNum = orderNumber + 2;
    return {
        operation: "+",
        firstNum,
        secondNum: 3,
        answer: firstNum + 3,
        statement: `${firstNum} + 3 = `,
        orderNumber,
    };
}

const game: ActiveGameForValidation = {
    problems: Array.from({ length: 5 }, (_, i) => stored(i)),
    startedAt: STARTED_AT,
    timeFormat: TIME_FORMAT,
};

function secondsAfterStart(seconds: number) {
    return new Date(STARTED_AT.getTime() + seconds * 1000);
}

// What the client sends: the problems it solved, in order, each with a solve time.
function solved(count: number, solveTime = 1) {
    return game.problems.slice(0, count).map((problem) => ({ ...problem, solveTime }));
}

const ON_TIME = secondsAfterStart(TIME_FORMAT + 1);

describe("validateSubmission", () => {
    test("scores a valid run by counting the solved problems", () => {
        const result = validateSubmission(game, solved(3), ON_TIME);
        expect(result).toEqual({
            ok: true,
            score: 3,
            problems: game.problems.slice(0, 3).map((problem) => ({ ...problem, solveTime: 1 })),
        });
    });

    test("accepts a run with no solved problems", () => {
        expect(validateSubmission(game, [], ON_TIME)).toEqual({ ok: true, score: 0, problems: [] });
    });

    test("saves the server's copy of each problem, not the client's statement", () => {
        const submitted = solved(1);
        submitted[0].statement = "tampered";
        const result = validateSubmission(game, submitted, ON_TIME);
        expect(result.ok && result.problems[0].statement).toBe(game.problems[0].statement);
    });

    describe("problems", () => {
        test("rejects a problem that differs from the one the server handed out", () => {
            const submitted = solved(2);
            submitted[1] = { ...submitted[1], answer: 999 };
            expect(validateSubmission(game, submitted, ON_TIME)).toEqual({
                ok: false,
                error: "Problem 1 does not match the game",
            });
        });

        test("rejects problems submitted out of order", () => {
            const submitted = [solved(2)[1], solved(2)[0]];
            expect(validateSubmission(game, submitted, ON_TIME).ok).toBe(false);
        });

        test("rejects more problems than the game contains", () => {
            const submitted = [...solved(5), { ...stored(5), solveTime: 1 }];
            expect(validateSubmission(game, submitted, ON_TIME)).toEqual({
                ok: false,
                error: "More problems than the game contains",
            });
        });

        test("rejects a submission that isn't a list", () => {
            expect(validateSubmission(game, { score: 999 }, ON_TIME).ok).toBe(false);
        });
    });

    describe("solve times", () => {
        test.each([
            ["negative", -1],
            ["longer than the game", TIME_FORMAT + 1],
            ["not a number", "1"],
            ["infinite", Infinity],
        ])("rejects a solve time that is %s", (_label, solveTime) => {
            const submitted = solved(1).map((problem) => ({ ...problem, solveTime }));
            expect(validateSubmission(game, submitted, ON_TIME)).toEqual({
                ok: false,
                error: "Problem 0 has an impossible solve time",
            });
        });

        test("rejects solve times that add up to well over the game length", () => {
            expect(validateSubmission(game, solved(5, 3), ON_TIME)).toEqual({
                ok: false,
                error: "Solve times add up to more than the game length",
            });
        });
    });

    describe("start and end times", () => {
        test("rejects a game submitted before it could have ended", () => {
            expect(validateSubmission(game, solved(1), secondsAfterStart(TIME_FORMAT - 5))).toEqual({
                ok: false,
                error: "Game submitted before it could have ended",
            });
        });

        test("rejects a game submitted after the grace period", () => {
            const late = secondsAfterStart(TIME_FORMAT + SUBMIT_GRACE_SECONDS + 1);
            expect(validateSubmission(game, solved(1), late)).toEqual({
                ok: false,
                error: "Game expired",
            });
        });

        test("accepts a game submitted right at the end of the grace period", () => {
            const lastMoment = secondsAfterStart(TIME_FORMAT + SUBMIT_GRACE_SECONDS);
            expect(validateSubmission(game, solved(1), lastMoment).ok).toBe(true);
        });
    });
});
