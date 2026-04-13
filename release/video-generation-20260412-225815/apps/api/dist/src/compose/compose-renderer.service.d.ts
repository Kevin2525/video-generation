import { ConfigService } from '@nestjs/config';
export declare class ComposeRendererService {
    private readonly ffmpegBins;
    constructor(configService: ConfigService);
    compose(clipUrls: string[], narrationUrl?: string): Promise<{
        outputPath: string;
        workDir: string;
    }>;
    cleanup(workDir: string): Promise<void>;
    private download;
    private exec;
    private execWithFallback;
    private execSingle;
}
