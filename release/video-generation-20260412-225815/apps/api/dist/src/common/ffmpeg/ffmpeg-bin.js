"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveBundledFfmpegBin = resolveBundledFfmpegBin;
exports.resolveFfmpegBin = resolveFfmpegBin;
exports.resolveFfmpegBinCandidates = resolveFfmpegBinCandidates;
exports.isFfmpegNotFoundError = isFfmpegNotFoundError;
exports.normalizeFfmpegSpawnError = normalizeFfmpegSpawnError;
const ffmpeg_static_1 = __importDefault(require("ffmpeg-static"));
const fs_1 = require("fs");
const FALLBACK_FFMPEG_BIN = "ffmpeg";
function resolveBundledFfmpegBin() {
    if (typeof ffmpeg_static_1.default === "string" &&
        ffmpeg_static_1.default.length > 0 &&
        (0, fs_1.existsSync)(ffmpeg_static_1.default)) {
        return ffmpeg_static_1.default;
    }
    return null;
}
function resolveFfmpegBin(configService) {
    const configured = configService.get("FFMPEG_BIN");
    const normalizedConfigured = configured?.trim();
    if (normalizedConfigured &&
        normalizedConfigured.length > 0 &&
        normalizedConfigured !== FALLBACK_FFMPEG_BIN) {
        return normalizedConfigured;
    }
    const bundledBin = resolveBundledFfmpegBin();
    if (bundledBin) {
        return bundledBin;
    }
    return normalizedConfigured || FALLBACK_FFMPEG_BIN;
}
function resolveFfmpegBinCandidates(configService) {
    const bins = [];
    const configured = configService.get("FFMPEG_BIN")?.trim();
    const bundled = resolveBundledFfmpegBin();
    if (configured && configured.length > 0) {
        bins.push(configured);
    }
    if (bundled) {
        bins.push(bundled);
    }
    bins.push(FALLBACK_FFMPEG_BIN);
    return Array.from(new Set(bins));
}
function isFfmpegNotFoundError(error) {
    return Boolean(error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ENOENT");
}
function normalizeFfmpegSpawnError(error, resolvedBin) {
    if (isFfmpegNotFoundError(error)) {
        return new Error(`ffmpeg binary not found: "${resolvedBin}". Configure FFMPEG_BIN or install ffmpeg in PATH.`);
    }
    if (error instanceof Error) {
        return error;
    }
    return new Error(String(error));
}
//# sourceMappingURL=ffmpeg-bin.js.map