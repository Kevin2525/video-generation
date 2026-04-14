import { IsEnum, IsOptional, IsString } from 'class-validator';
import { MediaType } from '@prisma/client';

export class CreateUploadUrlDto {
  @IsString()
  filename!: string;

  @IsString()
  mimeType!: string;

  @IsEnum(MediaType)
  mediaType!: MediaType;

  @IsOptional()
  @IsString()
  folder?: string;
}
