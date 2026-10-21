import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module';
import { buildSwaggerDocument } from './swagger-document';

const OUTPUT_PATH = resolve(__dirname, '../../../../openapi.json');

/**
 * Writes the OpenAPI contract for client generation. Preview mode builds the
 * module graph without instantiating providers, so no database is required.
 */
async function exportOpenApi(): Promise<void> {
  const app = await NestFactory.create(AppModule, { preview: true, logger: false });
  try {
    await app.init();
    const document = buildSwaggerDocument(app);
    await mkdir(dirname(OUTPUT_PATH), { recursive: true });
    await writeFile(OUTPUT_PATH, JSON.stringify(document, null, 2) + '\n', 'utf8');
    new Logger('OpenApiExport').log(
      `Wrote ${Object.keys(document.paths).length} paths to ${OUTPUT_PATH}`,
    );
  } finally {
    await app.close();
  }
}

void exportOpenApi().catch((error: unknown) => {
  new Logger('OpenApiExport').error(
    'Failed to export the OpenAPI document',
    error instanceof Error ? error.stack : String(error),
  );
  process.exitCode = 1;
});
