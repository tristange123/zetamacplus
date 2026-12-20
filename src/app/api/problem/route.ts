import { NextResponse } from "next/server";
import prisma from '@/lib/db/prisma';
import {type Problem} from '@/types/frontendTypes'
import requireSession from '@/lib/auth/requireSession';

type problemRequest = {
    testId : string
    gameMode: string,
    problemSet: Problem[]
}

export async function GET(req: Request){
    try{
        const {searchParams} = new URL(req.url);
        const testId = searchParams.get('testId');
        if (!testId){
            return NextResponse.json({error: 'Missing test id'}, {status: 400});
        }

        const problems = await prisma.problem.findMany({
            where: {
                testId
            },
            orderBy: {
                orderNumber: 'asc'
            }
        });

        return NextResponse.json(problems);
    }
    catch(err: unknown){
        console.log(err);
        return NextResponse.json({error: "Server Error"}, {status: 500});
    }
}

function isValidProblem(problem: Problem): boolean {
    return typeof problem.firstNum === "number"
        && typeof problem.secondNum === "number"
        && typeof problem.answer === "number"
        && typeof problem.solveTime === "number"
        && typeof problem.operation === "string"
        && typeof problem.orderNumber === "number";
}

export async function POST(req: Request){
    try{
        const session = await requireSession();
        const problemRequest: problemRequest = await req.json();
        if (!(problemRequest.testId) || !(problemRequest.gameMode) || !Array.isArray(problemRequest.problemSet)){
            return NextResponse.json({error: 'Missing Field'}, {status: 400});
        }

        const {testId, gameMode, problemSet} = problemRequest;
        if (!problemSet.every(isValidProblem)){
            return NextResponse.json({error: 'Missing Field'}, {status: 400});
        }

        const test = await prisma.test.findUnique({
            where: { id: testId },
            select: { userId: true, _count: { select: { problems: true } } },
        });
        if (!test){
            return NextResponse.json({error: 'Test not found'}, {status: 404});
        }
        // Only the owner can attach problems, and only once.
        if (test.userId !== session.user.id){
            return NextResponse.json({error: "Unauthorized User"}, {status: 403});
        }
        if (test._count.problems > 0){
            return NextResponse.json({error: 'Problems already saved for this test'}, {status: 409});
        }

        await prisma.problem.createMany({
            data: problemSet.map((problem) => ({
                firstNum: problem.firstNum,
                secondNum: problem.secondNum,
                operation: problem.operation,
                statement: problem.statement,
                answer: problem.answer,
                solveTime: problem.solveTime as number,
                orderNumber: problem.orderNumber,
                testId,
                gameMode,
            })),
        });
        return NextResponse.json({ message: "Successful" });
    }
    catch(err: unknown){
        if (err instanceof Error && (err.message == "Unauthorized" || err.message == "Email not verified")){
            return NextResponse.json({error: "Unauthorized User"}, {status: 403});
        }
        console.log(err);
        return NextResponse.json({error: "Server Error"}, {status: 500});
    }
}
