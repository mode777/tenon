/**
 * Returns the unique HTTPS origins referenced by an import map. Embedders can
 * show these in consent UI before the first run.
 */
export function importOrigins(imports) {
    const origins = new Set();
    for (const value of Object.values(imports)) {
        try {
            origins.add(new URL(value).origin);
        }
        catch {
            // Validation happens in @tenon/protocol before a session is created.
        }
    }
    return [...origins];
}
//# sourceMappingURL=imports.js.map