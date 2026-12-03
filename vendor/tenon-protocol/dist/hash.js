const SHA256_PATTERN = /^[0-9a-f]{64}$/;
export function isLowercaseSha256(value) {
    return SHA256_PATTERN.test(value);
}
export function utf8ByteLength(text) {
    return new TextEncoder().encode(text).byteLength;
}
export async function sha256Hex(input) {
    let bytes;
    if (typeof input === 'string') {
        bytes = new TextEncoder().encode(input);
    }
    else if (input instanceof Uint8Array) {
        const copy = new Uint8Array(input.byteLength);
        copy.set(input);
        bytes = copy;
    }
    else {
        bytes = input;
    }
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
}
//# sourceMappingURL=hash.js.map