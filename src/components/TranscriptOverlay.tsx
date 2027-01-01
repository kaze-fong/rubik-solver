import ReactMarkdown from 'react-markdown';

type TranscriptOverlayProps = {
    transcript: string;
};

export default function TranscriptOverlay({ transcript }: TranscriptOverlayProps) {
    if (!transcript) return null;

    return (
        <div className="absolute bottom-12 left-0 right-0 z-40 pointer-events-none px-6">
            <div className="max-w-3xl mx-auto flex flex-col items-center gap-3">
                <div className="bg-black/60 backdrop-blur-3xl rounded-2xl px-8 py-5 border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.5)] pointer-events-auto">
                    <div className="prose prose-invert prose-sm max-w-none text-center">
                        <span className="text-lg md:text-xl font-medium leading-relaxed tracking-tight text-white/95">
                            <ReactMarkdown components={{ p: ({ children }) => <>{children}</> }}>
                                {transcript.length > 150 ? "..." + transcript.slice(-150) : transcript}
                            </ReactMarkdown>
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-3 px-4 py-1.5 bg-blue-600/10 backdrop-blur-md rounded-full border border-blue-500/20">
                    <div className="flex gap-1">
                        <div className="w-1 h-2 bg-blue-500 rounded-full animate-bounce [animation-delay:-0.3s]" />
                        <div className="w-1 h-2 bg-blue-500 rounded-full animate-bounce [animation-delay:-0.15s]" />
                        <div className="w-1 h-2 bg-blue-500 rounded-full animate-bounce" />
                    </div>
                    <span className="text-[9px] text-blue-400 font-bold uppercase tracking-[0.2em]">
                        Live Assistant
                    </span>
                </div>
            </div>
        </div>
    );
}
