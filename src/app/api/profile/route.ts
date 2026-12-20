import { NextResponse } from "next/server";
import prisma from '@/lib/db/prisma';
import requireSession from '@/lib/auth/requireSession';
import { auth, createProfileForUser } from "@/lib/auth/auth";
import { headers } from "next/headers";

export async function GET(){
    try{
        const session = await requireSession();   

        const userProfile = await prisma.profile.findMany({
            where: {
                userId: session.user.id
            }
        });
        return NextResponse.json(userProfile)
        
        
    }
    catch(err: unknown){
        console.log(err)
        if (err instanceof Error && err.message == "Unauthorized"){
            return NextResponse.json({error: "Unauthorized User"}, {status: 403});
        }
        else{
            return NextResponse.json({error: "Server Error"}, {status: 500});
        }
    }
}

export async function POST (){
    try {
        const session = await auth.api.getSession({
            headers: await headers(),
        });
        if (session){
            const profile = await createProfileForUser(session.user);
            return NextResponse.json(profile);
        }
        else{
            return NextResponse.json({error: "Missing session"}, {status: 400});
        }
    }
    catch (err){
        console.log(err);
        return NextResponse.json({error: err}, {status: 500});
    }
}
