import { IsOptional, IsString } from 'class-validator';

export class GenerateSeriesFrameworkDto {
  @IsString()
  keywords!: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  characterHints?: string;
}
