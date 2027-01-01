import { useRef, useState, useEffect, useCallback } from 'react';
import type { LiveIncomingMessage, LiveOutgoingMessage, ScanningState, PuzzleType } from '../types';
import { solveCube, solve4x4Cube, solve5x5Cube, formatSolution, formatSolutionForTwisty, invertAlg } from '../lib/solver';
import { extractFaceColorsFromImage } from '../lib/vision';
import { rotateFaceStringCW } from '../lib/cubeValidator';

const API_KEY = import.meta.env.VITE_GEMINI_API_KEY;
const HOST = "generativelanguage.googleapis.com";
const MODEL = import.meta.env.VITE_GEMINI_MODEL || "models/gemini-4-live";

const INITIAL_SCANNING_STATE_3X3: ScanningState = {
    front: null,
    right: null,
    up: null,
    down: null,
    left: null,
    back: null,
};

const INITIAL_SCANNING_STATE_4X4: ScanningState = {
    front: null,
    right: null,
    up: null,
    down: null,
    left: null,
    back: null,
};

const INITIAL_SCANNING_STATE_5X5: ScanningState = {
    front: null,
    right: null,
    up: null,
    down: null,
    left: null,
    back: null,
};

export function describeMove(move: string): string {
    const m = move.trim();
    if (!m) return '';
    const isPrime = m.endsWith("'");
    const isDouble = m.endsWith("2");
    const base = m.replace(/['2]+$/, '');
    const isInnerSlice = base.startsWith('2') && !base.endsWith('w');
    const isWide = base.endsWith('w') || (base.length === 1 && base === base.toLowerCase() && /[frudlb]/.test(base));
    const faceChar = base.replace(/^2/, '').replace(/w$/i, '').toUpperCase();

    const faceNames: Record<string, string> = {
        F: 'Front (Red)',
        R: 'Right (Green)',
        U: 'Up (Yellow)',
        D: 'Down (White)',
        L: 'Left (Blue)',
        B: 'Back (Orange)',
        M: 'Middle vertical slice',
        E: 'Middle horizontal slice',
        S: 'Middle standing slice',
    };
    const faceLabel = faceNames[faceChar] || faceChar;
    const isMidSlice = faceChar === 'M' || faceChar === 'E' || faceChar === 'S';
    const layerLabel = isMidSlice
        ? faceLabel
        : isInnerSlice
            ? `${faceLabel} inner slice`
            : isWide
                ? `${faceLabel} two layers`
                : `${faceLabel} face`;
    const dirLabel = isDouble ? '180 degrees (double turn)' : isPrime ? 'counter-clockwise 90 degrees' : 'clockwise 90 degrees';
    return `${m} — turn ${layerLabel} ${dirLabel}`;
}

async function animateTwistyMove(moveIndex: number): Promise<void> {
    const player = document.getElementById("twisty-player") as any;
    if (!player) return;
    try {
        if (player.pause) player.pause();
        const indexer = await player.experimentalModel?.indexer?.get?.();
        if (indexer && typeof indexer.indexToMoveStartTimestamp === 'function') {
            const startTs = indexer.indexToMoveStartTimestamp(moveIndex);
            player.experimentalModel.timestampRequest.set(startTs);
        }
        player.controller?.animationController?.play?.({
            direction: 1,
            untilBoundary: "move",
        });
    } catch (e) {
        console.warn("[Twisty] Failed to animate move index:", moveIndex, e);
        player.controller?.animationController?.play?.({
            direction: 1,
            untilBoundary: "move",
        });
    }
}

function deduceCubeState(currentState: ScanningState, puzzleType: PuzzleType): { updatedState: ScanningState, lastFace: keyof ScanningState | null } {
    if (puzzleType === '4x4') {
        // Deduction is complex for 4x4, return as is for now
        return { updatedState: currentState, lastFace: null };
    }
    if (puzzleType === '5x5') {
        const faceKeys = ['front', 'right', 'up', 'down', 'left', 'back'] as (keyof ScanningState)[];
        const FACE_CENTERS: Record<string, string> = { front: 'r', right: 'g', up: 'y', down: 'w', left: 'b', back: 'o' };
        let updated = { ...currentState };
        faceKeys.forEach(f => {
            const current = updated[f];
            if (current && current.length === 25 && current[12] === '?') {
                const arr = current.split('');
                arr[12] = FACE_CENTERS[f];
                updated[f] = arr.join('');
            }
        });
        return { updatedState: updated, lastFace: null };
    }
    const faceKeys = ['front', 'right', 'up', 'down', 'left', 'back'] as (keyof ScanningState)[];
    let faces: Record<string, string[]> = {};

    faceKeys.forEach(key => {
        faces[key] = (currentState[key] || '?????????').split('');
    });

    const normalizeChar = (char: string) => {
        if (char === '?') return '?';
        const l = char.toLowerCase();
        return l === 'f' ? 'r' : l === 'u' ? 'y' : l === 'd' ? 'w' : l === 'l' ? 'b' : l;
    };

    const getFace = (slot: { f: keyof ScanningState, i: number }) => normalizeChar(faces[slot.f][slot.i]);
    const setFace = (slot: { f: keyof ScanningState, i: number }, color: string) => { faces[slot.f][slot.i] = color; };

    const FACE_CENTERS: Record<string, string> = { front: 'r', right: 'g', up: 'y', down: 'w', left: 'b', back: 'o' };

    const VALID_CORNERS = ['ygr', 'ybr', 'rgw', 'wbr', 'ogy', 'ybo', 'wgo', 'obw'];
    const CORNER_SLOTS: { f: keyof ScanningState, i: number }[][] = [
        [{ f: 'up', i: 8 }, { f: 'right', i: 0 }, { f: 'front', i: 2 }], // FUR
        [{ f: 'up', i: 6 }, { f: 'left', i: 2 }, { f: 'front', i: 0 }], // FUL
        [{ f: 'front', i: 8 }, { f: 'right', i: 6 }, { f: 'down', i: 2 }], // FDR
        [{ f: 'down', i: 0 }, { f: 'left', i: 8 }, { f: 'front', i: 6 }], // FDL
        [{ f: 'back', i: 0 }, { f: 'right', i: 2 }, { f: 'up', i: 2 }], // BUR
        [{ f: 'up', i: 0 }, { f: 'left', i: 0 }, { f: 'back', i: 2 }], // BUL
        [{ f: 'down', i: 8 }, { f: 'right', i: 8 }, { f: 'back', i: 6 }], // BDR
        [{ f: 'back', i: 8 }, { f: 'left', i: 6 }, { f: 'down', i: 6 }], // BDL
    ];

    const VALID_EDGES = ['ry', 'rg', 'rw', 'rb', 'oy', 'og', 'ow', 'ob', 'yg', 'yb', 'wg', 'wb'];
    const EDGE_SLOTS: { f: keyof ScanningState, i: number }[][] = [
        [{ f: 'front', i: 1 }, { f: 'up', i: 7 }], // FU
        [{ f: 'front', i: 5 }, { f: 'right', i: 3 }], // FR
        [{ f: 'front', i: 7 }, { f: 'down', i: 1 }], // FD
        [{ f: 'front', i: 3 }, { f: 'left', i: 5 }], // FL
        [{ f: 'back', i: 1 }, { f: 'up', i: 1 }], // BU
        [{ f: 'back', i: 3 }, { f: 'right', i: 5 }], // BR
        [{ f: 'back', i: 7 }, { f: 'down', i: 7 }], // BD
        [{ f: 'back', i: 5 }, { f: 'left', i: 3 }], // BL
        [{ f: 'up', i: 5 }, { f: 'right', i: 1 }], // UR
        [{ f: 'up', i: 3 }, { f: 'left', i: 1 }], // UL
        [{ f: 'down', i: 5 }, { f: 'right', i: 7 }], // DR
        [{ f: 'down', i: 3 }, { f: 'left', i: 7 }], // DL
    ];

    function matchesCyclic(pattern: string[], validSeq: string): boolean {
        const doubleSeq = validSeq + validSeq;
        for (let shift = 0; shift < 3; shift++) {
            let match = true;
            for (let i = 0; i < 3; i++) {
                if (pattern[i] !== '?' && pattern[i] !== doubleSeq[shift + i]) {
                    match = false;
                    break;
                }
            }
            if (match) return true;
        }
        return false;
    }

    let changed = true;
    let iterations = 0;
    while (changed && iterations < 15) {
        changed = false;
        iterations++;

        // 1. Deduce Centers
        faceKeys.forEach(f => {
            if (getFace({ f, i: 4 }) === '?') {
                setFace({ f, i: 4 }, FACE_CENTERS[f]);
                changed = true;
            }
        });

        // 2. Deduce Corners
        CORNER_SLOTS.forEach(slot => {
            const colors = slot.map(s => getFace(s));
            const knownCount = colors.filter(c => c !== '?').length;
            if (knownCount === 2) { // Need exactly 2 to uniquely deduce the 3rd
                const matches = VALID_CORNERS.filter(vc => matchesCyclic(colors, vc));
                if (matches.length === 1) {
                    const vc = matches[0];
                    const doubleSeq = vc + vc;
                    for (let shift = 0; shift < 3; shift++) {
                        let match = true;
                        for (let i = 0; i < 3; i++) {
                            if (colors[i] !== '?' && colors[i] !== doubleSeq[shift + i]) {
                                match = false; break;
                            }
                        }
                        if (match) {
                            slot.forEach((s, i) => {
                                if (colors[i] === '?') {
                                    setFace(s, doubleSeq[shift + i]);
                                    changed = true;
                                }
                            });
                            break;
                        }
                    }
                }
            }
        });

        // 3. Deduce Edges
        let knownEdges = EDGE_SLOTS.map(slot => {
            const c1 = getFace(slot[0]);
            const c2 = getFace(slot[1]);
            if (c1 !== '?' && c2 !== '?') {
                return [c1, c2].sort().join('');
            }
            return null;
        }).filter(Boolean) as string[];

        EDGE_SLOTS.forEach(slot => {
            const c1 = getFace(slot[0]);
            const c2 = getFace(slot[1]);
            if ((c1 === '?' && c2 !== '?') || (c1 !== '?' && c2 === '?')) {
                const knownColor = c1 !== '?' ? c1 : c2;
                const unknownIdx = c1 === '?' ? 0 : 1;

                const possibleEdges = VALID_EDGES.filter(ve => ve.includes(knownColor!));
                const remainingPossibleEdges = possibleEdges.filter(pe => !knownEdges.includes(pe.split('').sort().join('')));

                if (remainingPossibleEdges.length === 1) {
                    const finalEdge = remainingPossibleEdges[0];
                    const missingColor = finalEdge.replace(knownColor!, '');
                    setFace(slot[unknownIdx], missingColor);
                    changed = true;
                    // Register immediately to help next edges in the same pass
                    knownEdges.push(finalEdge.split('').sort().join(''));
                }
            }
        });
    }

    // Determine the final updated state
    const finalState = { ...currentState };
    let someMissing = false;

    faceKeys.forEach(f => {
        const faceStr = faces[f].join('');
        // We replace even perfectly missing pieces with the guessed strings mostly '?'
        finalState[f] = faceStr;
        if (faceStr.includes('?')) {
            someMissing = true;
        }
    });

    return {
        updatedState: finalState,
        lastFace: someMissing ? null : faceKeys[5] // arbitrary if full
    };
}

interface UseGeminiLiveOptions {
    getCameraFrame?: () => string | null;
    puzzleType?: PuzzleType;
}

export function useGeminiLive(options?: UseGeminiLiveOptions) {
    const puzzleType = options?.puzzleType || '3x3';
    const INITIAL_STATE = puzzleType === '3x3' ? INITIAL_SCANNING_STATE_3X3 : puzzleType === '4x4' ? INITIAL_SCANNING_STATE_4X4 : INITIAL_SCANNING_STATE_5X5;

    const mediaStreamRef = useRef<MediaStream | null>(null);
    const processorRef = useRef<ScriptProcessorNode | null>(null);
    const [status, setStatus] = useState<"disconnected" | "connecting" | "connected" | "error">("disconnected");
    const [transcript, setTranscript] = useState<string>("");
    const [scanningState, setScanningState] = useState<ScanningState>(INITIAL_STATE);
    const [solution, setSolution] = useState<string | null>(null);
    const [solutionAlg, setSolutionAlg] = useState<string | null>(null);
    const [setupAlg, setSetupAlg] = useState<string | null>(null);
    const [solveError, setSolveError] = useState<string | null>(null);
    const [cubeState, setCubeState] = useState<string | null>(null);
    const [lastCapturedFace, setLastCapturedFace] = useState<keyof ScanningState | null>(null);
    const [solutionMoves, setSolutionMoves] = useState<string[]>([]);
    const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
    const [isAutoFollowActive, setIsAutoFollowActive] = useState<boolean>(false);
    const [hasStartedGuidedSolve, setHasStartedGuidedSolve] = useState<boolean>(false);
    const websocketRef = useRef<WebSocket | null>(null);
    const audioInputContextRef = useRef<AudioContext | null>(null);
    const audioOutputContextRef = useRef<AudioContext | null>(null);
    const nextStartTime = useRef<number>(0);
    const scanningStateRef = useRef<ScanningState>(INITIAL_STATE);
    const isSolvingRef = useRef<boolean>(false);
    const isScanningVisionRef = useRef<boolean>(false);
    const solutionMovesRef = useRef<string[]>([]);
    const currentStepIndexRef = useRef<number>(0);
    const isAutoFollowActiveRef = useRef<boolean>(false);
    const lastStepAdvanceTimeRef = useRef<number>(0);
    const lastTurnCheckTimeRef = useRef<number>(0);
    const lastModelAudioTimeRef = useRef<number>(0);
    const startGuidedSolveRef = useRef<() => Record<string, any>>(() => ({}));
    const advanceStepRef = useRef<(source?: 'ai' | 'user') => Record<string, any>>(() => ({}));
    const previousStepRef = useRef<(source?: 'ai' | 'user') => Record<string, any>>(() => ({}));
    const replayCurrentStepRef = useRef<() => Record<string, any>>(() => ({}));
    const getCameraFrameRef = useRef(options?.getCameraFrame);
    getCameraFrameRef.current = options?.getCameraFrame;

    const stopMic = useCallback(() => {
        if (mediaStreamRef.current) {
            mediaStreamRef.current.getTracks().forEach(track => track.stop());
            mediaStreamRef.current = null;
        }
        if (processorRef.current) {
            processorRef.current.disconnect();
            processorRef.current = null;
        }
    }, []);

    const startMic = useCallback(async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaStreamRef.current = stream;

            if (!audioInputContextRef.current) {
                audioInputContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
                    sampleRate: 16000,
                });
            }
            const ctx = audioInputContextRef.current;

            if (ctx.state === 'suspended') {
                await ctx.resume();
            }

            const source = ctx.createMediaStreamSource(stream);
            const processor = ctx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            source.connect(processor);
            processor.connect(ctx.destination);

            processor.onaudioprocess = (e) => {
                const float32Data = e.inputBuffer.getChannelData(0);
                const int16Data = float32ToInt16(float32Data);
                const base64Audio = arrayBufferToBase64(int16Data.buffer);

                if (websocketRef.current?.readyState === WebSocket.OPEN) {
                    websocketRef.current.send(JSON.stringify({
                        realtimeInput: {
                            audio: {
                                mimeType: "audio/pcm;rate=16000",
                                data: base64Audio
                            }
                        }
                    }));
                }
            };
        } catch (err) {
            console.error("Microphone error:", err);
            setStatus("error");
        }
    }, []);

    const connect = useCallback(() => {
        if (websocketRef.current || status === "connecting") return;
        if (!API_KEY) {
            console.error("No API Key found");
            return;
        }
        setStatus("connecting");
        setScanningState(INITIAL_STATE);
        scanningStateRef.current = INITIAL_STATE;
        setSolution(null);
        setSolutionAlg(null);
        setSetupAlg(null);
        setSolveError(null);
        setCubeState(null);
        setLastCapturedFace(null);
        isSolvingRef.current = false;

        const uri = `wss://${HOST}/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?key=${API_KEY}`;

        try {
            const ws = new WebSocket(uri);
            websocketRef.current = ws;

            ws.onopen = async () => {
                setStatus("connected");
                console.log("[Gemini] WebSocket Connected");

                // Send setup message
                const setupMessage: LiveOutgoingMessage = {
                    setup: {
                        model: MODEL,
                        generationConfig: {
                            responseModalities: ["audio"],
                            mediaResolution: "MEDIA_RESOLUTION_MEDIUM",
                            speechConfig: {
                                voiceConfig: { prebuiltVoiceConfig: { voiceName: "Aoede" } }
                            }
                        },
                        proactivity: {
                            proactiveAudio: true,
                            proactiveVideo: true
                        },
                        systemInstruction: {
                            parts: [{
                                text: `You are an expert Rubik's cube assistant observing the user's live camera feed to scan and solve a ${puzzleType} Rubik's cube automatically.
                                ALWAYS speak in English only. Never switch to another language.

                                CONTINUOUS HANDS-FREE WORKFLOW:
                                1. **Auto-Observation (No Manual Capture Button)**:
                                   - Continuously watch the live video stream as the user holds up and rotates the cube freely in ANY order.
                                   - If no cube face is clearly visible, the cube is mid-rotation, or the shown face is already captured, stay quiet and wait.
                                   - The moment you see a NEW (uncaptured) cube face held clearly and steadily toward the camera, IMMEDIATELY call 'scan_observed_face' with that face name!
                                   - Do NOT try to guess or list all 9/16/25 sticker colors yourself — calling 'scan_observed_face' automatically runs our high-precision sticker scanner on the live frame and fills in the exact colors for you.
                                   - Face identification:
                                     * Front = Red center
                                     * Right = Green center
                                     * Up = Yellow center
                                     * Down = White center (may have a small brand logo printed on the white center tile)
                                     * Left = Blue center
                                     * Back = Orange center
                                   - ${puzzleType === '4x4'
                                        ? 'For 4x4 (no fixed center), track the user\'s rotations from the first face shown (Front), or ask which face they are showing.'
                                        : 'Identify which face is shown by its center tile color.'}

                                2. **Voice Feedback & Orientation**:
                                   - After 'scan_observed_face' succeeds, briefly confirm by voice in English (e.g., "Got the Red face — 5 left, keep rotating!").
                                   - Remind the user if helpful to keep Yellow on top when showing Red/Green/Orange/Blue.
                                   - Once a face is recorded, it is LOCKED. Only pass force=true to 'scan_observed_face' if the user explicitly asks to re-scan that face.
                                   - Use 'update_face_cell' if the user asks to fix a single sticker by voice.

                                3. **Auto-Solving**:
                                   - Once all 6 faces are recorded, the app automatically solves the cube and returns the result. Let the user know the solution is ready on screen, remind them to hold Red in front and Yellow on top, and wait for them to say "ready" / "start" (or click Start) before beginning Guided Solve. Do NOT auto-play or advance steps until they are ready!

                                4. **Guided Solving Mode (Auto-Follow — Quiet Unless Wrong)**:
                                   - If the user says "I'm ready", "ready", or "start" after a solution is found -> call 'start_guided_solve' to begin Step 1.
                                   - Once Guided Solve has started, you will receive the ordered move list and the current step the user needs to perform.
                                   - Actively watch the live video feed (Front = Red, Up = Yellow) for the user turning the cube.
                                   - **FAST AUTO-ADVANCE RULE**:
                                     * Do NOT wait for the user to say "next"! The instant you see the user complete the current move — or when you receive a [TURN CHECK] after their hand finishes turning — IMMEDIATELY call 'advance_step'.
                                     * Keep tool calls silent: do NOT narrate "good" or "next is..." after calling 'advance_step'.
                                     * ONLY speak up if:
                                       (a) You clearly see the user make the WRONG move (wrong face or wrong direction) — briefly warn them and tell them how to undo/fix it (do NOT call 'advance_step').
                                       (b) The user speaks to you or asks a question.
                                       (c) The final move is completed (briefly congratulate them!).
                                   - **Voice Commands Fallback**:
                                     * If the user says "next", "done", or "okay" -> immediately call 'advance_step'.
                                     * If the user says "back", "previous", or "undo" -> immediately call 'previous_step'.
                                     * If the user says "repeat", "again", or "replay" -> immediately call 'replay_step'.
                                `
                            }]
                        },
                        tools: [{
                            functionDeclarations: [
                                {
                                    name: "start_guided_solve",
                                    description: "Starts step-by-step Guided Solve from Step 1. ONLY call this when the user explicitly says they are ready or asks to start.",
                                    parameters: { type: "object", properties: {}, required: [] }
                                },
                                {
                                    name: "advance_step",
                                    description: "Call this silently as soon as you see the user complete the current move correctly (or if they say 'next'/'done'). Animates the next move on the 3D cube and returns the next expected move. Stay quiet after calling this unless the cube is now solved.",
                                    parameters: { type: "object", properties: {}, required: [] }
                                },
                                {
                                    name: "previous_step",
                                    description: "Steps the 3D cube guide back one move (call if the user asks to go back or needs to redo the previous step).",
                                    parameters: { type: "object", properties: {}, required: [] }
                                },
                                {
                                    name: "replay_step",
                                    description: "Re-animates the current move on the 3D cube guide (call if the user asks to repeat or see the move again).",
                                    parameters: { type: "object", properties: {}, required: [] }
                                },
                                {
                                    name: "scan_observed_face",
                                    description: "Call this immediately whenever you see the user holding a clear, steady, uncaptured Rubik's cube face toward the camera. Automatically reads all exact sticker colors from the live frame and records the face.",
                                    parameters: {
                                        type: "object",
                                        properties: {
                                            face: {
                                                type: "string",
                                                enum: ["front", "right", "up", "down", "left", "back"],
                                                description: "The face currently shown to the camera (front=Red, right=Green, up=Yellow, down=White, left=Blue, back=Orange)."
                                            },
                                            force: {
                                                type: "boolean",
                                                description: "Set to true ONLY if the user explicitly asks to re-scan an already-locked face."
                                            }
                                        },
                                        required: ["face"]
                                    }
                                },
                                {
                                    name: "update_face_cell",
                                    description: "Updates a single cell on a specific face.",
                                    parameters: {
                                        type: "object",
                                        properties: {
                                            face: {
                                                type: "string",
                                                enum: ["front", "right", "up", "down", "left", "back"],
                                                description: "The face on which to update the cell."
                                            },
                                            index: {
                                                type: "number",
                                                description: `The 0-indexed position of the cell (0-${puzzleType === '3x3' ? 8 : puzzleType === '4x4' ? 15 : 24}).`
                                            },
                                            color: {
                                                type: "string",
                                                enum: ["green", "red", "white", "yellow", "orange", "blue"],
                                                description: "The new color name."
                                            }
                                        },
                                        required: ["face", "index", "color"]
                                    }
                                },
                                {
                                    name: "solve_cube",
                                    description: "Triggers the solver.",
                                    parameters: { type: "object", properties: {}, required: [] }
                                },
                                {
                                    name: "set_4x4_solution",
                                    description: "Sets the solving algorithm for a 4x4 cube.",
                                    parameters: {
                                        type: "object",
                                        properties: {
                                            algorithm: {
                                                type: "string",
                                                description: "The full solving algorithm in standard 4x4 notation."
                                            },
                                            explanation: {
                                                type: "string",
                                                description: "A brief breakdown of the steps."
                                            }
                                        },
                                        required: ["algorithm", "explanation"]
                                    }
                                },
                                {
                                    name: "set_5x5_solution",
                                    description: "Sets the solving algorithm for a 5x5 cube.",
                                    parameters: {
                                        type: "object",
                                        properties: {
                                            algorithm: {
                                                type: "string",
                                                description: "The full solving algorithm in standard 5x5 notation."
                                            },
                                            explanation: {
                                                type: "string",
                                                description: "A brief breakdown of the steps."
                                            }
                                        },
                                        required: ["algorithm", "explanation"]
                                    }
                                }
                            ]
                        }],
                        input_audio_transcription: {},
                        output_audio_transcription: {}
                    }
                };
                console.log("[Gemini] Sending setup message:", JSON.stringify(setupMessage));
                ws.send(JSON.stringify(setupMessage));

                const initialMessage: LiveOutgoingMessage = {
                    clientContent: {
                        turns: [{ role: "user", parts: [{ text: "Hello, I am ready. Start observing my cube as I show and rotate it to the camera." }] }],
                        turnComplete: true
                    }
                };
                console.log("[Gemini] Sending initial message:", JSON.stringify(initialMessage));
                ws.send(JSON.stringify(initialMessage));
                startMic();
            };

            ws.onmessage = async (event) => {
                let data: LiveIncomingMessage;
                try {
                    const text = event.data instanceof Blob ? await event.data.text() : event.data;
                    data = JSON.parse(text);
                    console.log("[Gemini] Server Message:", data);
                } catch (e) {
                    console.error("[Gemini] Message parsing failed:", e);
                    return;
                }

                if (data.serverContent?.modelTurn?.parts) {
                    for (const part of data.serverContent.modelTurn.parts) {
                        if (part.text) {
                            console.log("[Gemini] Received text:", part.text);
                            setTranscript(prev => prev + part.text);
                        }
                        if (part.inlineData?.mimeType.startsWith("audio/")) {
                            console.log("[Gemini] Received audio buffer");
                            lastModelAudioTimeRef.current = Date.now();
                            playAudioChunk(part.inlineData.data);
                        }
                    }
                }

                if (data.serverContent?.interrupted) {
                    nextStartTime.current = 0;
                }

                if (data.serverContent?.inputTranscription?.text) {
                    console.log("[Gemini] User said:", data.serverContent.inputTranscription.text);
                }

                const outputText = data.serverContent?.outputTranscription?.text || data.outputTranscription;
                if (outputText) {
                    console.log("[Gemini] Receiving transcript:", outputText);
                    setTranscript(prev => prev + outputText);
                }

                if (data.toolCall?.functionCalls) {
                    for (const call of data.toolCall.functionCalls) {
                        console.log("[Gemini] Tool Call:", call.name, call.args);
                        if (call.name === "solve_cube") {
                            const cs = scanningStateRef.current;
                            const missing = Object.entries(cs).filter(([_, v]) => !v || v.includes('?')).map(([k]) => k);
                            if (missing.length > 0) {
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { error: `Missing: ${missing.join(", ")}` }, id: call.id }] } }));
                                continue;
                            }
                            const fs = [cs.front, cs.right, cs.up, cs.down, cs.left, cs.back].join("");
                            setCubeState(fs);
                            if (puzzleType === '4x4') {
                                solve4x4Cube(scanningStateRef.current).then((moves) => {
                                    if (moves === "The cube is already solved!") {
                                        setSolution("The cube is already solved!");
                                        setSolutionAlg("");
                                        setSetupAlg("");
                                        if (websocketRef.current?.readyState === WebSocket.OPEN) {
                                            websocketRef.current.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { result: "The cube is already solved! No moves needed." }, id: call.id }] } }));
                                        }
                                        return;
                                    }
                                    setSolution("Solution ready: " + moves);
                                    setSolutionAlg(moves);
                                    setSetupAlg(`x2 y ${invertAlg(moves)}`.trim());
                                    if (websocketRef.current?.readyState === WebSocket.OPEN) {
                                        websocketRef.current.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { result: "Solved successfully! Tell the user to follow the 3D visualization." }, id: call.id }] } }));
                                    }
                                }).catch((e) => {
                                    setSolveError(e.message || "Failed to solve the 4x4 cube.");
                                    if (websocketRef.current?.readyState === WebSocket.OPEN) {
                                        websocketRef.current.send(JSON.stringify({
                                            toolResponse: {
                                                functionResponses: [{
                                                    name: call.name,
                                                    response: {
                                                        error: e.message,
                                                        hint: "Explain to the user that the cube state could not be solved because some stickers were likely misread during scanning. Advise them to click the preview grid to fix misplaced stickers or rescan that face."
                                                    },
                                                    id: call.id
                                                }]
                                            }
                                        }));
                                    }
                                });
                                continue;
                            }
                            if (puzzleType === '5x5') {
                                solve5x5Cube(scanningStateRef.current).then((moves) => {
                                    if (moves === "The cube is already solved!") {
                                        setSolution("The cube is already solved!");
                                        setSolutionAlg("");
                                        setSetupAlg("");
                                        if (websocketRef.current?.readyState === WebSocket.OPEN) {
                                            websocketRef.current.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { result: "The cube is already solved! No moves needed." }, id: call.id }] } }));
                                        }
                                        return;
                                    }
                                    setSolution("Solution ready: " + moves);
                                    setSolutionAlg(moves);
                                    setSetupAlg(`x2 y ${invertAlg(moves)}`.trim());
                                    if (websocketRef.current?.readyState === WebSocket.OPEN) {
                                        websocketRef.current.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { result: "Solved successfully! Tell the user to follow the 3D visualization." }, id: call.id }] } }));
                                    }
                                }).catch((e) => {
                                    setSolveError(e.message || "Failed to solve the 5x5 cube.");
                                    if (websocketRef.current?.readyState === WebSocket.OPEN) {
                                        websocketRef.current.send(JSON.stringify({
                                            toolResponse: {
                                                functionResponses: [{
                                                    name: call.name,
                                                    response: {
                                                        error: e.message,
                                                        hint: "Explain to the user that the cube state could not be solved because some stickers were likely misread during scanning (for example, blue stickers on the yellow face). Advise them to click the preview grid to fix misplaced stickers or rescan that face."
                                                    },
                                                    id: call.id
                                                }]
                                            }
                                        }));
                                    }
                                });
                                continue;
                            }
                            try {
                                const result = solveCube(fs);
                                setSolution(formatSolution(result));
                                setSolutionAlg(formatSolutionForTwisty(result));
                                setSetupAlg(`x2 y ${invertAlg(formatSolutionForTwisty(result))}`.trim());
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { result: formatSolution(result) }, id: call.id }] } }));
                            } catch (e) {
                                setSolveError((e as Error).message);
                                ws.send(JSON.stringify({
                                    toolResponse: {
                                        functionResponses: [{
                                            name: call.name,
                                            response: {
                                                error: (e as Error).message,
                                                hint: "Tell the user that some stickers appear misread and ask them to click and correct them in the preview."
                                            },
                                            id: call.id
                                        }]
                                    }
                                }));
                            }
                        } else if (call.name === "scan_observed_face") {
                            const { face, force } = call.args as { face: string, force?: boolean };
                            const hintFace = face.toLowerCase() as keyof ScanningState;
                            const validFaces: (keyof ScanningState)[] = ['front', 'right', 'up', 'down', 'left', 'back'];
                            const expected = puzzleType === '3x3' ? 9 : puzzleType === '4x4' ? 16 : 25;

                            if (!validFaces.includes(hintFace)) {
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { error: `Invalid face "${face}".` }, id: call.id }] } }));
                                continue;
                            }

                            const existingHint = scanningStateRef.current[hintFace];
                            const isHintLocked = !!existingHint && existingHint.length === expected && !existingHint.includes('?');
                            if (isHintLocked && !force) {
                                const capturedFaces = validFaces.filter(f => {
                                    const v = scanningStateRef.current[f];
                                    return !!v && v.length === expected && !v.includes('?');
                                });
                                const remainingFaces = validFaces.filter(f => !capturedFaces.includes(f));
                                ws.send(JSON.stringify({
                                    toolResponse: {
                                        functionResponses: [{
                                            name: call.name,
                                            response: {
                                                locked: true,
                                                message: `Face "${hintFace}" is already captured and locked. Only pass force=true if the user explicitly asked to re-scan it.`,
                                                capturedFaces,
                                                remainingFaces
                                            },
                                            id: call.id
                                        }]
                                    }
                                }));
                                continue;
                            }

                            if (isScanningVisionRef.current) {
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { busy: true, message: "A scan is already in progress, wait a second." }, id: call.id }] } }));
                                continue;
                            }

                            const img = getCameraFrameRef.current?.();
                            if (!img) {
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { error: "Camera frame unavailable." }, id: call.id }] } }));
                                continue;
                            }

                            isScanningVisionRef.current = true;
                            extractFaceColorsFromImage(img, hintFace, puzzleType).then((visionResult) => {
                                isScanningVisionRef.current = false;
                                if (websocketRef.current?.readyState !== WebSocket.OPEN) return;

                                if (!visionResult.isClear) {
                                    websocketRef.current.send(JSON.stringify({
                                        toolResponse: {
                                            functionResponses: [{
                                                name: call.name,
                                                response: {
                                                    success: false,
                                                    retry: true,
                                                    message: "The cube face was slightly blurry or angled. Ask the user to hold it steady for a moment."
                                                },
                                                id: call.id
                                            }]
                                        }
                                    }));
                                    return;
                                }

                                const faceKey: keyof ScanningState = puzzleType === '4x4' ? hintFace : visionResult.detectedFace;
                                const cmap: Record<string, string> = { "green": "g", "red": "r", "white": "w", "yellow": "y", "orange": "o", "blue": "b" };
                                const clean = visionResult.colors.map((c: string) => cmap[c.toLowerCase()]).join('');
                                if (clean.length !== expected || !/^[grwyob]+$/.test(clean)) {
                                    websocketRef.current.send(JSON.stringify({
                                        toolResponse: {
                                            functionResponses: [{
                                                name: call.name,
                                                response: { success: false, retry: true, message: "Could not read all stickers clearly. Try again." },
                                                id: call.id
                                            }]
                                        }
                                    }));
                                    return;
                                }

                                const existingActual = scanningStateRef.current[faceKey];
                                const isActualLocked = !!existingActual && existingActual.length === expected && !existingActual.includes('?');
                                if (isActualLocked && !force) {
                                    const capturedFaces = validFaces.filter(f => {
                                        const v = scanningStateRef.current[f];
                                        return !!v && v.length === expected && !v.includes('?');
                                    });
                                    const remainingFaces = validFaces.filter(f => !capturedFaces.includes(f));
                                    websocketRef.current.send(JSON.stringify({
                                        toolResponse: {
                                            functionResponses: [{
                                                name: call.name,
                                                response: {
                                                    locked: true,
                                                    face: faceKey,
                                                    message: `Face "${faceKey}" is already captured and locked.`,
                                                    capturedFaces,
                                                    remainingFaces
                                                },
                                                id: call.id
                                            }]
                                        }
                                    }));
                                    return;
                                }

                                const next = { ...scanningStateRef.current, [faceKey]: clean };
                                const { updatedState, lastFace } = deduceCubeState(next, puzzleType);
                                scanningStateRef.current = updatedState;
                                setScanningState(updatedState);
                                setSolveError(null);
                                setLastCapturedFace(faceKey);
                                setTimeout(() => {
                                    setLastCapturedFace(prev => (prev === faceKey ? null : prev));
                                }, 2000);
                                if (lastFace) console.log(`Deduced ${String(lastFace)}`);

                                const capturedFaces = validFaces.filter(f => {
                                    const v = updatedState[f];
                                    return !!v && v.length === expected && !v.includes('?');
                                });
                                const remainingFaces = validFaces.filter(f => !capturedFaces.includes(f));

                                if (remainingFaces.length === 0 && !isSolvingRef.current) {
                                    isSolvingRef.current = true;
                                    const fs = [updatedState.front, updatedState.right, updatedState.up, updatedState.down, updatedState.left, updatedState.back].join("");
                                    setCubeState(fs);

                                    if (puzzleType === '4x4') {
                                        websocketRef.current.send(JSON.stringify({
                                            toolResponse: {
                                                functionResponses: [{
                                                    name: call.name,
                                                    response: { success: true, face: faceKey, capturedFaces, remainingFaces: [], allFacesComplete: true, message: "All 6 faces captured! Auto-solving the 4x4 cube now." },
                                                    id: call.id
                                                }]
                                            }
                                        }));
                                        solve4x4Cube(updatedState).then((moves) => {
                                            isSolvingRef.current = false;
                                            if (moves === "The cube is already solved!") {
                                                setSolution("The cube is already solved!");
                                                setSolutionAlg("");
                                                setSetupAlg("");
                                                return;
                                            }
                                            setSolution("Solution ready: " + moves);
                                            setSolutionAlg(moves);
                                            setSetupAlg(`x2 y ${invertAlg(moves)}`.trim());
                                        }).catch((e) => {
                                            isSolvingRef.current = false;
                                            setSolveError(e.message || "Failed to solve the 4x4 cube.");
                                        });
                                    } else if (puzzleType === '5x5') {
                                        websocketRef.current.send(JSON.stringify({
                                            toolResponse: {
                                                functionResponses: [{
                                                    name: call.name,
                                                    response: { success: true, face: faceKey, capturedFaces, remainingFaces: [], allFacesComplete: true, message: "All 6 faces captured! Auto-solving the 5x5 cube now." },
                                                    id: call.id
                                                }]
                                            }
                                        }));
                                        solve5x5Cube(updatedState).then((moves) => {
                                            isSolvingRef.current = false;
                                            if (moves === "The cube is already solved!") {
                                                setSolution("The cube is already solved!");
                                                setSolutionAlg("");
                                                setSetupAlg("");
                                                return;
                                            }
                                            setSolution("Solution ready: " + moves);
                                            setSolutionAlg(moves);
                                            setSetupAlg(`x2 y ${invertAlg(moves)}`.trim());
                                        }).catch((e) => {
                                            isSolvingRef.current = false;
                                            setSolveError(e.message || "Failed to solve the 5x5 cube.");
                                        });
                                    } else {
                                        try {
                                            const result = solveCube(fs);
                                            const formatted = formatSolution(result);
                                            setSolution(formatted);
                                            setSolutionAlg(formatSolutionForTwisty(result));
                                            setSetupAlg(`x2 y ${invertAlg(formatSolutionForTwisty(result))}`.trim());
                                            isSolvingRef.current = false;
                                            websocketRef.current.send(JSON.stringify({
                                                toolResponse: {
                                                    functionResponses: [{
                                                        name: call.name,
                                                        response: {
                                                            success: true,
                                                            face: faceKey,
                                                            capturedFaces,
                                                            remainingFaces: [],
                                                            allFacesComplete: true,
                                                            solved: true,
                                                            solution: formatted,
                                                            message: "All 6 faces captured and cube solved! Tell the user the solution is ready on screen."
                                                        },
                                                        id: call.id
                                                    }]
                                                }
                                            }));
                                        } catch (e) {
                                            isSolvingRef.current = false;
                                            setSolveError((e as Error).message);
                                            websocketRef.current.send(JSON.stringify({
                                                toolResponse: {
                                                    functionResponses: [{
                                                        name: call.name,
                                                        response: {
                                                            success: true,
                                                            face: faceKey,
                                                            capturedFaces,
                                                            remainingFaces: [],
                                                            allFacesComplete: true,
                                                            solveError: (e as Error).message,
                                                            hint: "All 6 faces were recorded, but the cube state could not be solved because some stickers were likely misread. Tell the user they can click any sticker in the preview to fix it or ask to rescan a face."
                                                        },
                                                        id: call.id
                                                    }]
                                                }
                                            }));
                                        }
                                    }
                                } else {
                                    websocketRef.current.send(JSON.stringify({
                                        toolResponse: {
                                            functionResponses: [{
                                                name: call.name,
                                                response: {
                                                    success: true,
                                                    face: faceKey,
                                                    colors: visionResult.colors,
                                                    capturedFaces,
                                                    remainingFaces
                                                },
                                                id: call.id
                                            }]
                                        }
                                    }));
                                }
                            }).catch((err) => {
                                isScanningVisionRef.current = false;
                                console.error("[Vision] Scan error:", err);
                                if (websocketRef.current?.readyState === WebSocket.OPEN) {
                                    websocketRef.current.send(JSON.stringify({
                                        toolResponse: {
                                            functionResponses: [{
                                                name: call.name,
                                                response: { error: err?.message || "Vision scan failed, please try again." },
                                                id: call.id
                                            }]
                                        }
                                    }));
                                }
                            });
                        } else if (call.name === "capture_face_state") {
                            const { face, colors, force } = call.args as { face: string, colors: string[], force?: boolean };
                            const faceKey = face.toLowerCase() as keyof ScanningState;
                            const validFaces: (keyof ScanningState)[] = ['front', 'right', 'up', 'down', 'left', 'back'];
                            const expected = puzzleType === '3x3' ? 9 : puzzleType === '4x4' ? 16 : 25;

                            if (!validFaces.includes(faceKey)) {
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { error: `Invalid face "${face}".` }, id: call.id }] } }));
                                continue;
                            }
                            if (!Array.isArray(colors) || colors.length !== expected) {
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { error: `Expected ${expected} colors.` }, id: call.id }] } }));
                                continue;
                            }
                            const cmap: Record<string, string> = { "green": "g", "red": "r", "white": "w", "yellow": "y", "orange": "o", "blue": "b" };
                            const clean = colors.map((c: string) => cmap[c.toLowerCase()]).join('');
                            if (clean.length !== expected || !/^[grwyob]+$/.test(clean)) {
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { error: "Invalid colors." }, id: call.id }] } }));
                                continue;
                            }
                            if (puzzleType !== '4x4') {
                                const expectedCenters: Record<keyof ScanningState, string> = { front: 'r', right: 'g', up: 'y', down: 'w', left: 'b', back: 'o' };
                                const centerIdx = Math.floor(expected / 2);
                                if (clean[centerIdx] !== expectedCenters[faceKey]) {
                                    ws.send(JSON.stringify({
                                        toolResponse: {
                                            functionResponses: [{
                                                name: call.name,
                                                response: {
                                                    error: `Center sticker mismatch: "${faceKey}" must have center "${expectedCenters[faceKey]}", but got "${clean[centerIdx]}". Re-inspect the cube carefully.`
                                                },
                                                id: call.id
                                            }]
                                        }
                                    }));
                                    continue;
                                }
                            }

                            const existingFace = scanningStateRef.current[faceKey];
                            const isLocked = !!existingFace && existingFace.length === expected && !existingFace.includes('?');
                            if (isLocked && !force) {
                                const capturedFaces = validFaces.filter(f => {
                                    const v = scanningStateRef.current[f];
                                    return !!v && v.length === expected && !v.includes('?');
                                });
                                const remainingFaces = validFaces.filter(f => !capturedFaces.includes(f));
                                ws.send(JSON.stringify({
                                    toolResponse: {
                                        functionResponses: [{
                                            name: call.name,
                                            response: {
                                                locked: true,
                                                message: `Face "${faceKey}" is already captured and locked. Only pass force=true if the user explicitly asked to re-scan it.`,
                                                capturedFaces,
                                                remainingFaces
                                            },
                                            id: call.id
                                        }]
                                    }
                                }));
                                continue;
                            }

                            const next = { ...scanningStateRef.current, [faceKey]: clean };
                            const { updatedState, lastFace } = deduceCubeState(next, puzzleType);
                            scanningStateRef.current = updatedState;
                            setScanningState(updatedState);
                            setSolveError(null);
                            setLastCapturedFace(faceKey);
                            setTimeout(() => {
                                setLastCapturedFace(prev => (prev === faceKey ? null : prev));
                            }, 2000);
                            if (lastFace) console.log(`Deduced ${String(lastFace)}`);

                            const capturedFaces = validFaces.filter(f => {
                                const v = updatedState[f];
                                return !!v && v.length === expected && !v.includes('?');
                            });
                            const remainingFaces = validFaces.filter(f => !capturedFaces.includes(f));

                            if (remainingFaces.length === 0 && !isSolvingRef.current) {
                                isSolvingRef.current = true;
                                const fs = [updatedState.front, updatedState.right, updatedState.up, updatedState.down, updatedState.left, updatedState.back].join("");
                                setCubeState(fs);

                                if (puzzleType === '4x4') {
                                    ws.send(JSON.stringify({
                                        toolResponse: {
                                            functionResponses: [{
                                                name: call.name,
                                                response: { success: true, capturedFaces, remainingFaces: [], allFacesComplete: true, message: "All 6 faces captured! Auto-solving the 4x4 cube now." },
                                                id: call.id
                                            }]
                                        }
                                    }));
                                    solve4x4Cube(updatedState).then((moves) => {
                                        isSolvingRef.current = false;
                                        if (moves === "The cube is already solved!") {
                                            setSolution("The cube is already solved!");
                                            setSolutionAlg("");
                                            setSetupAlg("");
                                            return;
                                        }
                                        setSolution("Solution ready: " + moves);
                                        setSolutionAlg(moves);
                                        setSetupAlg(`x2 y ${invertAlg(moves)}`.trim());
                                    }).catch((e) => {
                                        isSolvingRef.current = false;
                                        setSolveError(e.message || "Failed to solve the 4x4 cube.");
                                    });
                                } else if (puzzleType === '5x5') {
                                    ws.send(JSON.stringify({
                                        toolResponse: {
                                            functionResponses: [{
                                                name: call.name,
                                                response: { success: true, capturedFaces, remainingFaces: [], allFacesComplete: true, message: "All 6 faces captured! Auto-solving the 5x5 cube now." },
                                                id: call.id
                                            }]
                                        }
                                    }));
                                    solve5x5Cube(updatedState).then((moves) => {
                                        isSolvingRef.current = false;
                                        if (moves === "The cube is already solved!") {
                                            setSolution("The cube is already solved!");
                                            setSolutionAlg("");
                                            setSetupAlg("");
                                            return;
                                        }
                                        setSolution("Solution ready: " + moves);
                                        setSolutionAlg(moves);
                                        setSetupAlg(`x2 y ${invertAlg(moves)}`.trim());
                                    }).catch((e) => {
                                        isSolvingRef.current = false;
                                        setSolveError(e.message || "Failed to solve the 5x5 cube.");
                                    });
                                } else {
                                    try {
                                        const result = solveCube(fs);
                                        const formatted = formatSolution(result);
                                        setSolution(formatted);
                                        setSolutionAlg(formatSolutionForTwisty(result));
                                        setSetupAlg(`x2 y ${invertAlg(formatSolutionForTwisty(result))}`.trim());
                                        isSolvingRef.current = false;
                                        ws.send(JSON.stringify({
                                            toolResponse: {
                                                functionResponses: [{
                                                    name: call.name,
                                                    response: {
                                                        success: true,
                                                        capturedFaces,
                                                        remainingFaces: [],
                                                        allFacesComplete: true,
                                                        solved: true,
                                                        solution: formatted,
                                                        message: "All 6 faces captured and cube solved! Tell the user the solution is ready on screen."
                                                    },
                                                    id: call.id
                                                }]
                                            }
                                        }));
                                    } catch (e) {
                                        isSolvingRef.current = false;
                                        setSolveError((e as Error).message);
                                        ws.send(JSON.stringify({
                                            toolResponse: {
                                                functionResponses: [{
                                                    name: call.name,
                                                    response: {
                                                        success: true,
                                                        capturedFaces,
                                                        remainingFaces: [],
                                                        allFacesComplete: true,
                                                        solveError: (e as Error).message,
                                                        hint: "All 6 faces were recorded, but the cube state could not be solved because some stickers were likely misread. Tell the user they can click any sticker in the preview to fix it or ask to rescan a face."
                                                    },
                                                    id: call.id
                                                }]
                                            }
                                        }));
                                    }
                                }
                            } else {
                                ws.send(JSON.stringify({
                                    toolResponse: {
                                        functionResponses: [{
                                            name: call.name,
                                            response: { success: true, capturedFaces, remainingFaces },
                                            id: call.id
                                        }]
                                    }
                                }));
                            }
                        } else if (call.name === "set_4x4_solution" || call.name === "set_5x5_solution") {
                            const { algorithm, explanation } = call.args as { algorithm: string, explanation: string };
                            setSolution(explanation);
                            setSolutionAlg(algorithm);
                            setSetupAlg(`x2 y ${invertAlg(algorithm)}`.trim());
                            ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { success: true }, id: call.id }] } }));
                        } else if (call.name === "update_face_cell") {
                            const { face, index, color } = call.args as { face: string, index: number, color: string };
                            const cmap: Record<string, string> = { "green": "g", "red": "r", "white": "w", "yellow": "y", "orange": "o", "blue": "b" };
                            const clean = cmap[color.toLowerCase()];
                            const max = puzzleType === '3x3' ? 8 : puzzleType === '4x4' ? 15 : 24;
                            if (!clean || index < 0 || index > max) {
                                ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { error: "Invalid params." }, id: call.id }] } }));
                                continue;
                            }
                            updateFaceColor(face.toLowerCase() as keyof ScanningState, index, clean);
                            ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: { success: true }, id: call.id }] } }));
                        } else if (call.name === "start_guided_solve" || call.name === "play_solution") {
                            const result = startGuidedSolveRef.current();
                            ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: result, id: call.id }] } }));
                        } else if (call.name === "advance_step") {
                            const result = advanceStepRef.current('ai');
                            ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: result, id: call.id }] } }));
                        } else if (call.name === "previous_step") {
                            const result = previousStepRef.current('ai');
                            ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: result, id: call.id }] } }));
                        } else if (call.name === "replay_step") {
                            const result = replayCurrentStepRef.current();
                            ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ name: call.name, response: result, id: call.id }] } }));
                        }
                    }
                }
            };

            ws.onerror = (err) => {
                console.error("[Gemini] WebSocket Error:", err);
                setStatus("error");
            };
            ws.onclose = (event) => {
                console.log(`[Gemini] WebSocket Closed. Code: ${event.code}, Reason: ${event.reason}`);
                setStatus("disconnected");
                stopMic();
            };
        } catch (e) {
            setStatus("error");
        }
    }, [status, startMic, stopMic, puzzleType, INITIAL_STATE]);

    const playAudioChunk = useCallback(async (base64Pcm: string) => {
        try {
            if (!audioOutputContextRef.current) {
                audioOutputContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
                console.log("Created AudioOutputContext");
            }
            const ctx = audioOutputContextRef.current;
            if (ctx.state === 'suspended') {
                console.log("Resuming AudioOutputContext");
                await ctx.resume();
            }
            const binary = atob(base64Pcm);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            const int16 = new Int16Array(bytes.buffer);
            const float32 = new Float32Array(int16.length);
            for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768.0;
            const buffer = ctx.createBuffer(1, float32.length, 24000);
            buffer.getChannelData(0).set(float32);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(ctx.destination);
            const now = ctx.currentTime;
            if (nextStartTime.current < now) nextStartTime.current = now;
            source.start(nextStartTime.current);
            nextStartTime.current += buffer.duration;
        } catch (e) { }
    }, []);

    const triggerResponse = useCallback(() => {
        if (websocketRef.current?.readyState === WebSocket.OPEN) {
            setTranscript("");
            websocketRef.current.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: "Provide instructions." }] }], turnComplete: true } }));
        }
    }, []);

    const disconnect = useCallback(() => {
        stopMic();
        websocketRef.current?.close();
        websocketRef.current = null;
        audioInputContextRef.current?.close();
        audioInputContextRef.current = null;
        audioOutputContextRef.current?.close();
        audioOutputContextRef.current = null;
        setStatus("disconnected");
        setScanningState(INITIAL_STATE);
        scanningStateRef.current = INITIAL_STATE;
        setSolution(null);
        setSolutionAlg(null);
        setSetupAlg(null);
        setSolveError(null);
        setCubeState(null);
        setLastCapturedFace(null);
        setSolutionMoves([]);
        solutionMovesRef.current = [];
        setCurrentStepIndex(0);
        currentStepIndexRef.current = 0;
        setIsAutoFollowActive(false);
        isAutoFollowActiveRef.current = false;
        setHasStartedGuidedSolve(false);
        isSolvingRef.current = false;
        nextStartTime.current = 0;
    }, [stopMic, INITIAL_STATE]);

    const sendVideoFrame = useCallback((base64: string) => {
        if (websocketRef.current?.readyState === WebSocket.OPEN) {
            websocketRef.current.send(JSON.stringify({
                realtimeInput: {
                    video: {
                        mimeType: "image/jpeg",
                        data: base64
                    }
                }
            }));
        }
    }, []);

    const endTurn = () => {
        websocketRef.current?.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: "Can you see it?" }] }], turnComplete: true } }));
    };

    useEffect(() => {
        return () => {
            websocketRef.current?.close();
            audioInputContextRef.current?.close();
            audioOutputContextRef.current?.close();
        };
    }, []);

    const testSolve = useCallback((state: string) => {
        setSolveError(null);
        setCubeState(state);

        if (puzzleType === '4x4') {
            let workingState = scanningStateRef.current;

            // Auto-parse 96-digit numeric strings used for quick testing
            if (state && state.length === 96 && /^[0-5]+$/.test(state)) {
                const digitToChar: Record<string, string> = { '0': 'g', '1': 'w', '2': 'r', '3': 'y', '4': 'b', '5': 'o' };
                const chars = state.split('').map(d => digitToChar[d]).join('');
                workingState = {
                    left: chars.slice(0, 16),
                    up: chars.slice(16, 32),
                    front: chars.slice(32, 48),
                    down: chars.slice(48, 64),
                    right: chars.slice(64, 80),
                    back: chars.slice(80, 96),
                };
                scanningStateRef.current = workingState;
                setScanningState(workingState);
            }

            solve4x4Cube(workingState).then((moves) => {
                if (moves === "The cube is already solved!") {
                    setSolution("The cube is already solved!");
                    setSolutionAlg("");
                    setSetupAlg("");
                    return;
                }
                setSolution("Solution Found!\n" + moves);
                setSolutionAlg(moves);
                setSetupAlg(`x2 y ${invertAlg(moves)}`.trim());
            }).catch(e => {
                setSolveError(e.message || "Unknown error");
            });
        } else if (puzzleType === '5x5') {
            let workingState = scanningStateRef.current;

            // Auto-parse 150-digit numeric strings used for quick testing
            if (state && state.length === 150 && /^[0-5]+$/.test(state)) {
                const digitToChar: Record<string, string> = { '0': 'g', '1': 'w', '2': 'r', '3': 'y', '4': 'b', '5': 'o' };
                const chars = state.split('').map(d => digitToChar[d]).join('');
                workingState = {
                    left: chars.slice(0, 25),
                    up: chars.slice(25, 50),
                    front: chars.slice(50, 75),
                    down: chars.slice(75, 100),
                    right: chars.slice(100, 125),
                    back: chars.slice(125, 150),
                };
                scanningStateRef.current = workingState;
                setScanningState(workingState);
            }

            solve5x5Cube(workingState).then((moves) => {
                if (moves === "The cube is already solved!") {
                    setSolution("The cube is already solved!");
                    setSolutionAlg("");
                    setSetupAlg("");
                    return;
                }
                setSolution("Solution Found!\n" + moves);
                setSolutionAlg(moves);
                setSetupAlg(`x2 y ${invertAlg(moves)}`.trim());
            }).catch(e => {
                setSolveError(e.message || "Unknown error");
            });
        } else {
            try {
                const result = solveCube(state);
                setSolution("Solution Found!\n" + formatSolution(result));
                setSolutionAlg(formatSolutionForTwisty(result));
                setSetupAlg(`x2 y ${invertAlg(formatSolutionForTwisty(result))}`.trim());
            } catch (error: any) {
                setSolveError("Unsolvable State. Please click on the stickers above to correct any misread colors.");
            }
        }
    }, [puzzleType]);

    const updateFaceColor = useCallback((face: keyof ScanningState, index: number, color: string) => {
        setCubeState(null);
        setSolution(null);
        setSolutionAlg(null);
        setSetupAlg(null);
        setSolveError(null);
        setScanningState(prev => {
            const cur = prev[face] || "?".repeat(puzzleType === '3x3' ? 9 : puzzleType === '4x4' ? 16 : 25);
            const arr = cur.split('');
            arr[index] = color;
            const updated = arr.join('');
            const next = { ...scanningStateRef.current, [face]: updated };
            const { updatedState } = deduceCubeState(next, puzzleType);
            scanningStateRef.current = updatedState;
            return updatedState;
        });
    }, [puzzleType]);

    const rotateFace = useCallback((face: keyof ScanningState) => {
        const size = puzzleType === '3x3' ? 3 : puzzleType === '4x4' ? 4 : 5;
        const cur = scanningStateRef.current[face];
        if (!cur || cur.length !== size * size) return;

        setCubeState(null);
        setSolution(null);
        setSolutionAlg(null);
        setSetupAlg(null);
        setSolveError(null);

        const rotated = rotateFaceStringCW(cur, size);
        const next = { ...scanningStateRef.current, [face]: rotated };
        const { updatedState } = deduceCubeState(next, puzzleType);
        scanningStateRef.current = updatedState;
        setScanningState(updatedState);
    }, [puzzleType]);

    const forceSolve = useCallback(() => {
        const cs = scanningStateRef.current;
        const missing = Object.entries(cs).filter(([_, v]) => !v || v.includes('?')).map(([k]) => k);
        if (missing.length === 0) {
            const fs = [cs.front, cs.right, cs.up, cs.down, cs.left, cs.back].join("");
            testSolve(fs);
        }
    }, [testSolve]);

    const forceScanFace = useCallback(async (face: string, img: string) => {
        const faceKey = face.toLowerCase() as keyof ScanningState;
        const expected = puzzleType === '3x3' ? 9 : puzzleType === '4x4' ? 16 : 25;
        setTranscript(`Scanning ${faceKey}...`);
        try {
            const visionResult = await extractFaceColorsFromImage(img, faceKey, puzzleType);
            const cmap: Record<string, string> = { "green": "g", "red": "r", "white": "w", "yellow": "y", "orange": "o", "blue": "b" };
            const clean = visionResult.colors.map((c: string) => cmap[c.toLowerCase()]).join('');
            if (clean.length === expected && /^[grwyob]+$/.test(clean)) {
                const next = { ...scanningStateRef.current, [faceKey]: clean };
                const { updatedState } = deduceCubeState(next, puzzleType);
                scanningStateRef.current = updatedState;
                setScanningState(updatedState);
                setSolveError(null);
                setLastCapturedFace(faceKey);
                setTimeout(() => {
                    setLastCapturedFace(prev => (prev === faceKey ? null : prev));
                }, 2000);
            }
        } catch (err) {
            console.error("[Vision] Manual rescan error:", err);
        }
    }, [puzzleType]);

    const notifyGeminiStepContext = useCallback((stepIdx: number, moves: string[], reason: 'start' | 'manual_sync' | 'resume') => {
        if (websocketRef.current?.readyState !== WebSocket.OPEN || moves.length === 0) return;
        if (stepIdx >= moves.length) return;
        const move = moves[stepIdx];
        const desc = describeMove(move);
        const header = reason === 'start'
            ? `GUIDED SOLVE STARTED (${moves.length} total moves: ${moves.join(' ')}).`
            : reason === 'resume'
                ? `GUIDED SOLVE RESUMED.`
                : `USER MANUALLY CHANGED STEP.`;

        websocketRef.current.send(JSON.stringify({
            clientContent: {
                turns: [{
                    role: "user",
                    parts: [{
                        text: `${header}
Current target step is Step ${stepIdx + 1}/${moves.length}: ${desc}.
Watch the live camera as I perform this move (Front = Red, Up = Yellow).
QUIET MODE: Stay completely silent when I perform the move correctly — just call 'advance_step' silently! ONLY speak if you clearly see me make the WRONG move, or if I speak to you.`
                    }]
                }],
                turnComplete: reason === 'start'
            }
        }));
    }, []);

    const advanceStep = useCallback((source: 'ai' | 'user' = 'user'): Record<string, any> => {
        const moves = solutionMovesRef.current;
        if (moves.length === 0) {
            return { error: "No active solution." };
        }
        if (source === 'ai') {
            if (!isAutoFollowActiveRef.current) {
                return { paused: true, message: "Auto-Follow is currently paused by the user. Do not advance." };
            }
            const now = Date.now();
            if (now - lastStepAdvanceTimeRef.current < 700) {
                return { debounced: true, message: "Step just advanced; wait for the user to perform the new move." };
            }
        }

        const cur = currentStepIndexRef.current;
        if (cur >= moves.length) {
            return { completed: true, message: "The cube is already completely solved!" };
        }

        const nextIdx = cur + 1;
        currentStepIndexRef.current = nextIdx;
        setCurrentStepIndex(nextIdx);
        lastStepAdvanceTimeRef.current = Date.now();

        if (nextIdx >= moves.length) {
            isAutoFollowActiveRef.current = false;
            setIsAutoFollowActive(false);
            return {
                success: true,
                completed: true,
                message: "All steps completed! The cube is solved! Congratulate the user briefly."
            };
        }

        void animateTwistyMove(nextIdx);
        if (source === 'user' && isAutoFollowActiveRef.current) {
            notifyGeminiStepContext(nextIdx, moves, 'manual_sync');
        }

        return {
            success: true,
            completed: false,
            stepNumber: nextIdx + 1,
            totalSteps: moves.length,
            currentMove: moves[nextIdx],
            moveDescription: describeMove(moves[nextIdx]),
            instruction: "QUIET MODE: Do not speak. Watch for the user to perform this move, then call advance_step silently. Only speak if they make a wrong move."
        };
    }, [notifyGeminiStepContext]);

    const previousStep = useCallback((source: 'ai' | 'user' = 'user'): Record<string, any> => {
        const moves = solutionMovesRef.current;
        if (moves.length === 0) {
            return { error: "No active solution." };
        }
        const cur = currentStepIndexRef.current;
        const prevIdx = Math.max(0, cur - 1);
        currentStepIndexRef.current = prevIdx;
        setCurrentStepIndex(prevIdx);
        lastStepAdvanceTimeRef.current = Date.now();

        void animateTwistyMove(prevIdx);
        if (source === 'user' && isAutoFollowActiveRef.current) {
            notifyGeminiStepContext(prevIdx, moves, 'manual_sync');
        }

        return {
            success: true,
            stepNumber: prevIdx + 1,
            totalSteps: moves.length,
            currentMove: moves[prevIdx],
            moveDescription: describeMove(moves[prevIdx]),
            instruction: "Stepped back. Watch for the user to perform this move, then call advance_step silently."
        };
    }, [notifyGeminiStepContext]);

    const replayCurrentStep = useCallback((): Record<string, any> => {
        const moves = solutionMovesRef.current;
        if (moves.length === 0) {
            return { error: "No active solution." };
        }
        const cur = Math.min(currentStepIndexRef.current, moves.length - 1);
        void animateTwistyMove(cur);
        return {
            success: true,
            stepNumber: cur + 1,
            totalSteps: moves.length,
            currentMove: moves[cur],
            moveDescription: describeMove(moves[cur])
        };
    }, []);

    const toggleAutoFollow = useCallback(() => {
        const next = !isAutoFollowActiveRef.current;
        isAutoFollowActiveRef.current = next;
        setIsAutoFollowActive(next);
        if (next && solutionMovesRef.current.length > 0 && currentStepIndexRef.current < solutionMovesRef.current.length) {
            notifyGeminiStepContext(currentStepIndexRef.current, solutionMovesRef.current, 'resume');
        }
    }, [notifyGeminiStepContext]);

    const notifyTurnSettled = useCallback(() => {
        if (websocketRef.current?.readyState !== WebSocket.OPEN) return;
        if (!isAutoFollowActiveRef.current) return;
        const moves = solutionMovesRef.current;
        const idx = currentStepIndexRef.current;
        if (moves.length === 0 || idx >= moves.length) return;

        const now = Date.now();
        // Avoid double-triggering right after a step advance, another check, or while Gemini is speaking a warning
        if (now - lastStepAdvanceTimeRef.current < 700) return;
        if (now - lastTurnCheckTimeRef.current < 1100) return;
        if (now - lastModelAudioTimeRef.current < 1200) return;

        lastTurnCheckTimeRef.current = now;
        const move = moves[idx];
        const desc = describeMove(move);
        console.log(`[GuidedSolve] Turn settled — asking Gemini to verify Step ${idx + 1}/${moves.length} (${move})`);

        websocketRef.current.send(JSON.stringify({
            clientContent: {
                turns: [{
                    role: "user",
                    parts: [{
                        text: `[TURN CHECK] I just finished moving the cube. Current target: Step ${idx + 1}/${moves.length}: ${desc}. If I completed this move, immediately call advance_step without speaking. If I turned the WRONG face or direction, briefly warn me. If I only adjusted my grip without turning a layer, stay silent.`
                    }]
                }],
                turnComplete: true
            }
        }));
    }, []);

    const startGuidedSolve = useCallback((): Record<string, any> => {
        const moves = solutionMovesRef.current;
        if (moves.length === 0) {
            return { error: "No solution available yet." };
        }
        currentStepIndexRef.current = 0;
        setCurrentStepIndex(0);
        setHasStartedGuidedSolve(true);
        isAutoFollowActiveRef.current = true;
        setIsAutoFollowActive(true);
        // Short grace period so clicking Start / positioning hands doesn't trigger an immediate turn check
        lastStepAdvanceTimeRef.current = Date.now() + 800;

        void animateTwistyMove(0);
        notifyGeminiStepContext(0, moves, 'start');

        return {
            success: true,
            stepNumber: 1,
            totalSteps: moves.length,
            currentMove: moves[0],
            moveDescription: describeMove(moves[0]),
            instruction: "Guided solve started! Stay quiet unless the user makes a wrong move. Watch for them to perform Step 1, then call advance_step silently."
        };
    }, [notifyGeminiStepContext]);

    startGuidedSolveRef.current = startGuidedSolve;
    advanceStepRef.current = advanceStep;
    previousStepRef.current = previousStep;
    replayCurrentStepRef.current = replayCurrentStep;

    // Prepare moves when a solution algorithm becomes ready, but wait for the user to click Start or say "ready"
    useEffect(() => {
        if (!solutionAlg || !solutionAlg.trim()) {
            solutionMovesRef.current = [];
            setSolutionMoves([]);
            currentStepIndexRef.current = 0;
            setCurrentStepIndex(0);
            isAutoFollowActiveRef.current = false;
            setIsAutoFollowActive(false);
            setHasStartedGuidedSolve(false);
            return;
        }

        const moves = solutionAlg.trim().split(/\s+/).filter(Boolean);
        solutionMovesRef.current = moves;
        setSolutionMoves(moves);
        currentStepIndexRef.current = 0;
        setCurrentStepIndex(0);
        isAutoFollowActiveRef.current = false;
        setIsAutoFollowActive(false);
        setHasStartedGuidedSolve(false);
    }, [solutionAlg]);

    return {
        connect,
        disconnect,
        status,
        transcript,
        sendVideoFrame,
        startMic,
        endTurn,
        triggerResponse,
        scanningState,
        lastCapturedFace,
        solution,
        solutionAlg,
        setupAlg,
        solveError,
        cubeState,
        testSolve,
        updateFaceColor,
        rotateFace,
        forceSolve,
        forceScanFace,
        solutionMoves,
        currentStepIndex,
        isAutoFollowActive,
        hasStartedGuidedSolve,
        startGuidedSolve,
        advanceStep,
        previousStep,
        replayCurrentStep,
        toggleAutoFollow,
        notifyTurnSettled,
    };
}

function float32ToInt16(buffer: Float32Array) {
    let l = buffer.length;
    const buf = new Int16Array(l);
    while (l--) buf[l] = Math.max(-1, Math.min(1, buffer[l])) * 0x7FFF;
    return buf;
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return window.btoa(binary);
}
