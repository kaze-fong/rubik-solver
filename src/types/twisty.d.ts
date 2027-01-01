import * as React from 'react';

declare module 'react' {
    namespace JSX {
        interface IntrinsicElements {
            'twisty-player': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
                alg?: string;
                background?: string;
                controlPanel?: string;
                experimentalSetupAlg?: string;
                experimentalStickeringMaskOrbits?: string;
                faceU?: string;
                faceD?: string;
                faceF?: string;
                faceB?: string;
                faceL?: string;
                faceR?: string;
                puzzle?: string;
                tempo?: string;
                'camera-distance'?: string | number;
            };
        }
    }
}
