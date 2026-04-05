import { IsArray, IsOptional, IsString } from 'class-validator';

export class CreateSeriesDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  style!: string;

  @IsString()
  characterProfile!: string;

  @IsOptional()
  @IsString()
  coverAssetId?: string;

  @IsOptional()
  @IsArray()
  referenceAssetIds?: string[];
}
