import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createHologramMaterial } from './hologramMaterial';
import type { ParsedMove } from './moveParser';

type HandSide = 'left' | 'right';

interface BoneRestState {
    bone: THREE.Bone;
    restPos: THREE.Vector3;
    restQuat: THREE.Quaternion;
}

interface FingerChain {
    name: 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
    joints: BoneRestState[];
}

export interface FingerCurls {
    thumb: number;
    index: number;
    middle: number;
    ring: number;
    pinky: number;
}

interface HandPose {
    position: THREE.Vector3;
    euler: THREE.Euler;
    curls: FingerCurls;
}

const FINGER_JOINT_NAMES: Record<FingerChain['name'], string[]> = {
    thumb: [
        'thumb-metacarpal',
        'thumb-phalanx-proximal',
        'thumb-phalanx-distal',
        'thumb-tip',
    ],
    index: [
        'index-finger-phalanx-proximal',
        'index-finger-phalanx-intermediate',
        'index-finger-phalanx-distal',
        'index-finger-tip',
    ],
    middle: [
        'middle-finger-phalanx-proximal',
        'middle-finger-phalanx-intermediate',
        'middle-finger-phalanx-distal',
        'middle-finger-tip',
    ],
    ring: [
        'ring-finger-phalanx-proximal',
        'ring-finger-phalanx-intermediate',
        'ring-finger-phalanx-distal',
        'ring-finger-tip',
    ],
    pinky: [
        'pinky-finger-phalanx-proximal',
        'pinky-finger-phalanx-intermediate',
        'pinky-finger-phalanx-distal',
        'pinky-finger-tip',
    ],
};

// Scale factor so the ~0.18m WebXR hand nicely frames a 1.0-unit Rubik's cube
const HAND_MODEL_SCALE = 7.4;

function easeInOutCubic(x: number): number {
    const t = Math.max(0, Math.min(1, x));
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerpNumber(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

function lerpCurls(a: FingerCurls, b: FingerCurls, t: number): FingerCurls {
    return {
        thumb: lerpNumber(a.thumb, b.thumb, t),
        index: lerpNumber(a.index, b.index, t),
        middle: lerpNumber(a.middle, b.middle, t),
        ring: lerpNumber(a.ring, b.ring, t),
        pinky: lerpNumber(a.pinky, b.pinky, t),
    };
}

class SingleHandController {
    readonly side: HandSide;
    /** Outer pivot placed at cube origin (0,0,0) so rotating it orbits the hand around the cube axis */
    readonly orbitPivot = new THREE.Group();
    /** Local holder translated & rotated into the grip pose relative to the cube */
    readonly poseGroup = new THREE.Group();
    /** Holds the loaded GLB scene normalized so fingers point -Z, thumb +Y, palm inward */
    readonly modelRoot = new THREE.Group();

    readonly mainMaterial: THREE.ShaderMaterial;
    readonly xrayMaterial: THREE.ShaderMaterial;

    private chains: FingerChain[] = [];
    private currentCurls: FingerCurls = { thumb: 0.35, index: 0.3, middle: 0.35, ring: 0.4, pinky: 0.42 };
    private activeLevel = 0;
    private xrayLevel = 0;

    // Reusable scratch math objects (zero GC per frame)
    private readonly _tmpQuat = new THREE.Quaternion();
    private readonly _tmpQuat2 = new THREE.Quaternion();
    private readonly _tmpVec = new THREE.Vector3();
    private readonly _curlAxis = new THREE.Vector3();
    private readonly _targetQuat = new THREE.Quaternion();
    private readonly _neutralQuat = new THREE.Quaternion();
    private readonly _blendedQuat = new THREE.Quaternion();

    constructor(side: HandSide) {
        this.side = side;
        this.mainMaterial = createHologramMaterial({ isXray: false });
        this.xrayMaterial = createHologramMaterial({ isXray: true });

        this.orbitPivot.add(this.poseGroup);
        this.poseGroup.add(this.modelRoot);

        // Normalize GLB rest orientation:
        // In WebXR GLB: fingers point -Y, thumb is -Z, pinky is +Z, palm faces inward (+X for left, -X for right).
        // Rotating +90 deg around X maps: -Y -> -Z (fingers forward), -Z -> +Y (thumb up), +Z -> -Y (pinky down).
        this.modelRoot.rotation.x = Math.PI / 2;
        this.modelRoot.scale.setScalar(HAND_MODEL_SCALE);
    }

    attachGltf(gltfScene: THREE.Group): void {
        const boneMap = new Map<string, THREE.Bone>();
        let skinnedMesh: THREE.SkinnedMesh | null = null;

        gltfScene.traverse((obj) => {
            if ((obj as THREE.Bone).isBone) {
                const bone = obj as THREE.Bone;
                boneMap.set(bone.name, bone);
            }
            if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
                skinnedMesh = obj as THREE.SkinnedMesh;
            }
        });

        // Build flat-bone FK chains from rest states
        this.chains = (Object.keys(FINGER_JOINT_NAMES) as Array<FingerChain['name']>).map((fingerName) => {
            const joints: BoneRestState[] = [];
            for (const jointName of FINGER_JOINT_NAMES[fingerName]) {
                const bone = boneMap.get(jointName);
                if (bone) {
                    joints.push({
                        bone,
                        restPos: bone.position.clone(),
                        restQuat: bone.quaternion.clone(),
                    });
                }
            }
            return { name: fingerName, joints };
        });

        if (skinnedMesh) {
            const primary = skinnedMesh as THREE.SkinnedMesh;
            primary.material = this.mainMaterial;
            primary.renderOrder = 2;
            primary.frustumCulled = false;

            // Create a sibling X-ray mesh sharing the exact same geometry & skeleton
            const xrayMesh = new THREE.SkinnedMesh(primary.geometry, this.xrayMaterial);
            xrayMesh.bind(primary.skeleton, primary.bindMatrix);
            xrayMesh.renderOrder = 1;
            xrayMesh.frustumCulled = false;
            if (primary.parent) {
                primary.parent.add(xrayMesh);
            }
        }

        this.modelRoot.add(gltfScene);
        this.applyFingerCurls(this.currentCurls);
    }

    /**
     * Applies smooth FK finger curling on the flat WebXR sibling bones.
     */
    applyFingerCurls(curls: FingerCurls): void {
        this.currentCurls = curls;
        const sign = this.side === 'right' ? -1 : 1;

        for (const chain of this.chains) {
            const amount = curls[chain.name];
            const joints = chain.joints;
            if (joints.length === 0) continue;

            // Curl axis in GLB armature space:
            // For fingers (-Y), curling toward palm (-X for right, +X for left) rotates around (0, 0, sign).
            // For thumb (angled toward -Z), curl slightly diagonally so thumb closes naturally onto the front face.
            if (chain.name === 'thumb') {
                this._curlAxis.set(0.35 * sign, 0.55 * sign, 0.75 * sign).normalize();
            } else {
                this._curlAxis.set(0, 0, sign);
            }

            let accumQuat = new THREE.Quaternion();
            let prevRestPos = joints[0].restPos;
            let prevWorldPos = joints[0].restPos.clone();

            for (let i = 0; i < joints.length; i++) {
                const j = joints[i];
                // Per-joint curl distribution (proximal curls slightly less than intermediate/distal)
                const jointFactor = chain.name === 'thumb'
                    ? (i === 0 ? 0.25 : i === 1 ? 0.45 : 0.35)
                    : (i === 0 ? 0.55 : i === 1 ? 0.72 : i === 2 ? 0.55 : 0.0);

                const deltaAngle = amount * jointFactor;

                if (i === 0) {
                    j.bone.position.copy(j.restPos);
                    this._tmpQuat.setFromAxisAngle(this._curlAxis, deltaAngle);
                    accumQuat.copy(this._tmpQuat);
                    j.bone.quaternion.copy(accumQuat).multiply(j.restQuat);
                    prevRestPos = j.restPos;
                    prevWorldPos.copy(j.restPos);
                } else {
                    // Rotate rest offset from parent joint by parent's accumulated rotation
                    this._tmpVec.subVectors(j.restPos, prevRestPos).applyQuaternion(accumQuat);
                    j.bone.position.copy(prevWorldPos).add(this._tmpVec);

                    if (deltaAngle !== 0) {
                        this._tmpQuat.setFromAxisAngle(this._curlAxis, deltaAngle);
                        this._tmpQuat2.copy(accumQuat).multiply(this._tmpQuat);
                        accumQuat.copy(this._tmpQuat2);
                    }
                    j.bone.quaternion.copy(accumQuat).multiply(j.restQuat);

                    prevRestPos = j.restPos;
                    prevWorldPos.copy(j.bone.position);
                }
            }
        }
    }

    getNeutralPose(): HandPose {
        const s = this.side === 'right' ? 1 : -1;
        return {
            position: new THREE.Vector3(s * 0.64, -0.06, 0.44),
            euler: new THREE.Euler(0.14, s * 0.16, s * -0.06),
            curls: { thumb: 0.32, index: 0.28, middle: 0.34, ring: 0.38, pinky: 0.42 },
        };
    }

    getGripPoseForMove(move: ParsedMove): HandPose {
        const s = this.side === 'right' ? 1 : -1;
        // Shift depth inward for 4x4/5x5 wide & inner-slice moves (0.333 on 3x3 -> ~0.12-0.25 on 4x4/5x5)
        const depthOffset = move.layerDepth;

        switch (move.face) {
            case 'R':
            case 'L':
            case 'M': {
                // Hand grips the side face (or shifted inward for wide/slice) with thumb on front, fingers wrapping back
                const xTarget = move.face === 'M'
                    ? s * 0.32
                    : s * (0.30 + depthOffset);
                return {
                    position: new THREE.Vector3(xTarget, -0.02, 0.36),
                    euler: new THREE.Euler(0.08, s * 0.1, 0),
                    curls: { thumb: 0.45, index: 0.52, middle: 0.54, ring: 0.52, pinky: 0.48 },
                };
            }
            case 'U': {
                // Active hand lifts slightly above the top layer, gripping the upper edge/corner
                const yTarget = 0.26 + depthOffset * 0.55;
                return {
                    position: new THREE.Vector3(s * 0.52, yTarget, 0.34),
                    euler: new THREE.Euler(-0.32, s * 0.24, s * 0.35),
                    curls: { thumb: 0.38, index: 0.62, middle: 0.48, ring: 0.42, pinky: 0.42 },
                };
            }
            case 'D':
            case 'E': {
                // Active hand dips below the bottom layer, fingers wrapping underneath
                const yTarget = -(0.22 + depthOffset * 0.55);
                return {
                    position: new THREE.Vector3(s * 0.50, yTarget, 0.32),
                    euler: new THREE.Euler(0.42, s * 0.22, s * -0.32),
                    curls: { thumb: 0.35, index: 0.46, middle: 0.55, ring: 0.64, pinky: 0.58 },
                };
            }
            case 'F':
            case 'S': {
                // Active hand slides forward to grip the front layer edges
                const zTarget = 0.46 + depthOffset * 0.45;
                return {
                    position: new THREE.Vector3(s * 0.44, 0.08, zTarget),
                    euler: new THREE.Euler(-0.22, s * 0.42, s * 0.12),
                    curls: { thumb: 0.48, index: 0.62, middle: 0.56, ring: 0.46, pinky: 0.42 },
                };
            }
            case 'B': {
                // Active hand reaches behind the cube to grip the back layer
                const zTarget = 0.12 - depthOffset * 0.38;
                return {
                    position: new THREE.Vector3(s * 0.54, 0.06, zTarget),
                    euler: new THREE.Euler(-0.18, s * -0.25, s * 0.15),
                    curls: { thumb: 0.36, index: 0.58, middle: 0.56, ring: 0.52, pinky: 0.48 },
                };
            }
            default: {
                // Whole-cube rotation (x, y, z)
                return {
                    position: new THREE.Vector3(s * 0.58, -0.02, 0.38),
                    euler: new THREE.Euler(0.1, s * 0.12, 0),
                    curls: { thumb: 0.46, index: 0.5, middle: 0.52, ring: 0.5, pinky: 0.48 },
                };
            }
        }
    }

    update(
        timeSec: number,
        move: ParsedMove | null,
        fraction: number,
        isMoving: boolean
    ): void {
        const neutral = this.getNeutralPose();
        const isActiveForMove = Boolean(
            move &&
            isMoving &&
            (move.activeHand === this.side || move.activeHand === 'both')
        );

        // Smoothly animate shader uniforms
        const targetActive = isActiveForMove ? 1.0 : 0.0;
        const targetXray = isActiveForMove && move?.isRearMove ? 1.0 : 0.0;
        this.activeLevel = lerpNumber(this.activeLevel, targetActive, 0.18);
        this.xrayLevel = lerpNumber(this.xrayLevel, targetXray, 0.18);

        this.mainMaterial.uniforms.uTime.value = timeSec;
        this.mainMaterial.uniforms.uActive.value = this.activeLevel;
        this.xrayMaterial.uniforms.uTime.value = timeSec;
        this.xrayMaterial.uniforms.uActive.value = this.activeLevel;
        this.xrayMaterial.uniforms.uOpacity.value = this.xrayLevel;

        if (!move || !isMoving) {
            // Gentle idle breathing float in neutral holding grip
            const floatY = Math.sin(timeSec * 2.1 + (this.side === 'right' ? 0 : 0.6)) * 0.015;
            this.orbitPivot.quaternion.identity();
            this.poseGroup.position.copy(neutral.position);
            this.poseGroup.position.y += floatY;
            this.poseGroup.rotation.copy(neutral.euler);
            this.applyFingerCurls(neutral.curls);
            return;
        }

        if (!isActiveForMove) {
            // Stabilizing hand: stays firmly on the opposite side, subtly tightening grip during the turn
            const gripPulse = Math.sin(Math.max(0, Math.min(1, fraction)) * Math.PI);
            const s = this.side === 'right' ? 1 : -1;
            this.orbitPivot.quaternion.identity();
            this.poseGroup.position.copy(neutral.position);
            this.poseGroup.position.x -= s * 0.03 * gripPulse;
            this.poseGroup.rotation.copy(neutral.euler);
            this.applyFingerCurls(
                lerpCurls(
                    neutral.curls,
                    { thumb: 0.45, index: 0.44, middle: 0.48, ring: 0.5, pinky: 0.5 },
                    gripPulse
                )
            );
            return;
        }

        // Active hand 3-phase choreography across move progress t in [0, 1]:
        // 0.00 -> 0.16: approach & grip face
        // 0.16 -> 0.84: rotate face cleanly by move.angleRad
        // 0.84 -> 1.00: release & return toward neutral grip
        const t = Math.max(0, Math.min(1, fraction));
        const gripPose = this.getGripPoseForMove(move);

        let approachWeight: number;
        let turnProgress: number;

        if (t < 0.16) {
            approachWeight = easeInOutCubic(t / 0.16);
            turnProgress = 0;
        } else if (t <= 0.84) {
            approachWeight = 1;
            turnProgress = easeInOutCubic((t - 0.16) / 0.68);
        } else {
            approachWeight = 1 - easeInOutCubic((t - 0.84) / 0.16);
            turnProgress = 1;
        }

        // Interpolate pose between neutral and grip
        this.poseGroup.position.lerpVectors(neutral.position, gripPose.position, approachWeight);
        this._neutralQuat.setFromEuler(neutral.euler);
        this._targetQuat.setFromEuler(gripPose.euler);
        this._blendedQuat.slerpQuaternions(this._neutralQuat, this._targetQuat, approachWeight);
        this.poseGroup.quaternion.copy(this._blendedQuat);

        // Rotate the entire hand around the cube's move axis during the turn phase,
        // then smoothly unwind the orbit pivot during the release phase
        const effectiveTurn = t > 0.84 ? lerpNumber(1, 0, easeInOutCubic((t - 0.84) / 0.16)) : turnProgress;
        // Clamp visual wrist twist slightly for 180-degree (double) moves so wrist stays anatomical
        const maxVisualTwist = Math.abs(move.angleRad) > Math.PI * 0.75
            ? Math.sign(move.angleRad) * (Math.PI * 0.72)
            : move.angleRad;
        this.orbitPivot.quaternion.setFromAxisAngle(move.axis, maxVisualTwist * effectiveTurn);

        this.applyFingerCurls(lerpCurls(neutral.curls, gripPose.curls, approachWeight));
    }

    dispose(): void {
        this.mainMaterial.dispose();
        this.xrayMaterial.dispose();
    }
}

export class VirtualHandsRig {
    readonly root = new THREE.Group();
    readonly left: SingleHandController;
    readonly right: SingleHandController;
    private loaded = false;

    constructor() {
        this.left = new SingleHandController('left');
        this.right = new SingleHandController('right');
        this.root.add(this.left.orbitPivot);
        this.root.add(this.right.orbitPivot);
    }

    async load(): Promise<void> {
        if (this.loaded) return;
        const loader = new GLTFLoader();
        const [leftGltf, rightGltf] = await Promise.all([
            loader.loadAsync('/models/hand-left.glb'),
            loader.loadAsync('/models/hand-right.glb'),
        ]);
        this.left.attachGltf(leftGltf.scene);
        this.right.attachGltf(rightGltf.scene);
        this.loaded = true;
    }

    update(
        timeSec: number,
        move: ParsedMove | null,
        fraction: number,
        isMoving: boolean
    ): void {
        if (!this.loaded) return;
        this.left.update(timeSec, move, fraction, isMoving);
        this.right.update(timeSec, move, fraction, isMoving);
    }

    dispose(): void {
        this.left.dispose();
        this.right.dispose();
    }
}
