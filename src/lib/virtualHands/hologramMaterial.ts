import * as THREE from 'three';

const HOLOGRAM_VERTEX_SHADER = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>

varying vec3 vViewNormal;
varying vec3 vViewPosition;
varying float vLocalY;

void main() {
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>

    #include <begin_vertex>
    #include <skinning_vertex>

    vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);

    vViewNormal = normalize(transformedNormal);
    vViewPosition = -mvPosition.xyz;
    vLocalY = position.y;

    gl_Position = projectionMatrix * mvPosition;
}
`;

const HOLOGRAM_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uCoreColor;
uniform vec3 uRimColor;
uniform float uFresnelPower;
uniform float uActive;
uniform float uOpacity;
uniform float uTime;
uniform float uIsXray;

varying vec3 vViewNormal;
varying vec3 vViewPosition;
varying float vLocalY;

void main() {
    vec3 N = normalize(vViewNormal);
    vec3 V = normalize(vViewPosition);

    // Smooth wrist cuff fade (in GLB rest space, wrist is at y ~ +0.056..+0.078, fingertips at -0.122)
    float wristFade = 1.0 - smoothstep(0.028, 0.072, vLocalY);
    if (wristFade < 0.01) discard;

    float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

    // Crisp outer silhouette line (slightly bolder when actively turning)
    float edgeInner = mix(0.20, 0.26, uActive);
    float edgeOuter = mix(0.42, 0.50, uActive);
    float outline = 1.0 - smoothstep(edgeInner, edgeOuter, ndotv);

    // Subtle secondary Fresnel halo right beside the outline
    float softRim = pow(1.0 - ndotv, uFresnelPower) * 0.25;

    if (uIsXray > 0.5) {
        // Faint white x-ray outline for fingers behind the cube during B/D moves
        float xrayAlpha = outline * uOpacity * wristFade * 0.48;
        if (xrayAlpha < 0.01) discard;
        gl_FragColor = vec4(uRimColor, xrayAlpha);
        return;
    }

    // Crisp white outer line with very subtle translucent fill
    vec3 lineColor = mix(uRimColor * 0.88, vec3(1.0), uActive);
    vec3 color = mix(uCoreColor, lineColor, clamp(outline + softRim, 0.0, 1.0));

    float fillAlpha = mix(0.03, 0.09, uActive);
    float lineAlpha = mix(0.76, 1.0, uActive);
    float alpha = (fillAlpha + max(outline, softRim) * lineAlpha) * uOpacity * wristFade;

    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color, min(alpha, 1.0));
}
`;

export interface HologramUniforms {
    uCoreColor: { value: THREE.Color };
    uRimColor: { value: THREE.Color };
    uFresnelPower: { value: number };
    uActive: { value: number };
    uOpacity: { value: number };
    uTime: { value: number };
    uIsXray: { value: number };
}

export function createHologramMaterial(options?: { isXray?: boolean }): THREE.ShaderMaterial {
    const isXray = Boolean(options?.isXray);

    const uniforms: HologramUniforms = {
        uCoreColor: { value: new THREE.Color('#cbd5e1') },
        uRimColor: { value: new THREE.Color('#ffffff') },
        uFresnelPower: { value: 2.8 },
        uActive: { value: 0.0 },
        uOpacity: { value: isXray ? 0.0 : 1.0 },
        uTime: { value: 0.0 },
        uIsXray: { value: isXray ? 1.0 : 0.0 },
    };

    return new THREE.ShaderMaterial({
        uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
        vertexShader: HOLOGRAM_VERTEX_SHADER,
        fragmentShader: HOLOGRAM_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        depthFunc: isXray ? THREE.GreaterDepth : THREE.LessEqualDepth,
        side: THREE.FrontSide,
    });
}

/**
 * Invisible cube depth occluder matching cubing.js's 1x1x1 cube.
 * Renders depth only (no pixels) so hands behind the cube are properly masked.
 */
export function createCubeOccluderMesh(): THREE.Mesh {
    // Slightly inset (0.96) so fingertips gripping the cube face stay crisp and never z-fight
    const geometry = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    const material = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 0;
    return mesh;
}
