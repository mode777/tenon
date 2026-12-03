import { type GlbStats, type Limits, type Validation } from '@tenon/protocol';
export declare const ALLOWED_EXTENSIONS: readonly ["KHR_materials_unlit"];
export interface ValidatedGlb {
    stats: GlbStats;
    extensionsUsed: string[];
    extensionsRequired: string[];
    warnings: string[];
    binByteLength: number;
}
export declare function validateGlb(input: ArrayBuffer | Uint8Array, limits?: Limits): Validation<ValidatedGlb>;
export declare function hashGlb(input: ArrayBuffer | Uint8Array): Promise<string>;
//# sourceMappingURL=validate.d.ts.map