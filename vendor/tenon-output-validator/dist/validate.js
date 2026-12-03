import { DEFAULT_LIMITS, makeError, sha256Hex, } from '@tenon/protocol';
const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const MAX_JSON_DEPTH = 64;
export const ALLOWED_EXTENSIONS = Object.freeze(['KHR_materials_unlit']);
const ALLOWED_EXTENSION_SET = new Set(ALLOWED_EXTENSIONS);
const ALLOWED_IMAGE_MIME = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/ktx2',
]);
class GlbError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'GlbError';
        this.code = code;
    }
}
function check(condition, message, code = 'output-invalid') {
    if (!condition)
        throw new GlbError(code, message);
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function asRecord(value, path) {
    check(isRecord(value), `${path} must be an object`);
    return value;
}
function asArray(value, path) {
    check(Array.isArray(value), `${path} must be an array`, 'output-structure');
    return value;
}
function asString(value, path) {
    check(typeof value === 'string', `${path} must be a string`);
    return value;
}
function asCount(value, path) {
    check(typeof value === 'number' && Number.isInteger(value) && value >= 0, `${path} must be a non-negative integer`, 'output-structure');
    return value;
}
function optionalArray(record, key, path) {
    const value = record[key];
    if (value === undefined)
        return [];
    return asArray(value, `${path}.${key}`);
}
function stringArray(record, key, path) {
    return optionalArray(record, key, path).map((item, index) => asString(item, `${path}.${key}[${index}]`));
}
function checkIndex(value, length, path, code = 'output-structure') {
    const index = asCount(value, path);
    check(index < length, `${path} is out of range`, code);
    return index;
}
function checkDataImageUri(uri, path) {
    const match = /^data:([^;,]+)[;,]/.exec(uri);
    check(match !== null, `${path} is not a data URI`, 'output-uri');
    const mime = match[1]?.toLowerCase() ?? '';
    check(ALLOWED_IMAGE_MIME.has(mime), `${path} has an unsupported image MIME type`, 'output-uri');
}
function scanJson(value, path, depth) {
    check(depth <= MAX_JSON_DEPTH, `${path} exceeds the JSON depth limit`);
    if (Array.isArray(value)) {
        value.forEach((item, index) => scanJson(item, `${path}[${index}]`, depth + 1));
        return;
    }
    if (!isRecord(value))
        return;
    for (const [key, child] of Object.entries(value)) {
        check(key !== '__proto__' && key !== 'constructor' && key !== 'prototype', `${path} contains a prototype-polluting key`);
        if (key === 'extras') {
            throw new GlbError('output-extras', `${path}.extras is not allowed`);
        }
        if (key === 'TENON_generator') {
            throw new GlbError('output-extension', `${path}.TENON_generator is not allowed`);
        }
        if (key === 'uri') {
            check(typeof child === 'string', `${path}.uri must be a string`, 'output-uri');
            checkDataImageUri(child, `${path}.uri`);
        }
        if (key === 'extensions') {
            const extensions = asRecord(child, `${path}.extensions`);
            for (const extension of Object.keys(extensions)) {
                check(ALLOWED_EXTENSION_SET.has(extension), `${path}.extensions.${extension} is not supported`, 'output-extension');
            }
        }
        scanJson(child, `${path}.${key}`, depth + 1);
    }
}
function parseGlb(input, limits) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    check(bytes.byteLength <= limits.glbBytes, 'GLB exceeds the size limit', 'output-size');
    check(bytes.byteLength >= 20, 'GLB is too short');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    check(view.getUint32(0, true) === GLB_MAGIC, 'GLB magic is invalid');
    check(view.getUint32(4, true) === 2, 'GLB version must be 2');
    check(view.getUint32(8, true) === bytes.byteLength, 'GLB declared length does not match');
    let offset = 12;
    let jsonChunk = null;
    let binChunk = null;
    let chunkIndex = 0;
    while (offset < bytes.byteLength) {
        check(offset + 8 <= bytes.byteLength, 'GLB chunk header is truncated');
        const chunkLength = view.getUint32(offset, true);
        const chunkType = view.getUint32(offset + 4, true);
        offset += 8;
        check(offset + chunkLength <= bytes.byteLength, 'GLB chunk is truncated');
        check(chunkLength % 4 === 0, 'GLB chunk length must be 4-byte aligned');
        const chunk = bytes.subarray(offset, offset + chunkLength);
        if (chunkIndex === 0) {
            check(chunkType === JSON_CHUNK, 'the first GLB chunk must be JSON');
        }
        if (chunkType === JSON_CHUNK) {
            check(jsonChunk === null && chunkIndex === 0, 'GLB must contain one JSON chunk');
            jsonChunk = chunk;
        }
        else if (chunkType === BIN_CHUNK) {
            check(jsonChunk !== null && binChunk === null, 'GLB must contain at most one BIN chunk');
            binChunk = chunk;
        }
        else {
            throw new GlbError('output-invalid', 'GLB contains an unknown chunk type');
        }
        offset += chunkLength;
        chunkIndex += 1;
    }
    check(jsonChunk !== null, 'GLB has no JSON chunk');
    check(jsonChunk.byteLength <= limits.jsonChunkBytes, 'GLB JSON chunk exceeds the size limit', 'output-size');
    let json;
    try {
        json = JSON.parse(new TextDecoder().decode(jsonChunk));
    }
    catch {
        throw new GlbError('output-invalid', 'GLB JSON chunk is not valid JSON');
    }
    check(isRecord(json), 'GLB JSON root must be an object');
    return { json, bin: binChunk };
}
function validateJson(json, bin, limits) {
    const asset = asRecord(json.asset, '$.asset');
    check(asset.version === '2.0', '$.asset.version must be "2.0"', 'output-invalid');
    const extensionsUsed = stringArray(json, 'extensionsUsed', '$');
    const extensionsRequired = stringArray(json, 'extensionsRequired', '$');
    for (const extension of [...extensionsUsed, ...extensionsRequired]) {
        check(ALLOWED_EXTENSION_SET.has(extension), `extension ${extension} is not supported`, 'output-extension');
        check(extension !== 'TENON_generator', 'TENON_generator is not allowed', 'output-extension');
    }
    for (const extension of extensionsRequired) {
        check(extensionsUsed.includes(extension), `required extension ${extension} is not in extensionsUsed`, 'output-extension');
    }
    const animations = optionalArray(json, 'animations', '$');
    check(animations.length === 0, 'animations are not allowed', 'output-animations');
    scanJson(json, '$', 0);
    const buffers = optionalArray(json, 'buffers', '$');
    check(buffers.length <= 1, 'at most one buffer is allowed', 'output-structure');
    if (buffers.length === 1) {
        const buffer = asRecord(buffers[0], '$.buffers[0]');
        check(buffer.uri === undefined, 'buffer URIs are not allowed', 'output-uri');
        check(bin !== null, 'a buffer requires a BIN chunk', 'output-invalid');
        const byteLength = asCount(buffer.byteLength, '$.buffers[0].byteLength');
        check(byteLength <= bin.byteLength && bin.byteLength - byteLength < 4, 'buffer byteLength does not match the BIN chunk', 'output-invalid');
    }
    else {
        check(bin === null || bin.byteLength === 0, 'BIN chunk has no buffer', 'output-invalid');
    }
    const bufferViews = optionalArray(json, 'bufferViews', '$');
    bufferViews.forEach((value, index) => {
        const bufferView = asRecord(value, `$.bufferViews[${index}]`);
        if (bufferView.buffer !== undefined) {
            checkIndex(bufferView.buffer, buffers.length, `$.bufferViews[${index}].buffer`);
        }
        asCount(bufferView.byteLength, `$.bufferViews[${index}].byteLength`);
    });
    const accessors = optionalArray(json, 'accessors', '$');
    check(accessors.length <= limits.accessors, 'too many accessors', 'output-structure');
    accessors.forEach((value, index) => {
        const accessor = asRecord(value, `$.accessors[${index}]`);
        asCount(accessor.count, `$.accessors[${index}].count`);
        if (accessor.bufferView !== undefined) {
            checkIndex(accessor.bufferView, bufferViews.length, `$.accessors[${index}].bufferView`);
        }
    });
    const images = optionalArray(json, 'images', '$');
    check(images.length <= limits.images, 'too many images', 'output-structure');
    images.forEach((value, index) => {
        const image = asRecord(value, `$.images[${index}]`);
        if (image.uri !== undefined) {
            const uri = asString(image.uri, `$.images[${index}].uri`);
            checkDataImageUri(uri, `$.images[${index}].uri`);
            check(image.bufferView === undefined, `$.images[${index}] cannot have both uri and bufferView`, 'output-invalid');
        }
        else {
            check(image.bufferView !== undefined, `$.images[${index}] needs a uri or bufferView`, 'output-structure');
            checkIndex(image.bufferView, bufferViews.length, `$.images[${index}].bufferView`);
            const mimeType = asString(image.mimeType, `$.images[${index}].mimeType`);
            check(ALLOWED_IMAGE_MIME.has(mimeType), `$.images[${index}].mimeType is not supported`, 'output-uri');
        }
    });
    const textures = optionalArray(json, 'textures', '$');
    check(textures.length <= limits.textures, 'too many textures', 'output-structure');
    textures.forEach((value, index) => {
        const texture = asRecord(value, `$.textures[${index}]`);
        if (texture.source !== undefined) {
            checkIndex(texture.source, images.length, `$.textures[${index}].source`);
        }
    });
    const materials = optionalArray(json, 'materials', '$');
    check(materials.length <= limits.materials, 'too many materials', 'output-structure');
    materials.forEach((value, index) => asRecord(value, `$.materials[${index}]`));
    const meshes = optionalArray(json, 'meshes', '$');
    check(meshes.length <= limits.meshes, 'too many meshes', 'output-structure');
    let primitives = 0;
    let triangles = 0;
    meshes.forEach((value, meshIndex) => {
        const mesh = asRecord(value, `$.meshes[${meshIndex}]`);
        const meshPrimitives = asArray(mesh.primitives, `$.meshes[${meshIndex}].primitives`);
        check(meshPrimitives.length > 0, `$.meshes[${meshIndex}] has no primitives`, 'output-structure');
        primitives += meshPrimitives.length;
        meshPrimitives.forEach((primitiveValue, primitiveIndex) => {
            const path = `$.meshes[${meshIndex}].primitives[${primitiveIndex}]`;
            const primitive = asRecord(primitiveValue, path);
            const attributes = asRecord(primitive.attributes, `${path}.attributes`);
            for (const [attribute, accessorIndex] of Object.entries(attributes)) {
                checkIndex(accessorIndex, accessors.length, `${path}.attributes.${attribute}`);
            }
            if (primitive.indices !== undefined) {
                checkIndex(primitive.indices, accessors.length, `${path}.indices`);
            }
            if (primitive.material !== undefined) {
                checkIndex(primitive.material, materials.length, `${path}.material`);
            }
            const mode = primitive.mode === undefined ? 4 : asCount(primitive.mode, `${path}.mode`);
            check(mode <= 6, `${path}.mode is invalid`, 'output-structure');
            const position = attributes.POSITION;
            const countIndex = primitive.indices ?? position;
            check(countIndex !== undefined, `${path} has no POSITION or indices`, 'output-structure');
            const countAccessor = asRecord(accessors[asCount(countIndex, `${path}.count`)], `${path}.countAccessor`);
            const count = asCount(countAccessor.count, `${path}.countAccessor.count`);
            if (mode === 4)
                triangles += Math.floor(count / 3);
            else if (mode === 5 || mode === 6)
                triangles += Math.max(0, count - 2);
        });
    });
    check(primitives <= limits.primitives, 'too many primitives', 'output-structure');
    check(triangles <= limits.triangles, 'too many triangles', 'output-structure');
    const nodes = optionalArray(json, 'nodes', '$');
    check(nodes.length <= limits.nodes, 'too many nodes', 'output-structure');
    nodes.forEach((value, index) => {
        const node = asRecord(value, `$.nodes[${index}]`);
        if (node.mesh !== undefined) {
            checkIndex(node.mesh, meshes.length, `$.nodes[${index}].mesh`);
        }
        const children = optionalArray(node, 'children', `$.nodes[${index}]`);
        children.forEach((child, childIndex) => checkIndex(child, nodes.length, `$.nodes[${index}].children[${childIndex}]`));
    });
    const scenes = optionalArray(json, 'scenes', '$');
    check(scenes.length > 0, 'at least one scene is required', 'output-structure');
    const sceneIndex = json.scene === undefined ? 0 : asCount(json.scene, '$.scene');
    check(sceneIndex < scenes.length, '$.scene is out of range', 'output-structure');
    const scene = asRecord(scenes[sceneIndex], `$.scenes[${sceneIndex}]`);
    const roots = optionalArray(scene, 'nodes', `$.scenes[${sceneIndex}]`);
    check(roots.length === 1, 'the active scene must have exactly one root node', 'output-structure');
    checkIndex(roots[0], nodes.length, `$.scenes[${sceneIndex}].nodes[0]`);
    const stats = {
        nodes: nodes.length,
        meshes: meshes.length,
        primitives,
        triangles,
        materials: materials.length,
        textures: textures.length,
        images: images.length,
    };
    return {
        stats,
        extensionsUsed,
        extensionsRequired,
        warnings: extensionsUsed.map((extension) => `extension ${extension} requires consumer support`),
        binByteLength: bin?.byteLength ?? 0,
    };
}
export function validateGlb(input, limits = DEFAULT_LIMITS) {
    try {
        const parsed = parseGlb(input, limits);
        return { ok: true, value: validateJson(parsed.json, parsed.bin, limits) };
    }
    catch (error) {
        if (error instanceof GlbError) {
            return { ok: false, error: makeError(error.code, error.message) };
        }
        return { ok: false, error: makeError('internal', 'output validation failed') };
    }
}
export async function hashGlb(input) {
    return sha256Hex(input instanceof Uint8Array ? input : new Uint8Array(input));
}
//# sourceMappingURL=validate.js.map