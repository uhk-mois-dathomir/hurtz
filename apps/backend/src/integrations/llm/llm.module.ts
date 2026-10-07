import { Module } from '@nestjs/common';

import { OpenAiResponsesClient } from './clients/openai-responses.client';

@Module({
  providers: [OpenAiResponsesClient],
  exports: [OpenAiResponsesClient],
})
export class LlmModule {}
