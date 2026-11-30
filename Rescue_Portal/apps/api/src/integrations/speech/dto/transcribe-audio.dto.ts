import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class TranscribeAudioDto {
  @ApiProperty({ description: 'Base64-encoded audio recording from the browser microphone.' })
  @IsString()
  @MinLength(1)
  @MaxLength(24_000_000)
  audioBase64!: string;

  @ApiProperty({ example: 'audio/webm;codecs=opus', description: 'MIME type of the audio recording.' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  mimeType!: string;

  @ApiPropertyOptional({ example: 'en-US', description: 'BCP-47 language tag from the browser.' })
  @IsOptional()
  @IsString()
  @MaxLength(35)
  language?: string;
}
