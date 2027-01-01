import type { ScanningState, PuzzleType } from '../types';
import { Check, Circle, Camera } from 'lucide-react';

interface ScanningProgressProps {
    scanningState: ScanningState;
    lastCapturedFace?: keyof ScanningState | null;
    active: boolean;
    puzzleType: PuzzleType;
    onForceScan?: (faceId: string) => void;
}

export default function ScanningProgress({ scanningState, lastCapturedFace, active, puzzleType, onForceScan }: ScanningProgressProps) {
    if (!active) return null;

    const faces = [
        { id: 'up', label: 'Up (Yellow)' },
        { id: 'down', label: 'Down (White)' },
        { id: 'left', label: 'Left (Blue)' },
        { id: 'right', label: 'Right (Green)' },
        { id: 'front', label: 'Front (Red)' },
        { id: 'back', label: 'Back (Orange)' },
    ] as const;

    return (
        <div className="flex flex-col gap-3">
            <div className="bg-black/40 backdrop-blur-xl border border-white/10 rounded-2xl p-4 shadow-2xl">
                <h3 className="text-[10px] font-bold text-white/40 uppercase tracking-[0.2em] mb-3">
                    Scanning Progress
                </h3>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                    {faces.map((face) => {
                        const stateValue = scanningState[face.id];
                        const expectedChars = puzzleType === '3x3' ? 9 : puzzleType === '4x4' ? 16 : 25;
                        const isScanned = !!stateValue && stateValue.length === expectedChars && !stateValue.includes('?');
                        const isJustCaptured = lastCapturedFace === face.id;
                        return (
                            <div
                                key={face.id}
                                className={`flex items-center justify-between gap-1 group rounded-lg px-1.5 py-0.5 transition-all duration-300 ${isJustCaptured ? 'bg-green-500/20 ring-1 ring-green-400/60' : ''}`}
                            >
                                <div className="flex items-center gap-2">
                                    <div className={`w-4 h-4 rounded-md flex items-center justify-center transition-colors duration-300 ${isScanned ? 'bg-green-500/20 border border-green-500/50' : 'bg-white/5 border border-white/10'
                                        }`}>
                                        {isScanned ? (
                                            <Check className="w-2.5 h-2.5 text-green-500" />
                                        ) : (
                                            <Circle className="w-1.5 h-1.5 text-white/20" />
                                        )}
                                    </div>
                                    <span className={`text-[10px] font-medium uppercase tracking-wider ${isScanned ? 'text-white/90' : 'text-white/40'
                                        }`}>
                                        {face.label}
                                    </span>
                                </div>
                                <button
                                    onClick={() => onForceScan && onForceScan(face.id)}
                                    className="p-1.5 bg-white/10 hover:bg-blue-500/50 hover:text-white rounded transition-all pointer-events-auto text-white/50"
                                    title={`Manually rescan ${face.label}`}
                                >
                                    <Camera className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Visual indicator of completeness */}
            <div className="bg-black/40 backdrop-blur-xl border border-white/10 rounded-xl px-4 py-2 flex items-center justify-between shadow-2xl">
                <span className="text-[9px] font-bold text-white/40 uppercase tracking-widest">
                    Status
                </span>
                <span className="text-[10px] font-bold text-blue-500 uppercase tracking-widest">
                    {Object.values(scanningState).filter(val => val && !val.includes('?')).length} / 6 Faces
                </span>
            </div>
        </div>
    );
}
