import type { PuzzleType, ScanningState } from '../types';

const API_KEY = import.meta.env.VITE_GEMINI_API_KEY;
const VISION_MODEL = import.meta.env.VITE_GEMINI_VISION_MODEL || 'gemini-2.5-flash';

export interface VisionScanResult {
    detectedFace: keyof ScanningState;
    isClear: boolean;
    colors: string[];
}

export async function extractFaceColorsFromImage(
    base64Image: string,
    hintFace: keyof ScanningState,
    puzzleType: PuzzleType
): Promise<VisionScanResult> {
    if (!API_KEY) {
        throw new Error('Missing VITE_GEMINI_API_KEY');
    }

    const size = puzzleType === '3x3' ? 3 : puzzleType === '4x4' ? 4 : 5;
    const expected = size * size;

    const prompt = `You are a precision Rubik's cube sticker color reader.
Inspect the ${puzzleType} Rubik's cube face shown in this image.

RULES:
1. First check if a full ${size}x${size} face is clearly visible, front-facing, and not motion-blurred. If not, set isClear=false.
2. Read every sticker strictly row-by-row from top-left to bottom-right (${size} rows x ${size} columns = ${expected} colors total).
3. NEVER invent or assume a scrambled pattern! A face may be mostly or completely ONE solid color (e.g., 8 red + 1 blue, or all 9 identical). Report ONLY the exact plastic tile color you visually see in each grid cell.
4. Allowed color names ONLY: "green", "red", "white", "yellow", "orange", "blue".
5. Color distinction tips:
   - White center tiles often have a small printed brand logo (e.g. a blue/black cube logo in the middle) — that tile is STILL "white"!
   - Red is deep crimson/cherry red; Orange is bright carrot/tangerine orange.
   - White is pure white/light grey; Yellow is bright lemon/neon yellow.
   - Ignore fingers, background, glare, and side faces angled away from the camera.
6. Set detectedFace based on the center sticker color:
   - red center -> "front"
   - green center -> "right"
   - yellow center -> "up"
   - white center -> "down"
   - blue center -> "left"
   - orange center -> "back"
   ${puzzleType === '4x4' ? `For 4x4 (no fixed center), set detectedFace to "${hintFace}".` : ''}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${VISION_MODEL}:generateContent?key=${API_KEY}`;

    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [
                {
                    role: 'user',
                    parts: [
                        { inlineData: { mimeType: 'image/jpeg', data: base64Image } },
                        { text: prompt }
                    ]
                }
            ],
            generationConfig: {
                temperature: 0,
                responseMimeType: 'application/json',
                responseSchema: {
                    type: 'OBJECT',
                    properties: {
                        detectedFace: {
                            type: 'STRING',
                            enum: ['front', 'right', 'up', 'down', 'left', 'back']
                        },
                        isClear: {
                            type: 'BOOLEAN'
                        },
                        colors: {
                            type: 'ARRAY',
                            items: {
                                type: 'STRING',
                                enum: ['green', 'red', 'white', 'yellow', 'orange', 'blue']
                            }
                        }
                    },
                    required: ['detectedFace', 'isClear', 'colors']
                }
            }
        })
    });

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Vision API error (${response.status}): ${errText}`);
    }

    const json = await response.json();
    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
        throw new Error('Vision API returned empty response');
    }

    const parsed = JSON.parse(rawText) as VisionScanResult;
    console.log('[Vision] Extracted face:', parsed);
    return parsed;
}
