import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import type { McpToolDefinition } from '../../../mcp/services/mcp.service';

const responsesApiSchema = z.object({
  id: z.string(),
  output: z.array(z.record(z.string(), z.unknown())),
});

const functionCallSchema = z.object({
  type: z.literal('function_call'),
  call_id: z.string(),
  name: z.string(),
  arguments: z.string(),
});

const messageSchema = z.object({
  type: z.literal('message'),
  content: z.array(z.record(z.string(), z.unknown())),
});

const outputTextSchema = z.object({
  type: z.literal('output_text'),
  text: z.string(),
});

export type LlmInputItem = Record<string, unknown>;

export interface LlmFunctionCall {
  readonly callId: string;
  readonly name: string;
  readonly arguments: string;
}

export interface LlmResponse {
  readonly id: string;
  readonly outputItems: readonly Record<string, unknown>[];
  readonly functionCalls: readonly LlmFunctionCall[];
  readonly text: string;
}

@Injectable()
export class OpenAiResponsesClient {
  constructor(private readonly config: ConfigService) {}

  async createResponse(
    instructions: string,
    input: readonly LlmInputItem[],
    tools: readonly McpToolDefinition[],
  ): Promise<LlmResponse> {
    const apiKey = this.config.get<string>('OPENAI_API_KEY');
    if (apiKey === undefined || apiKey === '') {
      throw new ServiceUnavailableException(
        'Assistant LLM is not configured',
      );
    }

    const url = this.config.getOrThrow<string>('OPENAI_RESPONSES_URL');
    const model = this.config.getOrThrow<string>('OPENAI_MODEL');
    const timeoutMs = this.config.getOrThrow<number>('LLM_TIMEOUT_MS');

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          instructions,
          input,
          tools,
          tool_choice: 'auto',
          max_output_tokens: 1200,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ServiceUnavailableException(
        'Assistant LLM is currently unavailable',
      );
    }

    if (!response.ok) {
      throw new BadGatewayException(
        `Assistant LLM returned HTTP ${response.status}`,
      );
    }

    const raw: unknown = await response.json();
    const parsed = responsesApiSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadGatewayException(
        'Assistant LLM returned an invalid response',
      );
    }

    const functionCalls: LlmFunctionCall[] = [];
    const textParts: string[] = [];

    for (const item of parsed.data.output) {
      const functionCall = functionCallSchema.safeParse(item);
      if (functionCall.success) {
        functionCalls.push({
          callId: functionCall.data.call_id,
          name: functionCall.data.name,
          arguments: functionCall.data.arguments,
        });
        continue;
      }

      const message = messageSchema.safeParse(item);
      if (!message.success) {
        continue;
      }

      for (const contentItem of message.data.content) {
        const outputText = outputTextSchema.safeParse(contentItem);
        if (outputText.success) {
          textParts.push(outputText.data.text);
        }
      }
    }

    return {
      id: parsed.data.id,
      outputItems: parsed.data.output,
      functionCalls,
      text: textParts.join('\n').trim(),
    };
  }
}
