import { ConfigService } from "@nestjs/config";
import ffmpegStatic from "ffmpeg-static";
import { existsSync } from "fs";

const FALLBACK_FFMPEG_BIN = "ffmpeg";

export function resolveBundledFfmpegBin(): string | null {
  if (
    typeof ffmpegStatic === "string" &&
    ffmpegStatic.length > 0 &&
    existsSync(ffmpegStatic)
  ) {
    return ffmpegStatic;
  }
  return null;
}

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

  const bundledBin = resolveBundledFfmpegBin();
  if (bundledBin) {
    return bundledBin;
  }

  return normalizedConfigured || FALLBACK_FFMPEG_BIN;
}

export function resolveFfmpegBinCandidates(configService: ConfigService): string[] {
  const bins: string[] = [];
  const configured = configService.get<string>("FFMPEG_BIN")?.trim();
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

export function isFfmpegNotFoundError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as NodeJS.ErrnoException).code === "ENOENT",
  );
}

export function normalizeFfmpegSpawnError(
  error: unknown,
  resolvedBin: string,
): Error {
  if (isFfmpegNotFoundError(error)) {
    return new Error(
      `ffmpeg binary not found: "${resolvedBin}". Configure FFMPEG_BIN or install ffmpeg in PATH.`,
    );
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error(String(error));
}
