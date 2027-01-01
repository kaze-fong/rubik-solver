import { Play, Square } from 'lucide-react';
import type { PuzzleType } from '../types';

interface ControlPanelProps {
    isConnected: boolean;
    onConnect: () => void;
    onDisconnect: () => void;
    puzzleType: PuzzleType;
    onPuzzleTypeChange: (type: PuzzleType) => void;
}

export default function ControlPanel({
    isConnected,
    onConnect,
    onDisconnect,
    puzzleType,
    onPuzzleTypeChange
}: ControlPanelProps) {
    return (
        <div className="absolute bottom-12 left-1/2 -translate-x-1/2 flex flex-col items-center gap-6 z-30 w-full max-w-md px-6">
            {/* Puzzle Type Toggle */}
            <div className="flex bg-white/5 backdrop-blur-xl border border-white/10 p-1 rounded-2xl shadow-2xl">
                {(['3x3', '4x4', '5x5'] as PuzzleType[]).map((type) => (
                    <button
                        key={type}
                        onClick={() => !isConnected && onPuzzleTypeChange(type)}
                        disabled={isConnected}
                        className={`px-6 py-2 rounded-xl text-[10px] font-bold tracking-widest transition-all duration-300 ${puzzleType === type
                            ? 'bg-blue-600 text-white shadow-[0_0_15px_rgba(37,99,235,0.4)]'
                            : 'text-white/40 hover:text-white/60'
                            } ${isConnected ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                        {type}
                    </button>
                ))}
            </div>

            <div className="p-2 bg-black/40 backdrop-blur-2xl rounded-[2.5rem] border border-white/10 shadow-2xl flex items-center gap-2">
                <button
                    onClick={isConnected ? onDisconnect : onConnect}
                    className={`group relative flex items-center justify-center w-16 h-16 rounded-[2rem] transition-all duration-500 overflow-hidden ${isConnected
                        ? "bg-red-500/90 hover:bg-red-500 shadow-[0_0_20px_rgba(239,68,68,0.4)]"
                        : "bg-blue-600 hover:bg-blue-500 shadow-[0_0_20px_rgba(37,99,235,0.4)]"
                        }`}
                >
                    <div className="absolute inset-0 bg-gradient-to-tr from-white/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />

                    {isConnected ? (
                        <Square className="w-6 h-6 text-white fill-white transition-transform group-hover:scale-90 duration-300" />
                    ) : (
                        <Play className="w-6 h-6 text-white fill-white transition-transform group-hover:scale-110 duration-300 ml-1" />
                    )}
                </button>
            </div>
        </div>
    );
}
