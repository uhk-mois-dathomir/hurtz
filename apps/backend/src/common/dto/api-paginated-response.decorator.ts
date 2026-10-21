import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';

/**
 * The generic TypeScript item type is erased; register the concrete OpenAPI item model.
 * The envelope is described inline rather than composed with `allOf`, so generated
 * clients produce one plain page type instead of an intersection with an untyped half.
 */
export function ApiPaginatedResponse(itemType: Type<unknown>): MethodDecorator {
  return applyDecorators(
    ApiExtraModels(itemType),
    ApiOkResponse({
      schema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: { $ref: getSchemaPath(itemType) },
          },
          page: { type: 'integer', minimum: 1 },
          limit: { type: 'integer', minimum: 1 },
          total: { type: 'integer', minimum: 0, nullable: true },
          hasMore: { type: 'boolean' },
        },
        required: ['items', 'page', 'limit', 'total', 'hasMore'],
      },
    }),
  );
}
