import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class AddSeriesCharacterDto {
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
  imageAssetId?: string;

  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsBoolean()
  isConfirmed?: boolean;
}
