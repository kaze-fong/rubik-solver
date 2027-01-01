// Gemini Live API Types

export interface LiveOutgoingMessage {
    setup?: {
        model: string;
        generationConfig?: {
            responseModalities?: string[];
            mediaResolution?: "MEDIA_RESOLUTION_LOW" | "MEDIA_RESOLUTION_MEDIUM" | "MEDIA_RESOLUTION_HIGH";
            thinkingConfig?: {
                thinkingLevel?: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
            };
            speechConfig?: {
                voiceConfig?: {
                    prebuiltVoiceConfig?: {
                        voiceName: string;
                    };
                };
            };
        };
        proactivity?: {
            proactiveAudio?: boolean;
            proactiveVideo?: boolean;
        };
        inputRealtimeConfig?: {
            automaticActivityDetection?: {
                minVadDuration?: string;
            };
        };
        systemInstruction?: {
            parts: Array<{ text: string }>;
        };
        tools?: Array<{
            functionDeclarations: Array<{
                name: string;
                description: string;
                behavior?: "BLOCKING" | "NON_BLOCKING";
                parameters: {
                    type: string;
                    properties: Record<string, any>;
                    required: string[];
                };
            }>;
        }>;
        input_audio_transcription?: {};
        output_audio_transcription?: {};
    };
    clientContent?: {
        turns: Array<{
            role: string;
            parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
        }>;
        turnComplete?: boolean;
        interrupted?: boolean;
        inputTranscription?: {
            text?: string;
        };
        outputTranscription?: {
            text?: string;
        };
    };
    realtimeInput?: {
        audio?: {
            mimeType: string;
            data: string;
        };
        video?: {
            mimeType: string;
            data: string;
        };
        text?: string;
    };
    toolResponse?: {
        functionResponses: Array<{
            name: string;
            response: Record<string, any>;
            id: string;
        }>;
    };
}

export interface LiveIncomingMessage {
    setupComplete?: boolean;
    serverContent?: {
        modelTurn?: {
            parts: Array<{
                text?: string;
                inlineData?: {
                    mimeType: string;
                    data: string;
                };
            }>;
        };
        turnComplete?: boolean;
        interrupted?: boolean;
        inputTranscription?: {
            text?: string;
        };
        outputTranscription?: {
            text?: string;
        };
    };
    toolCall?: {
        functionCalls: Array<{
            name: string;
            args: Record<string, any>;
            id: string;
        }>;
    };
    toolCallCancellation?: {
        ids: string[];
    };
    outputTranscription?: string;
}

export type PuzzleType = '3x3' | '4x4' | '5x5';

export interface ScanningState {
    front: string | null;
    right: string | null;
    up: string | null;
    down: string | null;
    left: string | null;
    back: string | null;
}
