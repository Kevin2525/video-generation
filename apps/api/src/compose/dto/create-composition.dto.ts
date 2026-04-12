import { IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsString, Max, Min } from 'class-validator';

export class CreateCompositionDto {
  @IsOptional()
  @IsObject()
  transitionConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  subtitleConfig?: Record<string, unknown>;

  @IsOptional()
  @IsIn(['tts', 'upload'])
  narrationMode?: 'tts' | 'upload';

  @IsOptional()
  @IsString()
  narrationAssetId?: string;

  @IsOptional()
  @IsString()
  voice?: string;

  @IsOptional()
  @IsBoolean()
  previewOnly?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(3)
  @Max(5)
  previewDurationSec?: number;
}
