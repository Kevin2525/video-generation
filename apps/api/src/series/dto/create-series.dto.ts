import { Type } from 'class-transformer';
import { IsArray, IsOptional, IsString, ValidateNested } from 'class-validator';
import { SeriesCharacterInputDto } from './series-character-input.dto';

export class CreateSeriesDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  style!: string;

  @IsOptional()
  @IsString()
  characterProfile?: string;

  @IsOptional()
  @IsString()
  coverAssetId?: string;

  @IsOptional()
  @IsArray()
  referenceAssetIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SeriesCharacterInputDto)
  characters?: SeriesCharacterInputDto[];
}
