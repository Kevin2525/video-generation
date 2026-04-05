import { IsIn, IsObject, IsOptional, IsString } from 'class-validator';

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
}
