import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class GenerateCharacterImageDto {
  @IsString()
  style!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  profileText?: string;

  @IsOptional()
  @IsString()
  referenceImageUrl?: string;

  @IsOptional()
  @IsString()
  referenceAssetId?: string;

  @IsOptional()
  @IsBoolean()
  useReferenceAsFinal?: boolean;
}
