import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';

export class SeriesCharacterInputDto {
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

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}
