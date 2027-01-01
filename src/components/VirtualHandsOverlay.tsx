import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { PuzzleType } from '../types';
import { createCubeOccluderMesh } from '../lib/virtualHands/hologramMaterial';
import { VirtualHandsRig } from '../lib/virtualHands/handRig';
import { parseCubeMove, type ParsedMove } from '../lib/virtualHands/moveParser';

interface VirtualHandsOverlayProps {
    /** DOM id of the underlying <twisty-player> element */
    playerId: string;
    puzzleType: PuzzleType;
    /** Re-bind listeners when a new solution algorithm loads */
    solutionAlg: string;
}

interface OrbitCoords {
    distance: number;
    latitude: number;
    longitude: number;
}

const DEG_TO_RAD = Math.PI / 180;

export default function VirtualHandsOverlay({
    playerId,
    puzzleType,
    solutionAlg,
}: VirtualHandsOverlayProps) {
    const hostRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const host = hostRef.current;
        if (!host) return;

        let disposed = false;
        let rafId = 0;

        // Three.js scene, camera matching cubing.js Twisty3DVantage (FOV 20, near 0.1, far 20)
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 20);
        camera.position.set(0, 0, 8.2);
        camera.lookAt(0, 0, 0);

        const renderer = new THREE.WebGLRenderer({
            alpha: true,
            antialias: true,
            powerPreference: 'high-performance',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(0x000000, 0);
        renderer.domElement.style.position = 'absolute';
        renderer.domElement.style.pointerEvents = 'none';
        renderer.domElement.style.top = '0px';
        renderer.domElement.style.left = '0px';
        host.appendChild(renderer.domElement);

        // Invisible 1x1x1 cube depth mask so hands behind the cube are properly occluded
        const cubeOccluder = createCubeOccluderMesh();
        scene.add(cubeOccluder);

        // Rigged virtual hands
        const handsRig = new VirtualHandsRig();
        scene.add(handsRig.root);
        void handsRig.load().catch((err) => {
            console.error('[VirtualHandsOverlay] Failed to load hand GLB models:', err);
        });

        // Live state synced from <twisty-player>
        let orbit: OrbitCoords = { distance: 8.2, latitude: 35, longitude: 30 };
        let activeMove: ParsedMove | null = null;
        let activeFraction = 0;
        let isMoving = false;
        let cachedMoveStr = '';
        let cachedParsedMove: ParsedMove | null = null;
        let cachedIndexer: any = null;

        const spherical = new THREE.Spherical();
        const applyOrbitToCamera = (coords: OrbitCoords) => {
            spherical.set(
                coords.distance,
                (90 - coords.latitude) * DEG_TO_RAD,
                coords.longitude * DEG_TO_RAD
            );
            spherical.makeSafe();
            camera.position.setFromSpherical(spherical);
            camera.lookAt(0, 0, 0);
        };
        applyOrbitToCamera(orbit);

        // Align the Three.js canvas strictly to twisty-player's 3D vantage viewport (above the bottom control bar)
        let lastW = 0;
        let lastH = 0;
        let lastTop = -1;
        let lastLeft = -1;

        const syncViewportRect = () => {
            const player = document.getElementById(playerId);
            const hostRect = host.getBoundingClientRect();
            if (hostRect.width <= 0 || hostRect.height <= 0) return;

            let targetRect = hostRect;
            if (player?.shadowRoot) {
                const vantage =
                    player.shadowRoot.querySelector('twisty-3d-vantage') ||
                    player.shadowRoot.querySelector('canvas');
                if (vantage) {
                    const vr = vantage.getBoundingClientRect();
                    if (vr.width > 10 && vr.height > 10) {
                        targetRect = vr;
                    }
                }
            }

            const top = Math.round(targetRect.top - hostRect.top);
            const left = Math.round(targetRect.left - hostRect.left);
            const width = Math.round(targetRect.width);
            const height = Math.round(targetRect.height);

            if (top !== lastTop || left !== lastLeft) {
                renderer.domElement.style.top = `${top}px`;
                renderer.domElement.style.left = `${left}px`;
                lastTop = top;
                lastLeft = left;
            }

            if (width !== lastW || height !== lastH) {
                lastW = width;
                lastH = height;
                renderer.setSize(width, height, true);
                camera.aspect = width / height;
                camera.updateProjectionMatrix();
            }
        };

        const resizeObserver = new ResizeObserver(() => syncViewportRect());
        resizeObserver.observe(host);

        // Subscribe to twisty-player's internal model (orbitCoordinates + detailedTimelineInfo + indexer)
        const unsubscribers: Array<() => void> = [];
        let attachedModel = false;

        const parseCached = (moveStr: string): ParsedMove | null => {
            if (moveStr === cachedMoveStr) return cachedParsedMove;
            cachedMoveStr = moveStr;
            cachedParsedMove = parseCubeMove(moveStr, puzzleType);
            return cachedParsedMove;
        };

        const handleTimelineUpdate = (info: any) => {
            if (!cachedIndexer || !info) return;
            const ts = typeof info.timestamp === 'number' ? info.timestamp : 0;

            try {
                if (typeof cachedIndexer.currentMoveInfo === 'function') {
                    const moveInfo = cachedIndexer.currentMoveInfo(ts);
                    const current = moveInfo?.currentMoves?.[0];
                    if (current?.move) {
                        const moveStr = current.move.toString();
                        const frac = typeof current.fraction === 'number' ? current.fraction : 0;
                        activeMove = parseCached(moveStr);
                        activeFraction = frac;
                        isMoving = frac > 0.002 && frac < 0.998;
                        return;
                    }
                } else if (typeof cachedIndexer.timestampToIndex === 'function') {
                    const idx = cachedIndexer.timestampToIndex(ts);
                    const leaf = cachedIndexer.getAnimLeaf?.(idx);
                    if (leaf) {
                        const start = cachedIndexer.indexToMoveStartTimestamp?.(idx) ?? 0;
                        const duration = cachedIndexer.moveDuration?.(idx) ?? 0;
                        const frac = duration > 0 ? (ts - start) / duration : 0;
                        activeMove = parseCached(leaf.toString());
                        activeFraction = frac;
                        isMoving = frac > 0.002 && frac < 0.998;
                        return;
                    }
                }
            } catch {
                // Ignore transient indexer errors while algorithm resets
            }

            isMoving = false;
        };

        const tryAttachTwistyModel = () => {
            if (attachedModel || disposed) return;
            const player = document.getElementById(playerId) as any;
            const model = player?.experimentalModel;
            if (!model) return;

            attachedModel = true;

            // 1. Live camera orbit sync
            const orbitProp = model.twistySceneModel?.orbitCoordinates;
            if (orbitProp?.addFreshListener) {
                const orbitListener = (coords: OrbitCoords) => {
                    if (!coords) return;
                    orbit = coords;
                    applyOrbitToCamera(coords);
                };
                orbitProp.addFreshListener(orbitListener);
                unsubscribers.push(() => orbitProp.removeFreshListener?.(orbitListener));
                orbitProp.get?.().then((coords: OrbitCoords) => {
                    if (!disposed && coords) {
                        orbit = coords;
                        applyOrbitToCamera(coords);
                    }
                }).catch(() => {});
            }

            // 2. Indexer updates (when solutionAlg changes)
            const indexerProp = model.indexer;
            if (indexerProp?.addFreshListener) {
                const indexerListener = (idx: any) => {
                    cachedIndexer = idx;
                };
                indexerProp.addFreshListener(indexerListener);
                unsubscribers.push(() => indexerProp.removeFreshListener?.(indexerListener));
                indexerProp.get?.().then((idx: any) => {
                    if (!disposed) cachedIndexer = idx;
                }).catch(() => {});
            }

            // 3. Live timeline sync (Next / Prev / Replay / AI auto-follow / manual scrub)
            const timelineProp = model.detailedTimelineInfo;
            if (timelineProp?.addFreshListener) {
                const timelineListener = (info: any) => {
                    handleTimelineUpdate(info);
                };
                timelineProp.addFreshListener(timelineListener);
                unsubscribers.push(() => timelineProp.removeFreshListener?.(timelineListener));
                timelineProp.get?.().then((info: any) => {
                    if (!disposed) handleTimelineUpdate(info);
                }).catch(() => {});
            }
        };

        const startTime = performance.now();
        let frameCount = 0;

        const animate = (now: number) => {
            if (disposed) return;
            rafId = requestAnimationFrame(animate);

            frameCount++;
            if (!attachedModel) {
                tryAttachTwistyModel();
            }
            // Re-check vantage rect during initial hydration frames (shadow DOM mounts asynchronously)
            if (frameCount <= 30 || frameCount % 30 === 0) {
                syncViewportRect();
            }

            const timeSec = (now - startTime) * 0.001;
            handsRig.update(timeSec, activeMove, activeFraction, isMoving);
            renderer.render(scene, camera);
        };

        syncViewportRect();
        tryAttachTwistyModel();
        rafId = requestAnimationFrame(animate);

        return () => {
            disposed = true;
            cancelAnimationFrame(rafId);
            resizeObserver.disconnect();
            for (const unsub of unsubscribers) {
                try {
                    unsub();
                } catch {
                    // ignore cleanup errors
                }
            }
            handsRig.dispose();
            cubeOccluder.geometry.dispose();
            (cubeOccluder.material as THREE.Material).dispose();
            renderer.dispose();
            if (renderer.domElement.parentNode === host) {
                host.removeChild(renderer.domElement);
            }
        };
    }, [playerId, puzzleType, solutionAlg]);

    return (
        <div
            ref={hostRef}
            className="absolute inset-0 pointer-events-none z-10 overflow-hidden"
            aria-hidden="true"
        />
    );
}
