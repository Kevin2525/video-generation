import { IsEnum, IsOptional, IsString } from 'class-validator';
import { MediaType } from '@prisma/client';

export class UploadMediaDto {
  @IsEnum(MediaType)
  mediaType!: MediaType;

  @IsOptional()
  @IsString()
  folder?: string;
}
