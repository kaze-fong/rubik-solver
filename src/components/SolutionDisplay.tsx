import { Copy, Check, RotateCcw, ChevronLeft, ChevronRight, Repeat, Eye, EyeOff, Play, Hand, Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import 'cubing/twisty';
import type { PuzzleType } from '../types';
import { describeMove } from '../hooks/useGeminiLive';
import VirtualHandsOverlay from './VirtualHandsOverlay';

interface SolutionDisplayProps {
    solution: string | null;
    solutionAlg?: string | null;
    setupAlg?: string | null;
    puzzleType: PuzzleType;
    onReset?: () => void;
    solutionMoves?: string[];
    currentStepIndex?: number;
    isAutoFollowActive?: boolean;
    hasStartedGuidedSolve?: boolean;
    isLiveConnected?: boolean;
    onStartGuidedSolve?: () => void;
    onAdvanceStep?: () => void;
    onPreviousStep?: () => void;
    onReplayStep?: () => void;
    onToggleAutoFollow?: () => void;
}

export default function SolutionDisplay({
    solution,
    solutionAlg,
    setupAlg,
    puzzleType,
    onReset,
    solutionMoves = [],
    currentStepIndex = 0,
    isAutoFollowActive = false,
    hasStartedGuidedSolve = false,
    isLiveConnected = false,
    onStartGuidedSolve,
    onAdvanceStep,
    onPreviousStep,
    onReplayStep,
    onToggleAutoFollow,
}: SolutionDisplayProps) {
    const [copied, setCopied] = useState(false);
    const [showVirtualHands, setShowVirtualHands] = useState(true);
    const [customWidth, setCustomWidth] = useState<number | null>(null);
    const [isResizing, setIsResizing] = useState(false);
    const [viewport, setViewport] = useState(() => ({
        width: typeof window !== 'undefined' ? window.innerWidth : 1280,
        height: typeof window !== 'undefined' ? window.innerHeight : 800,
    }));
    const resizeStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

    useEffect(() => {
        const handleWindowResize = () => {
            setViewport({ width: window.innerWidth, height: window.innerHeight });
        };
        window.addEventListener('resize', handleWindowResize);
        return () => window.removeEventListener('resize', handleWindowResize);
    }, []);

    const defaultWidth = Math.max(320, Math.round(viewport.width / 3));
    const panelWidth = customWidth ?? defaultWidth;
    const isExpanded = panelWidth >= Math.round(viewport.width * 0.48);
    const viewerHeight = Math.round(
        Math.min(
            Math.max(280, viewport.height - 430),
            Math.max(300, panelWidth * 0.78)
        )
    );

    useEffect(() => {
        if (!isResizing) return;

        const handlePointerMove = (e: PointerEvent) => {
            const start = resizeStartRef.current;
            if (!start) return;
            const maxWidth = Math.max(420, Math.min(1000, window.innerWidth - 48));
            const nextWidth = Math.round(
                Math.min(maxWidth, Math.max(300, start.startWidth + (start.startX - e.clientX)))
            );
            setCustomWidth(nextWidth);
        };

        const handlePointerUp = () => {
            setIsResizing(false);
            resizeStartRef.current = null;
        };

        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', handlePointerUp);
        document.body.style.cursor = 'ew-resize';
        document.body.style.userSelect = 'none';

        return () => {
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', handlePointerUp);
            window.removeEventListener('pointercancel', handlePointerUp);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        };
    }, [isResizing]);

    const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        resizeStartRef.current = { startX: e.clientX, startWidth: panelWidth };
        setIsResizing(true);
    };

    const toggleExpand = () => {
        if (isExpanded) {
            setCustomWidth(null);
        } else {
            const target = Math.max(520, Math.min(920, Math.round(viewport.width * 0.55)));
            setCustomWidth(target);
        }
    };

    if (!solution) return null;

    const hasSteps = solutionMoves.length > 0;
    const isComplete = hasSteps && currentStepIndex >= solutionMoves.length;
    const currentMove = hasSteps && !isComplete ? solutionMoves[currentStepIndex] : null;
    const moveHint = currentMove ? describeMove(currentMove).split('—')[1]?.trim() : null;

    const copyToClipboard = () => {
        if (solution) {
            navigator.clipboard.writeText(solution);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    // We no longer need the complex formatMoves logic since Twisty Player does it all!


    return (
        <div
            style={{ width: `${panelWidth}px` }}
            className={`absolute top-24 right-6 ${isResizing ? '' : 'transition-[width] duration-200'} max-h-[calc(100vh-140px)] flex flex-col gap-4 z-20`}
        >
            {/* Left-edge drag handle to freely resize the Solution panel */}
            <div
                onPointerDown={handleResizePointerDown}
                onDoubleClick={() => setCustomWidth(null)}
                title="Drag to resize • Double-click to reset"
                className="group absolute -left-2.5 top-4 bottom-4 w-5 cursor-ew-resize z-30 flex items-center justify-center touch-none"
            >
                <div
                    className={`w-1 rounded-full transition-all duration-150 ${
                        isResizing
                            ? 'h-24 bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.8)]'
                            : 'h-14 bg-white/20 group-hover:h-20 group-hover:bg-sky-400/80'
                    }`}
                />
            </div>

            <div className="bg-black/60 backdrop-blur-2xl border border-white/10 rounded-3xl overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.5)] flex flex-col flex-shrink-0">
                {/* Header */}
                <div className="p-4 border-b border-white/5 flex items-center justify-between bg-white/5">
                    <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]" />
                        <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em]">
                            Solution Ready
                        </h3>
                    </div>
                    <div className="flex items-center gap-1.5">
                        {solutionAlg && (
                            <button
                                onClick={() => setShowVirtualHands(prev => !prev)}
                                className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors border ${
                                    showVirtualHands
                                        ? 'bg-sky-500/15 border-sky-400/40 text-sky-300 hover:bg-sky-500/25'
                                        : 'bg-white/5 border-white/10 text-white/50 hover:text-white/80 hover:bg-white/10'
                                }`}
                                title={showVirtualHands ? 'Hide Virtual Hands' : 'Show Virtual Hands'}
                            >
                                <Hand className="w-3 h-3" />
                                Hands
                            </button>
                        )}
                        {hasSteps && hasStartedGuidedSolve && isLiveConnected && !isComplete && onToggleAutoFollow && (
                            <button
                                onClick={onToggleAutoFollow}
                                className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors border ${
                                    isAutoFollowActive
                                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                                        : 'bg-white/5 border-white/10 text-white/50 hover:text-white/80 hover:bg-white/10'
                                }`}
                                title={isAutoFollowActive ? 'Pause AI Auto-Follow' : 'Resume AI Auto-Follow'}
                            >
                                {isAutoFollowActive ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                                {isAutoFollowActive ? 'Auto' : 'Paused'}
                            </button>
                        )}
                        <button
                            onClick={toggleExpand}
                            className="p-2 hover:bg-white/10 rounded-lg transition-colors text-white/60 hover:text-white"
                            title={isExpanded ? 'Restore Size' : 'Expand Solution View'}
                        >
                            {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                        </button>
                        <button
                            onClick={copyToClipboard}
                            className="p-2 hover:bg-white/10 rounded-lg transition-colors text-white/60 hover:text-white"
                            title="Copy Moves"
                        >
                            {copied ? <Check className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                        </button>
                    </div>
                </div>

                {/* Content */}
                <div className="p-4 flex justify-center items-center overflow-hidden custom-scrollbar bg-white/5">
                    {solutionAlg ? (
                        <div
                            className="w-full h-full flex items-center justify-center relative"
                            style={{ minHeight: `${viewerHeight}px` }}
                        >
                            <twisty-player
                                id="twisty-player"
                                alg={solutionAlg}
                                puzzle={puzzleType === '3x3' ? "3x3x3" : puzzleType === '4x4' ? "4x4x4" : "5x5x5"}
                                background="none"
                                controlPanel="bottom-row"
                                experimentalSetupAlg={setupAlg || "x2 y"}
                                tempo="0.5"
                                camera-distance={showVirtualHands ? "8.2" : "6"}
                                style={{ width: '100%', height: `${viewerHeight}px` }}
                            ></twisty-player>
                            {showVirtualHands && (
                                <VirtualHandsOverlay
                                    playerId="twisty-player"
                                    puzzleType={puzzleType}
                                    solutionAlg={solutionAlg}
                                />
                            )}
                        </div>
                    ) : (
                        <div className="text-center text-white/50 text-sm py-8">
                            {solution === "The cube is already solved!" ? (
                                <div className="flex flex-col items-center gap-2">
                                    <span className="text-3xl">🎉</span>
                                    <span className="font-semibold text-white/90 text-sm">Cube is already solved!</span>
                                    <span className="text-[11px] text-white/50">All faces are already in their solved states.</span>
                                </div>
                            ) : (
                                "Loading 3D solution..."
                            )}
                        </div>
                    )}
                </div>

                {/* Guided Step Bar */}
                {hasSteps && (
                    <div className="px-4 py-3 bg-white/[0.04] border-t border-white/5 flex flex-col gap-2.5">
                        {!hasStartedGuidedSolve ? (
                            <div className="flex flex-col gap-2">
                                <button
                                    onClick={onStartGuidedSolve}
                                    className="w-full h-10 bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/40 rounded-xl flex items-center justify-center gap-2 text-xs font-bold text-white uppercase tracking-wider transition-all active:scale-95 shadow-lg shadow-emerald-600/20"
                                >
                                    <Play className="w-3.5 h-3.5 fill-current" />
                                    Start Guided Solve ({solutionMoves.length} steps)
                                </button>
                                <p className="text-[10px] text-white/50 text-center">
                                    Hold <span className="text-red-400 font-semibold">Red</span> front &amp; <span className="text-yellow-300 font-semibold">Yellow</span> top, then press Start or say &ldquo;I&apos;m ready&rdquo;
                                </p>
                            </div>
                        ) : isComplete ? (
                            <div className="flex items-center justify-center gap-2 py-1 text-emerald-300 text-xs font-bold uppercase tracking-wider">
                                <span>🎉</span>
                                <span>Solved! All {solutionMoves.length} moves done</span>
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex flex-col min-w-0">
                                        <span className="text-[9px] text-blue-400 font-bold uppercase tracking-widest">
                                            Step {currentStepIndex + 1} of {solutionMoves.length}
                                        </span>
                                        {moveHint && (
                                            <span className="text-[11px] text-white/70 truncate" title={moveHint}>
                                                {moveHint}
                                            </span>
                                        )}
                                    </div>
                                    <span className="px-2.5 py-1 bg-blue-500/20 border border-blue-400/40 rounded-lg font-mono text-base font-bold text-white flex-shrink-0">
                                        {currentMove}
                                    </span>
                                </div>

                                <div className="grid grid-cols-3 gap-1.5">
                                    <button
                                        onClick={onPreviousStep}
                                        disabled={currentStepIndex === 0}
                                        className="h-9 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed border border-white/10 rounded-lg flex items-center justify-center gap-1 text-[11px] font-semibold text-white/80 transition-all active:scale-95"
                                        title="Previous Step"
                                    >
                                        <ChevronLeft className="w-3.5 h-3.5" />
                                        Prev
                                    </button>
                                    <button
                                        onClick={onReplayStep}
                                        className="h-9 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg flex items-center justify-center gap-1 text-[11px] font-semibold text-white/80 transition-all active:scale-95"
                                        title="Replay Current Step"
                                    >
                                        <Repeat className="w-3.5 h-3.5" />
                                        Replay
                                    </button>
                                    <button
                                        onClick={onAdvanceStep}
                                        className="h-9 bg-blue-600 hover:bg-blue-500 border border-blue-400/40 rounded-lg flex items-center justify-center gap-1 text-[11px] font-bold text-white transition-all active:scale-95"
                                        title="Next Step"
                                    >
                                        Next
                                        <ChevronRight className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                )}

                {/* Footer / Actions */}
                <div className="p-4 bg-white/5 border-t border-white/5 flex flex-col gap-2">
                    <button
                        onClick={onReset}
                        className="w-full h-11 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl flex items-center justify-center gap-2 text-xs font-bold text-white/80 transition-all active:scale-95"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        START NEW SCAN
                    </button>
                    <p className="text-[9px] text-white/30 text-center uppercase tracking-widest mt-1">
                        {isAutoFollowActive && isLiveConnected
                            ? 'AI advances automatically • Say "next", "repeat", or "back"'
                            : 'Apply moves in order to solve'}
                    </p>
                </div>
            </div>

            {/* Steps Section */}
            {solution && solution !== "The cube is already solved!" && (
                <div className="bg-black/60 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 shadow-[0_20px_50px_rgba(0,0,0,0.5)] overflow-y-auto custom-scrollbar flex-shrink min-h-0">
                    <h4 className="text-[11px] font-bold text-white/80 uppercase tracking-widest mb-3">Steps</h4>
                    <div className="flex flex-col gap-2">
                        {solution.split('\n').map((step, i) => {
                            const separatorIndex = step.indexOf(':');
                            const phase = separatorIndex > -1 ? step.slice(0, separatorIndex) : `Step ${i + 1}`;
                            const moves = separatorIndex > -1 ? step.slice(separatorIndex + 1).trim() : step;
                            return (
                                <div key={i} className="flex flex-col gap-1 bg-white/5 rounded-lg p-3">
                                    <span className="text-[9px] text-blue-400 font-bold uppercase tracking-widest">{phase}</span>
                                    <span className="text-sm font-mono text-white/90 leading-relaxed">{moves}</span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            <style>{`
                .custom-scrollbar::-webkit-scrollbar {
                    width: 4px;
                }
                .custom-scrollbar::-webkit-scrollbar-track {
                    background: transparent;
                }
                .custom-scrollbar::-webkit-scrollbar-thumb {
                    background: rgba(255, 255, 255, 0.1);
                    border-radius: 10px;
                }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover {
                    background: rgba(255, 255, 255, 0.2);
                }
            `}</style>
        </div>
    );
}
