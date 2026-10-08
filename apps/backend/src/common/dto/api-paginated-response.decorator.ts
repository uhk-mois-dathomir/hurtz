import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';

import { PaginatedResponseDto } from './paginated-response.dto';

/** The generic TypeScript item type is erased; register the concrete OpenAPI item model. */
export function ApiPaginatedResponse(itemType: Type<unknown>): MethodDecorator {
  return applyDecorators(
    ApiExtraModels(PaginatedResponseDto, itemType),
    ApiOkResponse({
      schema: {
        allOf: [
          { $ref: getSchemaPath(PaginatedResponseDto) },
          {
            properties: {
              items: {
                type: 'array',
                items: { $ref: getSchemaPath(itemType) },
              },
            },
          },
        ],
      },
    }),
  );
}
