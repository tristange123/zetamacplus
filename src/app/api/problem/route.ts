import { NextResponse } from "next/server";
import prisma from '@/lib/db/prisma';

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
