export interface Limits {
    sourceBytes: number;
    glbBytes: number;
    values: number;
    importEntries: number;
    importKeyChars: number;
    importUrlChars: number;
    loadTimeoutMs: number;
    runTimeoutMs: number;
    sessionIdleTimeoutMs: number;
    activeRunsPerSession: number;
    jsonChunkBytes: number;
    nodes: number;
    meshes: number;
    primitives: number;
    triangles: number;
    materials: number;
    textures: number;
    images: number;
    accessors: number;
}
export declare const DEFAULT_LIMITS: Readonly<{
    sourceBytes: number;
    glbBytes: number;
    values: number;
    importEntries: number;
    importKeyChars: number;
    importUrlChars: number;
    loadTimeoutMs: number;
    runTimeoutMs: number;
    sessionIdleTimeoutMs: number;
    activeRunsPerSession: number;
    jsonChunkBytes: number;
    nodes: number;
    meshes: number;
    primitives: number;
    triangles: number;
    materials: number;
    textures: number;
    images: number;
    accessors: number;
}>;
//# sourceMappingURL=limits.d.ts.map