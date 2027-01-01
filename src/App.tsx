import { useCallback, useEffect, useRef, useState } from 'react';
import LiveCamera, { type LiveCameraRef } from './components/LiveCamera';
import ControlPanel from './components/ControlPanel';
import TranscriptOverlay from './components/TranscriptOverlay';
import ScanningProgress from './components/ScanningProgress';
import SolutionDisplay from './components/SolutionDisplay';
import { useGeminiLive } from './hooks/useGeminiLive';
import { Sparkles } from 'lucide-react';
import CubeVisualizer from './components/CubeVisualizer';

import type { PuzzleType } from './types';

function App() {
  const cameraRef = useRef<LiveCameraRef>(null);
  const [puzzleType, setPuzzleType] = useState<PuzzleType>('3x3');

  const handleGetCameraFrame = useCallback(() => {
    return cameraRef.current?.captureCroppedFrame() ?? null;
  }, []);

  const {
    connect,
    disconnect,
    status,
    transcript,
    sendVideoFrame,
    scanningState,
    lastCapturedFace,
    solution,
    solutionAlg,
    setupAlg,
    solveError,
    cubeState: rawCubeState,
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
  } = useGeminiLive({
    getCameraFrame: handleGetCameraFrame,
    puzzleType
  });



  const cubeState = rawCubeState;

  useEffect(() => {
    if (transcript) console.log("[App] Transcript updated:", transcript);
  }, [transcript]);


  const handleFrame = useCallback((base64: string) => {
    sendVideoFrame(base64);
  }, [sendVideoFrame]);

  const handleForceScan = useCallback((faceId: string) => {
    const croppedImage = cameraRef.current?.captureCroppedFrame();
    if (croppedImage) {
      forceScanFace(faceId, croppedImage);
    }
  }, [forceScanFace]);

  const toggleConnection = () => {
    if (status === "connected" || status === "connecting") {
      disconnect();
    } else {
      console.log("App: Triggering connect()");
      connect();
    }
  };

  return (
    <div className="relative w-full h-screen bg-black overflow-hidden select-none">
      {/* Camera Feed */}
      <LiveCamera
        ref={cameraRef}
        onFrame={handleFrame}
        active={status === "connected" && (!solution || isAutoFollowActive)}
        mode={solution ? 'guiding' : 'scanning'}
        puzzleType={puzzleType}
        onTurnSettled={notifyTurnSettled}
      />

      {!solution && (
        <div className="absolute top-24 left-6 flex flex-col gap-4 z-20 pointer-events-none">
          <div className="pointer-events-auto animate-in fade-in slide-in-from-left-4 duration-500">
            <ScanningProgress
              scanningState={scanningState}
              lastCapturedFace={lastCapturedFace}
              active={status === "connected"}
              onForceScan={handleForceScan}
              puzzleType={puzzleType}
            />
          </div>

          {(cubeState || status === "connected") && (
            <div className="pointer-events-auto animate-in fade-in slide-in-from-left-4 duration-500">
              <CubeVisualizer
                state={cubeState}
                scanningState={scanningState}
                onFaceColorChange={updateFaceColor}
                onRotateFace={rotateFace}
                puzzleType={puzzleType}
              />

              {!cubeState && Object.values(scanningState).filter(val => val && val.length === (puzzleType === '3x3' ? 9 : puzzleType === '4x4' ? 16 : 25) && !val.includes('?')).length === 6 && (
                <button
                  onClick={forceSolve}
                  className="w-full mt-4 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl transition-colors shadow-lg shadow-red-500/20 border border-red-500 uppercase tracking-widest text-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Solve
                </button>
              )}

              {solveError && (
                <div className="mt-4 p-3 bg-red-500/20 border border-red-500/50 rounded-xl">
                  <p className="text-xs text-red-200 font-bold tracking-wide uppercase mb-1">Unsolvable State</p>
                  <p className="text-[10px] text-red-300/80 leading-relaxed">{solveError}</p>
                  <p className="text-[10px] text-red-300/80 leading-relaxed mt-2 italic">A Rubik's cube with these exact colors is impossible. Please click on the stickers above to correct any misread colors.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <SolutionDisplay
        solution={solution}
        solutionAlg={solutionAlg}
        setupAlg={setupAlg}
        puzzleType={puzzleType}
        onReset={disconnect}
        solutionMoves={solutionMoves}
        currentStepIndex={currentStepIndex}
        isAutoFollowActive={isAutoFollowActive}
        hasStartedGuidedSolve={hasStartedGuidedSolve}
        isLiveConnected={status === "connected"}
        onStartGuidedSolve={startGuidedSolve}
        onAdvanceStep={() => advanceStep('user')}
        onPreviousStep={() => previousStep('user')}
        onReplayStep={replayCurrentStep}
        onToggleAutoFollow={toggleAutoFollow}
      />

      {/* Header Overlay */}
      <div className="absolute top-0 left-0 right-0 p-6 flex justify-between items-start z-10 pointer-events-none">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-600 rounded-lg shadow-[0_0_15px_rgba(37,99,235,0.4)] pointer-events-auto">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-bold text-white tracking-tight pointer-events-auto">
              CUBE <span className="text-blue-500">SOLVER</span>
            </h1>
          </div>
          <p className="text-[10px] text-white/40 uppercase tracking-[0.2em] font-medium ml-12">
            AI Powered Assistant
          </p>
        </div>

        <div className="px-4 py-2 bg-black/40 backdrop-blur-xl rounded-2xl border border-white/10 flex items-center gap-3 shadow-2xl pointer-events-auto transition-all duration-300">
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ring-4 ${status === 'connected' ? 'bg-green-500 ring-green-500/20 shadow-[0_0_10px_rgba(34,197,94,0.8)]' :
              status === 'connecting' ? 'bg-yellow-500 ring-yellow-500/20 animate-pulse' :
                status === 'error' ? 'bg-red-500 ring-red-500/20' :
                  'bg-white/20 ring-white/5'
              }`} />
            <span className="text-[10px] font-bold text-white/80 uppercase tracking-widest">
              {status}
            </span>
          </div>
        </div>
      </div>

      <ControlPanel
        isConnected={status === "connected" || status === "connecting"}
        onConnect={toggleConnection}
        onDisconnect={disconnect}
        puzzleType={puzzleType}
        onPuzzleTypeChange={setPuzzleType}
      />

      <TranscriptOverlay transcript={transcript} />

      {/* Gradient overlay for better text visibility */}
      <div className="absolute bottom-0 left-0 right-0 h-32 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />
    </div>
  );
}

export default App;
