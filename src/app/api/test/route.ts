import { NextResponse } from "next/server";
import prisma from '@/lib/db/prisma';
import requireSession from '@/lib/auth/requireSession';

export async function POST(req: Request){
    try{
        const session = await requireSession();
        const test = await req.json();
        if (typeof test.score === "number" && typeof test.gameMode === "string"){
            const newTest = await prisma.test.create({
                data: {
                    score: test.score,
                    gameMode: test.gameMode,
                    // Daily streak boundaries are server-authoritative.
                    time: test.gameMode === "daily" ? new Date() : test.time,
                    userId: session.user.id,
                    completed: true
                }
            });
            return NextResponse.json(newTest);
        }
        else{
            return NextResponse.json({error: 'Missing Field'}, {status: 400});
        }
    }
    catch(err: unknown){
        if (err instanceof Error && (err.message == "Unauthorized" || err.message == "Email not verified")){
            return NextResponse.json({error: "Unauthorized User"}, {status: 403});
        }
        else{
            return NextResponse.json({error: "Server Error"}, {status: 500});
        }
    }
}
