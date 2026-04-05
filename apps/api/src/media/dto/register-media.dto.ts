import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { MediaType } from '@prisma/client';

export class RegisterMediaDto {
  @IsString()
  bucket!: string;

  @IsString()
  objectKey!: string;

  @IsEnum(MediaType)
  mediaType!: MediaType;

  @IsString()
  mimeType!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sizeBytes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  durationMs?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  width?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  height?: number;

  @IsOptional()
  @IsString()
  checksum?: string;

  @IsOptional()
  @IsString()
  provider?: string;
}
