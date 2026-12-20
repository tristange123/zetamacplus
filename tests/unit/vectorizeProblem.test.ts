import { type Problem } from "@/types/frontendTypes";
import generateVector from "@/lib/training/vectorizeProblem";
import { checkGating } from "@/lib/training/bayes";

// bayes imports generateProblem, which pulls in the DB/auth-backed training fetcher.
jest.mock("@/lib/training/fetchTrainingProblems", () => ({ __esModule: true, default: jest.fn() }));

const FIRST_CARRY = 4;

function problem(operation: string, firstNum: number, secondNum: number, answer: number): Problem {
    return {
        operation,
        firstNum,
        secondNum,
        answer,
        statement: `${firstNum} ${operation} ${secondNum}`,
        solveTime: 1000,
        orderNumber: 0,
    } as Problem;
}

describe("generateVector", () => {
    test("addition without a units carry leaves the first-carry feature off", () => {
        expect(generateVector(problem("+", 23, 45, 68))[FIRST_CARRY]).toBe(0);
    });

    test("addition with a units carry turns the first-carry feature on", () => {
        expect(generateVector(problem("+", 27, 45, 72))[FIRST_CARRY]).toBe(1);
    });

    test("units digits summing to exactly 10 count as a carry", () => {
        expect(generateVector(problem("+", 23, 47, 70))[FIRST_CARRY]).toBe(1);
    });

    test.each([
        ["+", 27, 45, 72],
        ["-", 72, 45, 27],
        ["*", 12, 11, 132],
        ["/", 132, 11, 12],
    ])("%s vectors satisfy the per-operation gating layout", (operation, a, b, answer) => {
        const vector = generateVector(problem(operation as string, a as number, b as number, answer as number));
        expect(vector).toHaveLength(23);
        expect(() => checkGating(vector)).not.toThrow();
    });
});
