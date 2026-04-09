import { ConfigService } from "@nestjs/config";
import ffmpegStatic from "ffmpeg-static";
import { existsSync } from "fs";

const FALLBACK_FFMPEG_BIN = "ffmpeg";

export function resolveFfmpegBin(configService: ConfigService): string {
  const configured = configService.get<string>("FFMPEG_BIN");
  const normalizedConfigured = configured?.trim();
  if (
    normalizedConfigured &&
    normalizedConfigured.length > 0 &&
    normalizedConfigured !== FALLBACK_FFMPEG_BIN
  ) {
    return normalizedConfigured;
  }

  if (
    typeof ffmpegStatic === "string" &&
    ffmpegStatic.length > 0 &&
    existsSync(ffmpegStatic)
  ) {
    return ffmpegStatic;
  }

  return normalizedConfigured || FALLBACK_FFMPEG_BIN;
}

export function normalizeFfmpegSpawnError(
  error: unknown,
  resolvedBin: string,
): Error {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  ) {
    return new Error(
      `ffmpeg binary not found: "${resolvedBin}". Configure FFMPEG_BIN or install ffmpeg in PATH.`,
    );
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error(String(error));
}
