import { IsIn, IsOptional, IsString } from 'class-validator';

export class ListSeriesDto {
  @IsOptional()
  @IsString()
  keyword?: string;

  @IsOptional()
  @IsIn(['createdAt_desc', 'createdAt_asc', 'videoCount_desc', 'videoCount_asc'])
  sort?: 'createdAt_desc' | 'createdAt_asc' | 'videoCount_desc' | 'videoCount_asc';
}
