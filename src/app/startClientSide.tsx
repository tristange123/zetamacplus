'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { type MainGameModeName } from '@/types/frontendTypes'
import { ArrowRight, Calculator, ChevronLeft, ChevronRight, CalendarDays, Check, Dumbbell, Flame, Info, Lock, Mail, Rabbit, Shapes, Skull, SlidersHorizontal, SportShoe, Wrench, type LucideIcon } from 'lucide-react'
import Link from 'next/link';
import { type ModeStandings } from '@/lib/profile/modeStandings'
import { TRAINING_UNLOCK_STANDARD_GAMES } from '@/lib/game/gameModeGlobals'
type startProps = {
    userLoggedIn: boolean,
    // Null when logged out, unverified, or the lookup failed
    standings: ModeStandings | null,
    // Completed standard games; training unlocks at TRAINING_UNLOCK_STANDARD_GAMES
    standardGamesPlayed: number,
}

type DailyStatus = 'loading' | 'available' | 'completed' | 'error';



export default function StartClientSide({userLoggedIn, standings, standardGamesPlayed}: startProps) {
    const router = useRouter();

    const [gameModeInput, setGameModeInput] = useState<MainGameModeName>('standard');
    // Which way the mode selector last moved; picks the slide-in direction. Null until the first change.
    const [slideDirection, setSlideDirection] = useState<'next' | 'prev' | null>(null);
    const [isStarting, setIsStarting] = useState(false);
    const [dailyStatus, setDailyStatus] = useState<DailyStatus>('loading');
    const [dailyScore, setDailyScore] = useState<number | null>(null);
    const [dailyFinishedToday, setDailyFinishedToday] = useState(false);
    const [currentStreak, setCurrentStreak] = useState(0);

    useEffect(() => {
        if (!userLoggedIn) return;

        const controller = new AbortController();

        async function loadDailyStatus() {
            try {
                const response = await fetch('/api/daily/status', {
                    cache: 'no-store',
                    signal: controller.signal,
                });

                if (!response.ok) {
                    throw new Error(`Daily status request failed with ${response.status}`);
                }

                const status: {
                    dailyCompleted: boolean,
                    dailyScore: number | null,
                    completedToday: boolean,
                    currentStreak: number
                } = await response.json();

                setDailyScore(status.dailyScore);
                setDailyFinishedToday(status.completedToday);
                setCurrentStreak(status.currentStreak);
                setDailyStatus(status.dailyCompleted ? 'completed' : 'available');
            }
            catch (error) {
                if (error instanceof Error && error.name === 'AbortError') return;
                console.error('Failed to load daily status', error);
                setDailyStatus('error');
            }
        }

        void loadDailyStatus();

        return () => controller.abort();
    }, [userLoggedIn]);

    // Left/right arrow keys switch modes, unless the user is typing somewhere
    useEffect(() => {
        function handleKeyDown(event: KeyboardEvent) {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

            event.preventDefault();
            cycleMainMode(event.key === 'ArrowRight' ? 1 : -1);
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    });

    const dailyCompleted = dailyStatus === 'completed';
    const dailyAvailable = dailyStatus === 'available';


    const gameModeDisplay: Record<MainGameModeName, { label: string, duration: string, example: string, tooltip: string, icon: LucideIcon }> = {
        standard: {
            label: 'Standard',
            duration: '2 min',
            example: '__ _ __',
            tooltip: 'Add/subtract: 2–100 by 2–100\nMultiply/divide: 2–100 by 2–12',
            icon: Calculator,
        },
        rapid: {
            label: 'Rapid',
            duration: '1 min',
            example: '__ _ _',
            tooltip: 'Add/subtract: 2–50 by 2–50\nMultiply/divide: 2–50 by 2–5',
            icon: Rabbit,
        },
        sprint: {
            label: 'Sprint',
            duration: '10 sec',
            example: '_ _ _',
            tooltip: 'All operations use numbers from 2–10',
            icon: SportShoe,
        },
        hard: {
            label: 'Hard',
            duration: '3 min',
            example: '___ _ ___',
            tooltip: 'Add/subtract: 200–1,000 by 200–1,000\nMultiply/divide: 20–100 by 6–20',
            icon: Skull,
        },
    };

    const mainModes = Object.keys(gameModeDisplay) as MainGameModeName[];

    // Steps through the modes in order, wrapping at either end
    function cycleMainMode(step: 1 | -1) {
        setSlideDirection(step === 1 ? 'next' : 'prev');
        setGameModeInput((current) => {
            const index = mainModes.indexOf(current);
            return mainModes[(index + step + mainModes.length) % mainModes.length];
        });
    }

    async function startGame(mode: MainGameModeName | 'daily') {
        if (isStarting) return;
        if (mode === 'daily' && !dailyAvailable) return;

        setIsStarting(true);
        await new Promise((resolve) => window.setTimeout(resolve, 140));
        router.push(`/game/${mode}`);
    }

    const dailyDescription = dailyCompleted
        ? dailyFinishedToday
            ? `Completed · ${dailyScore ?? 0} points`
            : 'Attempt already claimed'
        : dailyStatus === 'loading'
            ? 'Checking availability…'
            : dailyStatus === 'error'
                ? 'Unavailable right now'
                : null;
    const showDailyStreak = dailyStatus !== 'loading' && dailyStatus !== 'error';
    const selectedExample = gameModeDisplay[gameModeInput].example;

    function renderDailyCard(className: string) {
        return (
            <div className={className}>
                <div className="flex items-center gap-4 rounded-xl border border-gray-300 bg-white px-5 py-4 shadow-sm">
                    <div className="shrink-0 rounded-lg bg-gray-100 p-2.5 text-gray-700">
                        <CalendarDays size={22} aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-base font-semibold text-gray-900">
                            Daily
                            {showDailyStreak && (
                                <span
                                    className="flex items-center gap-1 text-sm font-semibold text-gray-700"
                                    aria-label={`Current streak: ${currentStreak} days`}
                                >
                                    <Flame
                                        size={15}
                                        className={dailyFinishedToday ? 'fill-red-500 text-red-500' : 'text-gray-400'}
                                        aria-hidden="true"
                                    />
                                    {currentStreak}
                                </span>
                            )}
                        </p>
                        {dailyDescription && (
                            <p className="mt-0.5 truncate text-xs text-gray-500">{dailyDescription}</p>
                        )}
                    </div>
                    {dailyCompleted ? (
                        <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-500">
                            <Check size={14} aria-hidden="true" />
                            Done
                        </span>
                    ) : (
                        <button
                            type="button"
                            disabled={!dailyAvailable || isStarting}
                            onClick={() => void startGame('daily')}
                            className="group flex shrink-0 items-center gap-2 rounded-md border border-gray-900 px-3 py-2 text-xs font-semibold text-gray-900 transition hover:bg-gray-900 hover:text-white disabled:cursor-not-allowed disabled:border-gray-200 disabled:text-gray-400 disabled:hover:bg-transparent"
                        >
                            Play
                            <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                        </button>
                    )}
                </div>
            </div>
        );
    }

    // The wide-screen sidebar is only for logged-in users; without it the page stays centered.
    const hasSidebar = userLoggedIn;
    // Sidebar width, so centered elements center in the space beside it.
    const sidebarOffset = hasSidebar ? 'lg:left-56 xl:left-64 2xl:left-72' : '';
    const sidebarPanel = 'fixed inset-y-0 z-40 hidden w-56 flex-col gap-5 overflow-y-auto border-gray-200/80 bg-white/55 px-3 pb-6 pt-24 backdrop-blur-md lg:flex xl:w-64 xl:gap-6 xl:px-5 2xl:w-72';
    const sidebarCard = 'rounded-xl border border-gray-200 bg-white/80 p-3 shadow-sm xl:p-4';

    function renderDailySidebar() {
        return (
            <div className={sidebarCard}>
                {/* The card body opens the daily leaderboard; the Play button below starts the daily. */}
                <Link
                    href="/leaderboard?mode=daily"
                    title="View daily leaderboard"
                    className="group -m-1 flex items-center gap-3 rounded-lg p-1 transition hover:bg-gray-50"
                >
                    <span className="flex h-9 w-9 xl:h-10 xl:w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700">
                        <CalendarDays size={20} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-base font-semibold text-gray-900">Daily</span>
                        {userLoggedIn && dailyDescription && (
                            <span className="block text-xs text-gray-500">{dailyDescription}</span>
                        )}
                    </span>
                    {userLoggedIn && showDailyStreak && (
                        <span
                            className="flex shrink-0 items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-sm font-semibold tabular-nums text-gray-700"
                            aria-label={`Current streak: ${currentStreak} days`}
                        >
                            <Flame
                                size={20}
                                className={dailyFinishedToday ? 'fill-red-500 text-red-500' : 'text-gray-400'}
                                aria-hidden="true"
                            />
                            {currentStreak}
                        </span>
                    )}
                </Link>
                {!userLoggedIn ? (
                    <Link
                        href="/login"
                        className="mt-3 flex w-full items-center justify-center rounded-md border border-gray-300 py-1.5 text-xs font-semibold text-gray-600 transition hover:border-gray-900 hover:text-gray-900"
                    >
                        Log in to play
                    </Link>
                ) : dailyCompleted ? (
                    <span className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-md bg-gray-100 py-1.5 text-xs font-semibold text-gray-500">
                        <Check size={14} aria-hidden="true" />
                        Done for today
                    </span>
                ) : (
                    <button
                        type="button"
                        disabled={!dailyAvailable || isStarting}
                        onClick={() => void startGame('daily')}
                        className="group mt-3 flex w-full items-center justify-center gap-1.5 rounded-md bg-gray-900 py-1.5 text-xs font-semibold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400"
                    >
                        Play
                        <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </button>
                )}
            </div>
        );
    }

    const trainingUnlocked = standardGamesPlayed >= TRAINING_UNLOCK_STANDARD_GAMES;
    const trainingProgress = Math.min(standardGamesPlayed, TRAINING_UNLOCK_STANDARD_GAMES);

    function renderTrainingSidebar() {
        if (!trainingUnlocked) {
            return (
                <div className={sidebarCard} aria-label={`Training locked: ${trainingProgress} of ${TRAINING_UNLOCK_STANDARD_GAMES} standard games played`}>
                    <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 xl:h-10 xl:w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-400">
                            <Dumbbell size={20} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-base font-semibold text-gray-500">Training</span>
                            <span className="block text-xs text-gray-400">
                                Play {TRAINING_UNLOCK_STANDARD_GAMES} standard games to unlock
                            </span>
                        </span>
                        <Lock size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                            <div
                                className="h-full rounded-full bg-gray-800 transition-[width]"
                                style={{ width: `${(trainingProgress / TRAINING_UNLOCK_STANDARD_GAMES) * 100}%` }}
                            />
                        </div>
                        <span className="text-xs font-medium tabular-nums text-gray-500">
                            {trainingProgress}/{TRAINING_UNLOCK_STANDARD_GAMES}
                        </span>
                    </div>
                </div>
            );
        }

        return (
            <Link href="/game/training" className={`group block transition hover:border-gray-400 ${sidebarCard}`}>
                <span className="flex items-center gap-3">
                    <span className="flex h-9 w-9 xl:h-10 xl:w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700">
                        <Dumbbell size={20} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-base font-semibold text-gray-900">Training</span>
                        <span className="block text-xs text-gray-500">Targets your weakest standard problems</span>
                    </span>
                    <ArrowRight size={16} className="shrink-0 text-gray-400 transition group-hover:translate-x-0.5 group-hover:text-gray-900" aria-hidden="true" />
                </span>
            </Link>
        );
    }

    // Grayer than the white Daily/Training cards so the stats read as secondary.
    const scoreCard = 'rounded-xl border border-gray-200/80 bg-gray-100/80 p-3 xl:p-4';

    const playedModes = standings
        ? (Object.keys(gameModeDisplay) as MainGameModeName[]).filter((mode) => standings[mode].score != null)
        : [];

    function renderTopScores() {
        // Only modes you've played get a card; with none played the section is hidden.
        if (standings && playedModes.length === 0) return null;
        return (
            <section aria-label="Your best scores" className="flex flex-col gap-3">
                <h2 className="px-1 text-lg font-semibold tracking-tight text-gray-900">Your best</h2>
                {standings ? (
                    <ul className="flex flex-col gap-2">
                        {playedModes.map((mode) => {
                            const { label, icon: ModeIcon } = gameModeDisplay[mode];
                            const { score, rank, total } = standings[mode];
                            const topPercent = rank != null && total > 0
                                ? Math.max(1, Math.ceil((rank / total) * 100))
                                : null;
                            return (
                                <li key={mode} className={scoreCard}>
                                    <div className="flex items-center gap-3">
                                        <span className="flex h-9 w-9 xl:h-10 xl:w-10 shrink-0 items-center justify-center rounded-lg bg-gray-200 text-gray-600">
                                            <ModeIcon size={20} aria-hidden="true" />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-semibold text-gray-900">{label}</span>
                                            <span
                                                className="block text-xs tabular-nums text-gray-500"
                                                title={rank != null ? `#${rank} of ${total}` : undefined}
                                            >
                                                {topPercent != null ? `Top ${topPercent}%` : '—'}
                                            </span>
                                        </span>
                                        <span className="text-xl font-semibold tabular-nums text-gray-900">{score ?? '—'}</span>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <p className={`text-sm text-gray-500 ${scoreCard}`}>
                        {userLoggedIn ? 'Verify your email to track your best scores.' : 'Log in to track your best scores and world ranking.'}
                    </p>
                )}
            </section>
        );
    }

    function renderOtherModes(className: string) {
        return (
            <div className={className}>
                <div className={`mx-auto grid w-full max-w-md gap-3 px-4 ${userLoggedIn ? 'grid-cols-3 lg:grid-cols-2' : 'grid-cols-2'}`}>
                    {/* Logged-in only; on wide screens Training lives in the sidebar instead. */}
                    {userLoggedIn && (trainingUnlocked ? (
                        <Link
                            href="/game/training"
                            className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-left transition hover:border-gray-300 hover:bg-gray-100 lg:hidden"
                        >
                            <Dumbbell size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
                            <span className="min-w-0">
                                <span className="block text-xs font-semibold text-gray-500">Training</span>
                                <span className="mt-0.5 block truncate text-[0.6875rem] leading-4 text-gray-400">Weak spots</span>
                            </span>
                        </Link>
                    ) : (
                        <div
                            className="flex items-center gap-3 rounded-lg border border-dashed border-gray-200 px-4 py-3 text-left lg:hidden"
                            aria-label={`Training locked: ${trainingProgress} of ${TRAINING_UNLOCK_STANDARD_GAMES} standard games played`}
                        >
                            <Lock size={16} className="shrink-0 text-gray-300" aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                                <span className="block text-xs font-semibold text-gray-400">Training</span>
                                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-gray-200">
                                    <span
                                        className="block h-full rounded-full bg-gray-500"
                                        style={{ width: `${(trainingProgress / TRAINING_UNLOCK_STANDARD_GAMES) * 100}%` }}
                                    />
                                </span>
                                <span className="mt-0.5 block text-[0.6875rem] leading-4 tabular-nums text-gray-400">
                                    {trainingProgress}/{TRAINING_UNLOCK_STANDARD_GAMES} standard
                                </span>
                            </span>
                        </div>
                    ))}
                    <Link
                        href="/custom"
                        className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-left transition hover:border-gray-300 hover:bg-gray-100"
                    >
                        <SlidersHorizontal size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
                        <span className="min-w-0">
                            <span className="block text-xs font-semibold text-gray-500">Custom</span>
                            <span className="mt-0.5 block truncate text-[0.6875rem] leading-4 text-gray-400">Set your own rules</span>
                        </span>
                    </Link>
                    <Link
                        href="/otherGameModes"
                        className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-left transition hover:border-gray-300 hover:bg-gray-100"
                    >
                        <Shapes size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
                        <span className="min-w-0">
                            <span className="block text-xs font-semibold text-gray-500">Other modes</span>
                            <span className="mt-0.5 block truncate text-[0.6875rem] leading-4 text-gray-400">More ways to play</span>
                        </span>
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <section
            aria-busy={isStarting}
            className={`relative min-h-[900px] pb-14 transition-opacity duration-150 ease-out motion-reduce:transition-none md:min-h-[calc(100vh-9rem)] md:pb-12 ${
                isStarting ? 'pointer-events-none opacity-0' : 'opacity-100'
            }`}
        >
                <div className={`absolute left-0 right-0 top-[13%] ${sidebarOffset}`}>
                    <div className="mx-auto w-full max-w-3xl px-3 md:px-6">
                        {(() => {
                            const modeDetails = gameModeDisplay[gameModeInput];
                            const ModeIcon = modeDetails.icon;
                            const arrowButton = 'group/arrow rounded-lg p-2.5 text-gray-400 transition duration-150 ease-out hover:bg-gray-100 hover:text-gray-900 active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-800 motion-reduce:transition-none';
                            const slideClass = slideDirection === 'next'
                                ? 'mode-slide-next'
                                : slideDirection === 'prev'
                                    ? 'mode-slide-prev'
                                    : '';

                            return (
                                <div className="mx-auto flex w-fit items-center justify-center gap-4 rounded-xl border border-gray-200 bg-white px-3 py-4 shadow-sm transition duration-200 ease-out hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:gap-6 sm:px-5">
                                    <button
                                        type="button"
                                        aria-label="Previous mode"
                                        onClick={() => cycleMainMode(-1)}
                                        className={arrowButton}
                                    >
                                        <ChevronLeft size={22} className="transition-transform duration-150 group-hover/arrow:-translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                                    </button>

                                    <div key={gameModeInput} className={`w-48 text-center sm:w-60 ${slideClass}`} aria-live="polite">
                                        <span className="flex items-center justify-center gap-2.5 text-xl font-semibold text-gray-900 sm:text-2xl">
                                            <ModeIcon size={22} aria-hidden="true" />
                                            <span data-testid="selected-mode">{modeDetails.label}</span>
                                            <span className="group/info relative inline-flex">
                                                <Info
                                                    size={14}
                                                    className="text-gray-300 transition-colors group-hover/info:text-gray-500"
                                                    aria-hidden="true"
                                                />
                                                <span
                                                    role="tooltip"
                                                    className="invisible pointer-events-none absolute left-1/2 top-full z-30 mt-2 w-56 -translate-x-1/2 whitespace-pre-line rounded-md bg-gray-800 px-3 py-2 text-left text-[0.65rem] font-normal leading-4 text-gray-100 opacity-0 shadow-lg transition-opacity group-hover/info:visible group-hover/info:opacity-100"
                                                >
                                                    {modeDetails.tooltip}
                                                </span>
                                            </span>
                                        </span>
                                        <span className="mt-1 block text-sm text-gray-500">
                                            {modeDetails.duration}
                                        </span>
                                    </div>

                                    <button
                                        type="button"
                                        aria-label="Next mode"
                                        onClick={() => cycleMainMode(1)}
                                        className={arrowButton}
                                    >
                                        <ChevronRight size={22} className="transition-transform duration-150 group-hover/arrow:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                                    </button>
                                </div>
                            );
                        })()}
                    </div>
                </div>

                <div className="absolute left-1/2 top-[40%] w-screen -translate-x-1/2 -translate-y-1/2 bg-gray-200 py-6 md:py-8">
                    <div className={`mx-auto grid max-w-6xl grid-cols-2 items-center gap-3 px-4 md:gap-4 md:px-6 ${hasSidebar ? 'lg:pl-[15.5rem] xl:pl-[17.5rem] 2xl:pl-[19.5rem]' : ''}`}>
                        <span className="flex justify-self-end whitespace-nowrap text-3xl font-semibold tracking-tight text-gray-300 sm:text-4xl md:text-5xl">
                            <span key={gameModeInput} className={`inline-block w-36 text-center sm:w-44 md:w-56 ${slideDirection ? 'mode-example-fade' : ''}`}>
                                {selectedExample}
                            </span>
                            <span className="text-gray-900" aria-hidden="true">=</span>
                        </span>
                        <input
                            type="number"
                            readOnly
                            tabIndex={-1}
                            aria-label="Answer preview"
                            className="w-28 justify-self-start rounded-md border border-gray-300 bg-white px-3 py-3 text-center text-2xl text-gray-800 shadow-sm outline-none [appearance:textfield] sm:w-36 md:w-48 md:px-4 md:text-[1.6875rem] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                    </div>
                </div>

                <div className={`absolute left-0 right-0 top-[calc(40%+5rem)] ${sidebarOffset}`}>
                    <div className="flex justify-center">
                        <button
                            type="button"
                            disabled={isStarting}
                            onClick={() => void startGame(gameModeInput)}
                            className="group flex items-center justify-center gap-3 rounded-md bg-gray-900 px-10 py-3.5 text-sm font-semibold text-white transition hover:bg-black"
                        >
                            Start
                            <ArrowRight size={17} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                        </button>
                    </div>

                </div>

                                {/* Below lg: daily under Start. lg and up: one full-height sidebar fixed to the left edge, starting under the nav (z-50). */}
                {userLoggedIn && renderDailyCard(
                    'absolute left-1/2 top-[calc(40%+10.5rem)] w-full max-w-md -translate-x-1/2 px-4 lg:hidden'
                )}

                {hasSidebar && (
                    <aside aria-label="Daily, training and best scores" className={`left-0 border-r ${sidebarPanel}`}>
                        <div className="flex flex-col gap-3">
                            {renderDailySidebar()}
                            {renderTrainingSidebar()}
                        </div>
                        {renderTopScores()}
                    </aside>
                )}

                {renderOtherModes(`absolute left-0 right-0 lg:top-auto lg:bottom-20 ${sidebarOffset} ${
                    userLoggedIn ? 'top-[calc(40%+17.75rem)]' : 'top-[calc(40%+10.5rem)]'
                }`)}

            <footer className={`absolute bottom-0 left-0 right-0 ${sidebarOffset} flex justify-center gap-10 border-t border-gray-200 pt-5`}>
                    <Link
                        href="/help"
                        className="flex items-center gap-2 text-xs font-medium text-gray-400 transition hover:text-gray-700"
                    >
                        <Mail size={14} aria-hidden="true" />
                        Contact
                    </Link>
                    <a
                        href="https://github.com/tristange123/zetamacplus"
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 text-xs font-medium text-gray-400 transition hover:text-gray-700"
                    >
                        <Wrench size={14} aria-hidden="true" />
                        GitHub
                    </a>
            </footer>
        </section>
    );
}