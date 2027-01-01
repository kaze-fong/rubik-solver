import { useState, useMemo } from 'react';
import { RotateCw, AlertTriangle } from 'lucide-react';
import type { ScanningState, PuzzleType } from '../types';
import { validateCubeFaces } from '../lib/cubeValidator';

interface CubeVisualizerProps {
    state?: string | null; // 54, 96, or 150 character string
    scanningState?: ScanningState;
    puzzleType: PuzzleType;
    onFaceColorChange?: (face: keyof ScanningState, index: number, color: string) => void;
    onRotateFace?: (face: keyof ScanningState) => void;
}

const colorMap: Record<string, string> = {
    'f': 'bg-red-500',
    'r': 'bg-red-500', // red color
    'u': 'bg-yellow-400',
    'd': 'bg-white',
    'l': 'bg-blue-600',
    'b': 'bg-blue-600', // blue color
    'g': 'bg-green-500',
    'w': 'bg-white',
    'y': 'bg-yellow-400',
    'o': 'bg-orange-500',
};

const COLOR_CYCLE = ['g', 'o', 'b', 'r', 'w', 'y'];
const PALETTE_COLORS = ['r', 'b', 'y', 'g', 'w', 'o'];

export default function CubeVisualizer({ state, scanningState, puzzleType, onFaceColorChange, onRotateFace }: CubeVisualizerProps) {
    const [selectedColor, setSelectedColor] = useState<string | null>(null);
    const size = puzzleType === '3x3' ? 3 : puzzleType === '4x4' ? 4 : 5;
    const numStickers = size * size;

    // Default faces based on size
    let faces: Record<string, string[]> = {
        front: Array(numStickers).fill(''),
        right: Array(numStickers).fill(''),
        up: Array(numStickers).fill(''),
        down: Array(numStickers).fill(''),
        left: Array(numStickers).fill(''),
        back: Array(numStickers).fill(''),
    };

    // Set centers for 3x3 and 5x5 default if no state
    if (puzzleType === '3x3') {
        faces.front[4] = 'r';
        faces.right[4] = 'g';
        faces.up[4] = 'y';
        faces.down[4] = 'w';
        faces.left[4] = 'b';
        faces.back[4] = 'o';
    } else if (puzzleType === '5x5') {
        faces.front[12] = 'r';
        faces.right[12] = 'g';
        faces.up[12] = 'y';
        faces.down[12] = 'w';
        faces.left[12] = 'b';
        faces.back[12] = 'o';
    }

    if (state && state.length === numStickers * 6) {
        faces = {
            front: state.slice(0 * numStickers, 1 * numStickers).split(''),
            right: state.slice(1 * numStickers, 2 * numStickers).split(''),
            up: state.slice(2 * numStickers, 3 * numStickers).split(''),
            down: state.slice(3 * numStickers, 4 * numStickers).split(''),
            left: state.slice(4 * numStickers, 5 * numStickers).split(''),
            back: state.slice(5 * numStickers, 6 * numStickers).split(''),
        };
    } else if (scanningState) {
        (Object.keys(faces) as Array<keyof typeof faces>).forEach(key => {
            const faceString = scanningState[key as keyof ScanningState];
            if (faceString && faceString.length === numStickers) {
                faces[key] = faceString.split('');
            }
        });
    }

    const colorCounts = PALETTE_COLORS.reduce((acc, c) => ({ ...acc, [c]: 0 }), {} as Record<string, number>);
    Object.values(faces).forEach(face => {
        face.forEach(s => {
            let c = s?.toLowerCase() || '';
            if (c === 'f') c = 'r';
            if (c === 'u') c = 'y';
            if (c === 'd') c = 'w';
            if (c === 'l') c = 'b';
            
            if (colorCounts[c] !== undefined) {
                colorCounts[c]++;
            }
        });
    });

    const validation = useMemo(() => {
        return validateCubeFaces(faces as Record<keyof ScanningState, string[]>, puzzleType);
    }, [state, scanningState, puzzleType]);

    const renderFace = (faceName: keyof ScanningState) => {
        const stickers = faces[faceName];
        const gridClass = puzzleType === '3x3' ? 'grid-cols-3 grid-rows-3' : puzzleType === '4x4' ? 'grid-cols-4 grid-rows-4' : 'grid-cols-5 grid-rows-5';
        const stickerClass = puzzleType === '5x5' ? 'w-2 h-2 rounded-[1.5px]' : 'w-3 h-3 rounded-[2px]';
        const hasScannedFace = !!scanningState?.[faceName] && scanningState[faceName]!.length === numStickers;

        return (
            <div className="relative group">
                <div className={`grid ${gridClass} gap-0.5 p-1 bg-black/40 rounded-md border border-white/5`}>
                    {stickers.map((s, i) => {
                        const mappedColor = colorMap[s?.toLowerCase()] || 'bg-white/10';
                        const isClickable = !!onFaceColorChange;
                        const isInvalid = validation.invalidStickers.has(`${faceName}:${i}`);

                        return (
                            <div
                                key={i}
                                className={`${stickerClass} ${mappedColor} ${isInvalid ? 'ring-2 ring-red-400 animate-pulse z-10' : ''} ${isClickable ? 'cursor-pointer hover:ring-1 hover:ring-white/60 transition-all' : ''}`}
                                title={isInvalid ? 'Invalid piece detected — click to fix or rotate face' : undefined}
                                onClick={() => {
                                    if (isClickable && onFaceColorChange) {
                                        if (selectedColor) {
                                            onFaceColorChange(faceName, i, selectedColor);
                                        } else {
                                            const currentChar = s?.toLowerCase() || '';
                                            let idx = COLOR_CYCLE.indexOf(currentChar);
                                            if (idx === -1) {
                                                const faceColorMap: Record<string, string> = {
                                                    'f': 'r', 'r': 'g', 'u': 'y', 'd': 'w', 'l': 'b', 'b': 'o'
                                                };
                                                idx = COLOR_CYCLE.indexOf(faceColorMap[currentChar] || 'r');
                                                if (idx === -1) idx = -1;
                                            }
                                            const nextColor = COLOR_CYCLE[(idx + 1) % COLOR_CYCLE.length];
                                            onFaceColorChange(faceName, i, nextColor);
                                        }
                                    }
                                }}
                            />
                        );
                    })}
                </div>
                {onRotateFace && hasScannedFace && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onRotateFace(faceName);
                        }}
                        className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-black/80 hover:bg-blue-600 border border-white/25 text-white/80 hover:text-white flex items-center justify-center opacity-70 group-hover:opacity-100 transition-all shadow-md cursor-pointer z-20"
                        title={`Rotate ${faceName} face 90° clockwise`}
                    >
                        <RotateCw className="w-2.5 h-2.5" />
                    </button>
                )}
            </div>
        );
    };

    return (
        <div className="flex flex-col items-center gap-2 p-3 bg-black/40 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl w-full">
            <div className="flex w-full justify-between items-center mb-1">
                <h4 className="text-[9px] font-bold text-white/40 uppercase tracking-widest pl-1">Cube State Preview</h4>
                {selectedColor && (
                    <span className="text-[8px] text-white/50 bg-white/10 px-2 py-0.5 rounded-full uppercase tracking-wider">
                        Paint Mode
                    </span>
                )}
            </div>

            {/* Color Palette Selection */}
            <div className="flex gap-2 p-2 bg-black/50 rounded-lg border border-white/5 w-full justify-center mb-2">
                {PALETTE_COLORS.map(c => {
                    const count = colorCounts[c];
                    const expected = puzzleType === '3x3' ? 9 : puzzleType === '4x4' ? 16 : 25;
                    const isError = count > expected;
                    const isComplete = count === expected;

                    return (
                        <div key={c} className="flex flex-col items-center gap-1.5">
                            <button
                                onClick={() => setSelectedColor(c === selectedColor ? null : c)}
                                className={`w-6 h-6 rounded-md ${colorMap[c]} border-2 transition-all ${selectedColor === c ? 'border-white scale-110 z-10 shadow-[0_0_10px_rgba(255,255,255,0.5)]' : 'border-black/50 opacity-60 hover:opacity-100 hover:scale-105'}`}
                                title={`Select color`}
                            />
                            <span className={`text-[9px] font-mono font-bold ${isError ? 'text-red-400' : isComplete ? 'text-green-400' : 'text-white/40'}`}>
                                {count}
                            </span>
                        </div>
                    );
                })}
            </div>

            {/* Net Layout */}
            <div className="grid grid-cols-4 grid-rows-3 gap-1">
                {/* Row 1 */}
                <div className="col-start-2">{renderFace('up')}</div>

                {/* Row 2 */}
                <div className="col-start-1">{renderFace('left')}</div>
                <div className="col-start-2">{renderFace('front')}</div>
                <div className="col-start-3">{renderFace('right')}</div>
                <div className="col-start-4">{renderFace('back')}</div>

                {/* Row 3 */}
                <div className="col-start-2">{renderFace('down')}</div>
            </div>

            {/* Live Piece & Orbit Validation Warnings */}
            {validation.issues.length > 0 && (
                <div className="w-full mt-1 p-2.5 bg-amber-500/10 border border-amber-400/30 rounded-xl flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-300 uppercase tracking-wider">
                        <AlertTriangle className="w-3 h-3 flex-shrink-0" />
                        <span>{validation.issues.length} State {validation.issues.length === 1 ? 'Issue' : 'Issues'} Detected</span>
                    </div>
                    <ul className="text-[10px] text-amber-200/85 leading-snug space-y-0.5 pl-1">
                        {validation.issues.slice(0, 4).map((issue, idx) => (
                            <li key={idx}>• {issue}</li>
                        ))}
                        {validation.issues.length > 4 && (
                            <li className="text-amber-300/60 italic">+{validation.issues.length - 4} more issue(s)</li>
                        )}
                    </ul>
                    <p className="text-[9px] text-white/45 mt-0.5">
                        Tip: Click the ↻ icon on any face if it was scanned sideways/upside-down.
                    </p>
                </div>
            )}
        </div>
    );
}
