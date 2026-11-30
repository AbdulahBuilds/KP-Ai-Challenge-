import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { TranscribeAudioDto } from './dto/transcribe-audio.dto';
import { SpeechService, type TranscriptionResult } from './speech.service';

@ApiTags('speech')
@ApiBearerAuth()
@Controller('speech')
export class SpeechController {
  constructor(private readonly speech: SpeechService) {}

  @Post('transcribe')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Transcribe a microphone recording with Groq Whisper' })
  transcribe(@Body() body: TranscribeAudioDto): Promise<TranscriptionResult> {
    return this.speech.transcribe(body);
  }
}
