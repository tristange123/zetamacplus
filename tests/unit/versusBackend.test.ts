jest.mock("@/lib/training/fetchTrainingProblems", () => ({ __esModule: true, default: jest.fn() }));

import {
    createGame,
    deleteGame,
    findPlayer,
    joinGame,
    markPlayerFinished,
    markPlayerForfeit,
    rematchReadyUserIds,
    requestRematch,
    toResultsPayload,
} from "@/lib/versus/gameStore";

test("versus backend supports a complete match and rematch lifecycle", () => {
    const host = { userId: "host-id", username: "Host", socketId: "host-socket" };
    const guest = { userId: "guest-id", username: "Guest", socketId: "guest-socket" };
    const game = createGame("sprint", host);

    try {
        expect(game.status).toBe("waiting");
        expect(game.guest).toBe(null);
        expect(findPlayer(game, host.userId)?.socketId).toBe(host.socketId);

        const joined = joinGame(game.gameId, guest);
        expect(joined.status).toBe("playing");
        expect(findPlayer(joined, guest.userId)?.username).toBe(guest.username);

        const originalProblems = joined.problems;
        markPlayerFinished(game.gameId, host.userId, 2, originalProblems.slice(0, 2));
        expect(game.status).toBe("playing");
        expect(game.host.finished).toBe(true);
        expect(game.host.score).toBe(2);

        markPlayerFinished(game.gameId, guest.userId, 1, originalProblems.slice(0, 1));
        expect(game.status).toBe("finished");

        const results = toResultsPayload(game);
        expect(
            results.players.map(({ userId, score, finished }) => ({ userId, score, finished })),
        ).toEqual(
            [
                { userId: host.userId, score: 2, finished: true },
                { userId: guest.userId, score: 1, finished: true },
            ],
        );

        const firstVote = requestRematch(game.gameId, host.userId);
        expect(firstVote.started).toBe(false);
        expect(rematchReadyUserIds(game)).toEqual([host.userId]);

        const secondVote = requestRematch(game.gameId, guest.userId);
        expect(secondVote.started).toBe(true);
        expect(game.status).toBe("playing");
        expect(game.problems).not.toBe(originalProblems);
        expect(rematchReadyUserIds(game)).toEqual([]);

        for (const player of [game.host, game.guest]) {
            expect(player).toBeTruthy();
            if (!player) continue;
            expect(player.score).toBe(0);
            expect(player.finished).toBe(false);
            expect(player.problemSet).toEqual([]);
            expect(player.wantsRematch).toBe(false);
        }
    }
    finally {
        deleteGame(game.gameId);
    }
});

test("versus backend rejects invalid joins and finishes forfeited matches", () => {
    const host = { userId: "host-id", username: "Host", socketId: "host-socket" };
    const guest = { userId: "guest-id", username: "Guest", socketId: "guest-socket" };
    const game = createGame("standard", host);

    try {
        expect(
            () => joinGame(game.gameId, { ...guest, userId: host.userId }),
        ).toThrow(/cannot join your own game/i);

        joinGame(game.gameId, guest);
        expect(
            () => joinGame(game.gameId, {
                userId: "third-id",
                username: "Third",
                socketId: "third-socket",
            }),
        ).toThrow(/no longer open/i);

        markPlayerFinished(game.gameId, host.userId, 1, game.problems.slice(0, 1));
        const forfeited = markPlayerForfeit(game.gameId, guest.userId);
        expect(forfeited?.status).toBe("finished");
        expect(findPlayer(game, guest.userId)?.finished).toBe(true);
    }
    finally {
        deleteGame(game.gameId);
    }
});
