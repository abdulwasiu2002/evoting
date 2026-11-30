import assert from "node:assert/strict";
import { signatureMatches } from "../supabase/functions/upload-student-id-card/image-signature.ts";

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
assert.equal(signatureMatches(new Uint8Array([...pngSignature, 0x00]), "image/png"), true, "valid PNG signature is accepted");
assert.equal(signatureMatches(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x00]), "image/png"), false, "invalid PNG signature is rejected");
assert.equal(signatureMatches(new Uint8Array(pngSignature.slice(0, 7)), "image/png"), false, "truncated PNG signature is rejected");

assert.equal(signatureMatches(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"), true, "valid JPEG signature is accepted");
assert.equal(signatureMatches(new Uint8Array([0xff, 0xd8, 0x00]), "image/jpeg"), false, "invalid JPEG signature is rejected");

assert.equal(signatureMatches(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]), "image/webp"), true, "valid WebP signature is accepted");
assert.equal(signatureMatches(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x00]), "image/webp"), false, "invalid WebP signature is rejected");
assert.equal(signatureMatches(new Uint8Array(12), "image/gif"), false, "unsupported image MIME type is rejected");

console.log("Image signature verification: 8 passed, 0 failed");
