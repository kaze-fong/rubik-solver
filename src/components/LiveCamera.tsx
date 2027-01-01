import { useEffect, useRef, useState, forwardRef, useImperativeHandle } from 'react';
import type { PuzzleType } from '../types';

type LiveCameraProps = {
    onFrame: (base64: string) => void;
    active: boolean;
    puzzleType?: PuzzleType;
    mode?: 'scanning' | 'guiding';
    onTurnSettled?: () => void;
};

export interface LiveCameraRef {
    captureCroppedFrame: () => string | null;
}

const LiveCamera = forwardRef<LiveCameraRef, LiveCameraProps>(({ onFrame, active, puzzleType = '3x3', mode = 'scanning', onTurnSettled }, ref) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const motionCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const onTurnSettledRef = useRef(onTurnSettled);
    onTurnSettledRef.current = onTurnSettled;
    const [hasPermission, setHasPermission] = useState<boolean | null>(null);
    const [guidingActivity, setGuidingActivity] = useState<'watching' | 'moving' | 'checking'>('watching');

    const captureCenterSquare = (targetCssSize: number, outputSize: number, quality: number): string | null => {
        if (!videoRef.current || !canvasRef.current || !hasPermission) return null;

        const video = videoRef.current;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx || video.videoWidth === 0 || video.videoHeight === 0) return null;

        const videoWidth = video.videoWidth;
        const videoHeight = video.videoHeight;
        const displayWidth = video.clientWidth;
        const displayHeight = video.clientHeight;
        if (displayWidth === 0 || displayHeight === 0) return null;

        const scale = Math.max(displayWidth / videoWidth, displayHeight / videoHeight);
        const projectedWidth = videoWidth * scale;
        const projectedHeight = videoHeight * scale;
        const offsetX = (projectedWidth - displayWidth) / 2;
        const offsetY = (projectedHeight - displayHeight) / 2;

        const boxLeft = displayWidth / 2 - targetCssSize / 2;
        const boxTop = displayHeight / 2 - targetCssSize / 2;

        const sourceLeft = Math.max(0, (boxLeft + offsetX) / scale);
        const sourceTop = Math.max(0, (boxTop + offsetY) / scale);
        const sourceSize = Math.min(targetCssSize / scale, videoWidth - sourceLeft, videoHeight - sourceTop);

        canvas.width = outputSize;
        canvas.height = outputSize;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
            video,
            sourceLeft, sourceTop, sourceSize, sourceSize,
            0, 0, outputSize, outputSize
        );

        const url = canvas.toDataURL('image/jpeg', quality);
        return url.split(',')[1];
    };

    useImperativeHandle(ref, () => ({
        captureCroppedFrame: () => {
            const base64Crop = captureCenterSquare(340, 640, 0.92);
            if (base64Crop) {
                console.log(`[Camera] Captured crop base64: ${base64Crop.substring(0, 50)}... length: ${base64Crop.length}`);
            }
            return base64Crop;
        }
    }));

    useEffect(() => {
        async function setupCamera() {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: "environment",
                        width: { ideal: 1280 },
                        height: { ideal: 720 }
                    },
                    audio: false
                });
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    setHasPermission(true);
                }
            } catch (err) {
                console.error("Camera permission denied", err);
                setHasPermission(false);
            }
        }

        setupCamera();

        return () => {
            if (videoRef.current?.srcObject) {
                const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
                tracks.forEach(track => track.stop());
            }
        };
    }, []);

    useEffect(() => {
        if (!active || !hasPermission) return;

        const intervalMs = mode === 'guiding' ? 400 : 1000;
        const interval = setInterval(() => {
            // In guiding mode, stream faster (2.5 FPS) with a wider crop so hands and turns are clearly captured
            const base64 = mode === 'guiding'
                ? captureCenterSquare(580, 512, 0.78)
                : captureCenterSquare(420, 640, 0.9);
            if (base64) {
                onFrame(base64);
            }
        }, intervalMs);

        return () => clearInterval(interval);
    }, [active, hasPermission, onFrame, mode]);

    // Lightweight client-side motion-settle detector for guiding mode:
    // Detects when the user performs a turn and pauses, then triggers an immediate Gemini Live check.
    useEffect(() => {
        if (!active || !hasPermission || mode !== 'guiding') {
            setGuidingActivity('watching');
            return;
        }

        if (!motionCanvasRef.current) {
            const c = document.createElement('canvas');
            c.width = 64;
            c.height = 64;
            motionCanvasRef.current = c;
        }
        const mCanvas = motionCanvasRef.current;
        const mCtx = mCanvas.getContext('2d', { willReadFrequently: true });
        if (!mCtx) return;

        let prevLuma: Uint8Array | null = null;
        let sawMotion = false;
        let quietTicks = 0;
        let checkingResetTimer: ReturnType<typeof setTimeout> | null = null;

        const MOTION_START_THRESHOLD = 11;
        const MOTION_SETTLE_THRESHOLD = 6.5;

        const tick = setInterval(() => {
            const video = videoRef.current;
            if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

            const vw = video.videoWidth;
            const vh = video.videoHeight;
            const cropSize = Math.min(vw, vh) * 0.65;
            const sx = (vw - cropSize) / 2;
            const sy = (vh - cropSize) / 2;

            mCtx.drawImage(video, sx, sy, cropSize, cropSize, 0, 0, 64, 64);
            const { data } = mCtx.getImageData(0, 0, 64, 64);
            const luma = new Uint8Array(64 * 64);
            for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
                luma[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
            }

            if (prevLuma) {
                let diffSum = 0;
                for (let i = 0; i < luma.length; i++) {
                    diffSum += Math.abs(luma[i] - prevLuma[i]);
                }
                const mad = diffSum / luma.length;

                if (mad >= MOTION_START_THRESHOLD) {
                    sawMotion = true;
                    quietTicks = 0;
                    setGuidingActivity('moving');
                } else if (sawMotion && mad <= MOTION_SETTLE_THRESHOLD) {
                    quietTicks += 1;
                    if (quietTicks >= 2) {
                        sawMotion = false;
                        quietTicks = 0;
                        setGuidingActivity('checking');
                        if (checkingResetTimer) clearTimeout(checkingResetTimer);
                        checkingResetTimer = setTimeout(() => setGuidingActivity('watching'), 1200);

                        // Push an immediate fresh frame right as the turn settles, then notify Gemini
                        const settledFrame = captureCenterSquare(580, 512, 0.82);
                        if (settledFrame) {
                            onFrame(settledFrame);
                        }
                        onTurnSettledRef.current?.();
                    }
                }
            }
            prevLuma = luma;
        }, 200);

        return () => {
            clearInterval(tick);
            if (checkingResetTimer) clearTimeout(checkingResetTimer);
        };
    }, [active, hasPermission, mode, onFrame]);

    return (
        <div className="relative w-full h-full bg-black flex items-center justify-center overflow-hidden">
            {hasPermission === false && (
                <div className="absolute z-50 px-6 py-3 bg-red-500/20 backdrop-blur-xl border border-red-500/50 rounded-2xl text-white font-medium flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                    Camera Permission Denied
                </div>
            )}

            <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover transition-opacity duration-1000 ${hasPermission ? 'opacity-100' : 'opacity-0'}`}
            />

            {/* Subtle Auto-Observation Framing Hint */}
            {active && hasPermission && mode === 'scanning' && (
                <>
                    {/* Non-blocking soft corner brackets */}
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 pointer-events-none">
                        <div className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-white/35 rounded-tl-lg" />
                        <div className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-white/35 rounded-tr-lg" />
                        <div className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-white/35 rounded-bl-lg" />
                        <div className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-white/35 rounded-br-lg" />

                        {/* Framing hint pill */}
                        <div className="absolute -bottom-10 left-1/2 -translate-x-1/2 whitespace-nowrap">
                            <span className="inline-flex items-center gap-2 px-3 py-1 bg-black/50 backdrop-blur-md rounded-full text-[10px] font-medium text-white/80 uppercase tracking-widest border border-white/10">
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
                                Observing {puzzleType} • Show &amp; rotate cube freely
                            </span>
                        </div>
                    </div>

                    {/* Subtle Overlay Vignette */}
                    <div className="absolute inset-0 bg-radial-gradient from-transparent to-black/30 pointer-events-none" />
                </>
            )}

            {/* Guided Solve Watching Indicator */}
            {active && hasPermission && mode === 'guiding' && (
                <div className="absolute top-24 left-1/2 -translate-x-1/2 z-10 pointer-events-none">
                    <span className={`inline-flex items-center gap-2 px-3.5 py-1.5 bg-black/60 backdrop-blur-md rounded-full text-[10px] font-semibold uppercase tracking-widest border shadow-lg transition-colors ${
                        guidingActivity === 'checking'
                            ? 'text-blue-300 border-blue-400/40'
                            : guidingActivity === 'moving'
                                ? 'text-amber-300 border-amber-400/40'
                                : 'text-emerald-300 border-emerald-500/30'
                    }`}>
                        <span className={`w-2 h-2 rounded-full animate-pulse ${
                            guidingActivity === 'checking'
                                ? 'bg-blue-400'
                                : guidingActivity === 'moving'
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-400'
                        }`} />
                        {guidingActivity === 'checking'
                            ? 'Checking Turn...'
                            : guidingActivity === 'moving'
                                ? 'Turn Detected...'
                                : 'AI Watching • Auto-Follow Active'}
                    </span>
                </div>
            )}

            {/* Hidden canvas for processing */}
            <canvas ref={canvasRef} className="hidden" />
        </div>
    );
});

export default LiveCamera;
