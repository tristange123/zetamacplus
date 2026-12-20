"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGameContext } from '@/app/gameContext'
import { createProblemSource, type ProblemConfig, type ProblemSource } from '@/lib/game/generateProblem'
import { type ScoreRank } from '@/types/contextTypes'
import { type Problem, type RankedGameModeName } from '@/types/frontendTypes'
import GameBoard from './GameBoard'
import GameResults from './GameResults'
import { useTimedGame, type GameResult } from './useTimedGame'

// A ranked game started on the server: its id and the problems the server picked.
export type ServerGame = {
    gameId: string,
    problems: Problem[],
}

type NormalGameProps = {
    gameMode: RankedGameModeName,
    timeFormat: number,
    // Where a guest's problems come from. Ranked games get theirs from the server.
    problems: ProblemConfig,
    // Signed in with a verified email: the game is started and scored by the server and saved.
    ranked: boolean,
    // A game the page already started on the server (the daily game).
    initialGame?: ServerGame,
}

// One of the main timed modes (or the daily game). Ranked results count towards stats.
export default function NormalGame({gameMode, timeFormat, problems, ranked, initialGame}: NormalGameProps) {
    if (ranked) {
        return <RankedGame gameMode={gameMode} timeFormat={timeFormat} initialGame={initialGame} />;
    }
    return <GuestGame gameMode={gameMode} timeFormat={timeFormat} problems={problems} />;
}

type TimedRunProps = {
    gameMode: RankedGameModeName,
    timeFormat: number,
    nextProblem: ProblemSource,
    onFinish: (result: GameResult) => void,
    // Omitted for games that can't be restarted or left mid-game (daily)
    onRestart?: () => void,
    canLeave: boolean,
    scoreRank: ScoreRank,
    dailyStreak: number | null,
}

// A single run. Restarting mounts a fresh run, which starts its timer on mount.
function TimedRun({gameMode, timeFormat, nextProblem, onFinish, onRestart, canLeave, scoreRank, dailyStreak}: TimedRunProps) {
    const game = useTimedGame({timeFormat, nextProblem, onFinish});

    if (game.result) {
        return (
            <GameResults
                gameMode={gameMode}
                result={game.result}
                scoreRank={scoreRank}
                dailyStreak={dailyStreak}
                onRestart={onRestart}
            />
        );
    }

    return (
        <GameBoard
            game={game}
            onRestart={onRestart}
            // The run isn't saved when the player leaves early
            onBack={canLeave ? game.endEarly : undefined}
        />
    );
}

// Not signed in (or not verified): problems are made in the browser and nothing is saved.
function GuestGame({gameMode, timeFormat, problems}: {gameMode: RankedGameModeName, timeFormat: number, problems: ProblemConfig}) {
    const {updateTopScores} = useGameContext();
    const [run, setRun] = useState(0);
    const [scoreRank, setScoreRank] = useState<ScoreRank>(null);
    const nextProblem = useMemo(() => createProblemSource(problems), [problems]);

    return (
        <TimedRun
            key={run}
            gameMode={gameMode}
            timeFormat={timeFormat}
            nextProblem={nextProblem}
            onFinish={(result) => setScoreRank(updateTopScores(gameMode, result.score))}
            onRestart={() => {
                setScoreRank(null);
                setRun((r) => r + 1);
            }}
            canLeave
            scoreRank={scoreRank}
            dailyStreak={null}
        />
    );
}

function CenteredMessage({children}: {children: React.ReactNode}) {
    return (
        <section className="flex min-h-[calc(100vh-9rem)] flex-col items-center justify-center gap-4 text-sm text-gray-500">
            {children}
        </section>
    );
}

// Signed in: the server hands out each game's problems and checks the submitted run.
function RankedGame({gameMode, timeFormat, initialGame}: {gameMode: RankedGameModeName, timeFormat: number, initialGame?: ServerGame}) {
    const {updateTopScores} = useGameContext();
    const isDaily = gameMode === "daily";

    const [serverGame, setServerGame] = useState<ServerGame | null>(initialGame ?? null);
    const [startFailed, setStartFailed] = useState(false);
    const [scoreRank, setScoreRank] = useState<ScoreRank>(null);
    const [dailyStreak, setDailyStreak] = useState<number | null>(null);
    // Ignores responses from an older start request if the player restarted again meanwhile
    const latestStart = useRef(0);

    const startGame = useCallback(async () => {
        const request = ++latestStart.current;
        setServerGame(null);
        setStartFailed(false);
        setScoreRank(null);
        setDailyStreak(null);
        try {
            const response = await fetch('/api/game/start', {
                method: 'POST',
                headers: { "Content-Type": 'application/json'},
                body: JSON.stringify({gameMode}),
            });
            if (!response.ok) {
                throw new Error(`Could not start game (${response.status})`);
            }
            const game = await response.json() as ServerGame;
            if (request === latestStart.current) setServerGame(game);
        }
        catch (err) {
            console.log(err);
            if (request === latestStart.current) setStartFailed(true);
        }
    }, [gameMode]);

    // Start the first game on mount, unless the page already started one
    useEffect(() => {
        if (initialGame) return;
        const startTimeout = window.setTimeout(() => void startGame(), 0);
        return () => window.clearTimeout(startTimeout);
    }, [initialGame, startGame]);

    const nextProblem = useMemo(
        () => serverGame ? createProblemSource({kind: 'fixed', problems: serverGame.problems}) : null,
        [serverGame],
    );

    async function submit(gameId: string, result: GameResult) {
        try {
            const response = await fetch('/api/game/complete', {
                method: 'POST',
                headers: { "Content-Type": 'application/json'},
                body: JSON.stringify({gameId, problems: result.problems}),
            });
            if (!response.ok) {
                throw new Error(`Could not save game (${response.status})`);
            }

            if (isDaily) {
                const statusResponse = await fetch('/api/daily/status', {cache: 'no-store'});
                if (statusResponse.ok) {
                    const status = await statusResponse.json() as {currentStreak: number};
                    setDailyStreak(status.currentStreak);
                }
            }
        }
        catch (err) {
            console.log(err);
        }
    }

    if (startFailed) {
        return (
            <CenteredMessage>
                <p>Couldn&apos;t start the game.</p>
                <button
                    type="button"
                    onClick={() => void startGame()}
                    className="rounded-lg bg-gray-800 px-4 py-2 text-sm font-medium text-white transition hover:bg-gray-700"
                >
                    Try again
                </button>
            </CenteredMessage>
        );
    }

    if (!serverGame || !nextProblem) {
        return <CenteredMessage><p>Starting game…</p></CenteredMessage>;
    }

    return (
        <TimedRun
            key={serverGame.gameId}
            gameMode={gameMode}
            timeFormat={timeFormat}
            nextProblem={nextProblem}
            onFinish={(result) => {
                setScoreRank(updateTopScores(gameMode, result.score));
                void submit(serverGame.gameId, result);
            }}
            onRestart={isDaily ? undefined : () => void startGame()}
            canLeave={!isDaily}
            scoreRank={scoreRank}
            dailyStreak={dailyStreak}
        />
    );
}
