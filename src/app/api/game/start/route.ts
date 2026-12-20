import { NextResponse } from "next/server";
import requireSession from "@/lib/auth/requireSession";
import { createActiveGame } from "@/lib/game/activeGame";
import { isMainGameMode } from "@/lib/game/gameModeGlobals";

// Starts a ranked game. The daily game is started by its page instead, after claiming today's play.
export async function POST(request: Request) {
    try {
        const session = await requireSession();
        const body: unknown = await request.json().catch(() => null);
        const gameMode = typeof body === "object" && body !== null && "gameMode" in body ? body.gameMode : null;

        if (typeof gameMode !== "string" || !isMainGameMode(gameMode)) {
            return NextResponse.json({error: "Invalid game mode"}, {status: 400});
        }

        const game = await createActiveGame(session.user.id, gameMode);
        return NextResponse.json(game, {status: 201});
    }
    catch (err: unknown) {
        if (err instanceof Error && (err.message === "Unauthorized" || err.message === "Email not verified")) {
            return NextResponse.json({error: "Unauthorized User"}, {status: 403});
        }
        console.error(err);
        return NextResponse.json({error: "Server Error"}, {status: 500});
    }
}
