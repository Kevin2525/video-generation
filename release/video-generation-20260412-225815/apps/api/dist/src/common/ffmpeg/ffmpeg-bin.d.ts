import { ConfigService } from "@nestjs/config";
export declare function resolveBundledFfmpegBin(): string | null;
export declare function resolveFfmpegBin(configService: ConfigService): string;
export declare function resolveFfmpegBinCandidates(configService: ConfigService): string[];
export declare function isFfmpegNotFoundError(error: unknown): boolean;
export declare function normalizeFfmpegSpawnError(error: unknown, resolvedBin: string): Error;
