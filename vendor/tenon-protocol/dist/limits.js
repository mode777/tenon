export const DEFAULT_LIMITS = Object.freeze({
    sourceBytes: 2 * 1024 * 1024,
    glbBytes: 8 * 1024 * 1024,
    values: 256,
    loadTimeoutMs: 5_000,
    runTimeoutMs: 12_000,
    sessionIdleTimeoutMs: 5 * 60 * 1000,
    activeRunsPerSession: 1,
    jsonChunkBytes: 2 * 1024 * 1024,
    nodes: 20_000,
    meshes: 2_000,
    primitives: 10_000,
    triangles: 2_000_000,
    materials: 1_000,
    textures: 64,
    images: 64,
    accessors: 50_000,
});
//# sourceMappingURL=limits.js.map