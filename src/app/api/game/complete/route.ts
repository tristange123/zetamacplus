import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import requireSession from "@/lib/auth/requireSession";
import { completeActiveGame } from "@/lib/game/activeGame";
import { ProfileNotFoundError } from "@/lib/profile/applyCompletedTest";

// Submits a finished ranked game. The client sends only the problems it solved and their solve
// times; the server checks them and works out the score itself.
export async function POST(request: Request) {
    try {
        const session = await requireSession();
        const body: unknown = await request.json().catch(() => null);
        if (typeof body !== "object" || body === null || !("gameId" in body) || typeof body.gameId !== "string") {
            return NextResponse.json({error: "Missing game id"}, {status: 400});
        }

        const result = await completeActiveGame(
            session.user.id,
            body.gameId,
            "problems" in body ? body.problems : undefined,
        );
        if (!result.ok) {
            return NextResponse.json({error: result.error}, {status: result.status});
        }

        revalidatePath('/leaderboard');
        revalidatePath('/stats');
        return NextResponse.json({testId: result.testId, score: result.score}, {status: 201});
    }
    catch (err: unknown) {
        if (err instanceof Error && (err.message === "Unauthorized" || err.message === "Email not verified")) {
            return NextResponse.json({error: "Unauthorized User"}, {status: 403});
        }
        if (err instanceof ProfileNotFoundError) {
            return NextResponse.json({error: "Profile not found"}, {status: 404});
        }
        console.error(err);
        return NextResponse.json({error: "Server Error"}, {status: 500});
    }
}
