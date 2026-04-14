import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleCode } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CreateUploadUrlDto } from './dto/create-upload-url.dto';
import { RegisterMediaDto } from './dto/register-media.dto';
import { UploadMediaDto } from './dto/upload-media.dto';
import { MediaService } from './media.service';
import { Response } from 'express';

@Controller('media')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.Admin, RoleCode.Editor)
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload-url')
  createUploadUrl(@Body() dto: CreateUploadUrlDto) {
    return this.mediaService.createUploadUrl(dto);
  }

  @Post('register')
  registerMedia(@Body() dto: RegisterMediaDto) {
    return this.mediaService.registerMedia(dto);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 20 * 1024 * 1024 },
    }),
  )
  uploadMedia(@UploadedFile() file: Express.Multer.File | undefined, @Body() dto: UploadMediaDto) {
    if (!file || !file.buffer) {
      throw new BadRequestException('缺少上传文件');
    }
    return this.mediaService.uploadFromBuffer(
      {
        originalname: file.originalname,
        mimetype: file.mimetype,
        buffer: file.buffer,
        size: file.size,
      },
      dto,
    );
  }

  @Get(':id/presigned-url')
  getPresignedUrl(@Param('id') mediaId: string) {
    return this.mediaService.getPresignedReadUrl(mediaId);
  }
}

@Controller('media')
export class MediaPublicController {
  constructor(private readonly mediaService: MediaService) {}

  @Get(':id/proxy')
  async proxyMedia(@Param('id') mediaId: string, @Res() res: Response) {
    const media = await this.mediaService.getProxyReadableMedia(mediaId);
    if ('redirectUrl' in media && media.redirectUrl) {
      return res.redirect(media.redirectUrl);
    }

    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=300');
    if (media.sizeBytes && media.sizeBytes > 0) {
      res.setHeader('Content-Length', String(media.sizeBytes));
    }
    return res.send(media.buffer);
  }
}
