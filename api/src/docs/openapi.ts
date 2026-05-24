const spec = {
  openapi: '3.0.3',
  info: {
    title: 'FlowBoard API',
    version: '1.0.0',
    description:
      'Production-grade task management REST API. ' +
      'All protected endpoints require `Authorization: Bearer <accessToken>`. ' +
      'Obtain tokens via POST /auth/login or POST /auth/register.',
  },
  servers: [
    { url: '/api', description: 'Local via Nginx proxy (http://localhost/api)' },
  ],
  tags: [
    { name: 'Auth', description: 'Registration, login, token rotation, logout' },
    { name: 'Boards', description: 'Board CRUD — scoped to the authenticated owner' },
    { name: 'Tasks', description: 'Task CRUD — every mutation publishes an async audit event' },
    { name: 'Audit Logs', description: 'Task mutation history for the authenticated user' },
    { name: 'Health', description: 'Liveness and readiness probes' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Access token issued by POST /auth/login. Expires in 15 minutes.',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        required: ['success', 'message', 'code'],
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string', example: 'Human-readable error description' },
          code: { type: 'string', example: 'ERROR_CODE' },
        },
      },
      ValidationErrorResponse: {
        type: 'object',
        required: ['success', 'message', 'code', 'errors'],
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string', example: 'Validation failed' },
          code: { type: 'string', example: 'VALIDATION_ERROR' },
          errors: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } },
            example: { title: ['Required'], boardId: ['Invalid UUID'] },
          },
        },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid', example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890' },
          email: { type: 'string', format: 'email', example: 'user@example.com' },
        },
      },
      TokenPair: {
        type: 'object',
        properties: {
          accessToken: { type: 'string', example: '<jwt-access-token>' },
          refreshToken: { type: 'string', example: '<jwt-refresh-token>' },
        },
      },
      Board: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid', example: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890' },
          name: { type: 'string', example: 'My Project Board' },
          ownerId: { type: 'string', format: 'uuid', example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890' },
          createdAt: { type: 'string', format: 'date-time', example: '2024-01-01T00:00:00.000Z' },
        },
      },
      Task: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid', example: 'c1b2c3d4-e5f6-7890-abcd-ef1234567890' },
          title: { type: 'string', example: 'Implement login endpoint' },
          description: { type: 'string', nullable: true, example: 'Handle bcrypt and JWT signing' },
          status: { type: 'string', enum: ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'], example: 'TODO' },
          priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'], example: 'MEDIUM' },
          boardId: { type: 'string', format: 'uuid', example: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890' },
          createdAt: { type: 'string', format: 'date-time', example: '2024-01-01T00:00:00.000Z' },
          updatedAt: { type: 'string', format: 'date-time', example: '2024-01-01T00:00:00.000Z' },
        },
      },
      BoardWithTasks: {
        allOf: [
          { $ref: '#/components/schemas/Board' },
          {
            type: 'object',
            properties: {
              tasks: { type: 'array', items: { $ref: '#/components/schemas/Task' } },
            },
          },
        ],
      },
      AuditLog: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid', example: 'd1b2c3d4-e5f6-7890-abcd-ef1234567890' },
          action: { type: 'string', enum: ['CREATED', 'UPDATED', 'DELETED'], example: 'CREATED' },
          entity: { type: 'string', example: 'Task' },
          entityId: { type: 'string', format: 'uuid', example: 'c1b2c3d4-e5f6-7890-abcd-ef1234567890' },
          createdAt: { type: 'string', format: 'date-time', example: '2024-01-01T00:00:00.000Z' },
        },
      },
    },
    responses: {
      Unauthorized: {
        description: 'Missing or invalid Bearer token',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
            example: { success: false, message: 'Unauthorized', code: 'UNAUTHORIZED' },
          },
        },
      },
      Forbidden: {
        description: 'Authenticated but not authorized — resource belongs to a different user',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
            example: { success: false, message: 'Forbidden', code: 'FORBIDDEN' },
          },
        },
      },
      ValidationError: {
        description: 'Request body or path param failed Zod validation',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ValidationErrorResponse' },
          },
        },
      },
      RateLimited: {
        description: 'Too many requests — rate limit exceeded (15 min window)',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
            example: { success: false, message: 'Too many requests', code: 'RATE_LIMIT_EXCEEDED' },
          },
        },
      },
      PayloadTooLarge: {
        description: 'Request body exceeds the 10kb limit',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
            example: { success: false, message: 'Request entity too large', code: 'INTERNAL_ERROR' },
          },
        },
      },
    },
  },
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new user',
        description:
          'Creates a user account. Password is hashed with bcrypt (cost 12). ' +
          'Returns an access token (15 min TTL) and refresh token (7 day TTL).',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'user@example.com' },
                  password: { type: 'string', minLength: 8, example: 'MySecret123!' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'User registered and tokens issued',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: {
                      type: 'object',
                      properties: {
                        user: { $ref: '#/components/schemas/User' },
                        accessToken: { type: 'string', example: '<jwt-access-token>' },
                        refreshToken: { type: 'string', example: '<jwt-refresh-token>' },
                      },
                    },
                  },
                },
              },
            },
          },
          '409': {
            description: 'Email already registered',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Email already registered', code: 'EMAIL_CONFLICT' },
              },
            },
          },
          '413': { $ref: '#/components/responses/PayloadTooLarge' },
          '422': { $ref: '#/components/responses/ValidationError' },
          '429': { $ref: '#/components/responses/RateLimited' },
        },
      },
    },

    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login with email and password',
        description:
          'Returns access + refresh tokens. ' +
          'The same generic error is returned for unknown email and wrong password — no user enumeration.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'user@example.com' },
                  password: { type: 'string', example: 'MySecret123!' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Login successful — tokens issued',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/TokenPair' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Invalid credentials (generic — does not reveal whether email or password was wrong)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Invalid credentials', code: 'INVALID_CREDENTIALS' },
              },
            },
          },
          '413': { $ref: '#/components/responses/PayloadTooLarge' },
          '422': { $ref: '#/components/responses/ValidationError' },
          '429': { $ref: '#/components/responses/RateLimited' },
        },
      },
    },

    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token and issue a new token pair',
        description:
          'Deletes the old refresh token from Redis before issuing the new pair. ' +
          'Sending an already-used token returns 401 — replay attack prevention.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['refreshToken'],
                properties: {
                  refreshToken: { type: 'string', example: '<your-refresh-token>' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'New token pair issued; old refresh token is now invalid',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/TokenPair' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Token invalid, expired, or already used (replay attack blocked)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Invalid or expired token', code: 'INVALID_TOKEN' },
              },
            },
          },
          '413': { $ref: '#/components/responses/PayloadTooLarge' },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
    },

    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Logout — delete refresh token from Redis',
        description:
          'Requires a valid Bearer access token in the Authorization header and ' +
          'the refresh token in the request body. ' +
          'Deletes `refresh:{userId}:{tokenId}` from Redis. ' +
          'Subsequent refresh attempts with that token return 401.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['refreshToken'],
                properties: {
                  refreshToken: { type: 'string', example: '<your-refresh-token>' },
                },
              },
            },
          },
        },
        responses: {
          '204': { description: 'Logged out — no response body' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '413': { $ref: '#/components/responses/PayloadTooLarge' },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
    },

    '/boards': {
      get: {
        tags: ['Boards'],
        summary: 'List all boards owned by the authenticated user',
        description: 'Returns only boards where `ownerId = req.user.id`. Other users\' boards are never returned.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Array of boards',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { type: 'array', items: { $ref: '#/components/schemas/Board' } },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Boards'],
        summary: 'Create a new board',
        description: '`ownerId` is set from `req.user.id` — it cannot be supplied in the request body.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', minLength: 1, maxLength: 100, example: 'My Project Board' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Board created',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/Board' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '413': { $ref: '#/components/responses/PayloadTooLarge' },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
    },

    '/boards/{id}': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          description: 'Board UUID',
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      get: {
        tags: ['Boards'],
        summary: 'Get a board by ID (includes nested tasks)',
        description: 'Returns 403 (not 404) when the board exists but belongs to a different user — prevents resource enumeration.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Board with nested task array',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/BoardWithTasks' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
          '404': {
            description: 'Board not found',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Board not found', code: 'BOARD_NOT_FOUND' },
              },
            },
          },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
      delete: {
        tags: ['Boards'],
        summary: 'Delete a board and all its tasks (cascading)',
        description: 'Uses a Prisma transaction: deletes all tasks first, then the board.',
        security: [{ bearerAuth: [] }],
        responses: {
          '204': { description: 'Board and tasks deleted — no response body' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
          '404': {
            description: 'Board not found',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Board not found', code: 'BOARD_NOT_FOUND' },
              },
            },
          },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
    },

    '/tasks': {
      post: {
        tags: ['Tasks'],
        summary: 'Create a task on a board',
        description:
          'Board must exist and be owned by the authenticated user. ' +
          'Publishes a `CREATED` event to the `tasks:events` Redis Stream after the DB write.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title', 'boardId'],
                properties: {
                  title: { type: 'string', minLength: 1, maxLength: 255, example: 'Implement login endpoint' },
                  description: { type: 'string', example: 'Handle bcrypt and JWT signing' },
                  priority: {
                    type: 'string',
                    enum: ['LOW', 'MEDIUM', 'HIGH'],
                    default: 'MEDIUM',
                    example: 'HIGH',
                  },
                  boardId: { type: 'string', format: 'uuid', example: '<board-uuid>' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Task created; CREATED event published',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/Task' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': {
            description: 'Board exists but belongs to a different user',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Forbidden', code: 'FORBIDDEN' },
              },
            },
          },
          '404': {
            description: 'Board not found',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Board not found', code: 'BOARD_NOT_FOUND' },
              },
            },
          },
          '413': { $ref: '#/components/responses/PayloadTooLarge' },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
    },

    '/tasks/{id}': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          description: 'Task UUID',
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      get: {
        tags: ['Tasks'],
        summary: 'Get a task by ID',
        description: 'Ownership is checked via the task\'s parent board `ownerId`. Returns 403 (not 404) for wrong-owner access.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Task object',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/Task' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
          '404': {
            description: 'Task not found',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Task not found', code: 'TASK_NOT_FOUND' },
              },
            },
          },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
      patch: {
        tags: ['Tasks'],
        summary: 'Partially update a task',
        description:
          'At least one field must be provided. ' +
          'Publishes an `UPDATED` event to the `tasks:events` Redis Stream after the DB write.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                minProperties: 1,
                properties: {
                  title: { type: 'string', minLength: 1, maxLength: 255, example: 'Updated title' },
                  description: { type: 'string', example: 'Updated description' },
                  status: { type: 'string', enum: ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'], example: 'IN_PROGRESS' },
                  priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'], example: 'HIGH' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Updated task; UPDATED event published',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/Task' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
          '404': {
            description: 'Task not found',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Task not found', code: 'TASK_NOT_FOUND' },
              },
            },
          },
          '413': { $ref: '#/components/responses/PayloadTooLarge' },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
      delete: {
        tags: ['Tasks'],
        summary: 'Delete a task',
        description: 'Publishes a `DELETED` event to the `tasks:events` Redis Stream after the DB deletion.',
        security: [{ bearerAuth: [] }],
        responses: {
          '204': { description: 'Task deleted; DELETED event published — no response body' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
          '404': {
            description: 'Task not found',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Task not found', code: 'TASK_NOT_FOUND' },
              },
            },
          },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
    },

    '/audit-logs': {
      get: {
        tags: ['Audit Logs'],
        summary: 'List audit log entries for the authenticated user',
        description: 'Returns entries where `userId = req.user.id`, ordered newest first. Entries are created asynchronously by the Worker service.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Array of audit log entries (newest first)',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { type: 'array', items: { $ref: '#/components/schemas/AuditLog' } },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },

    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Liveness probe',
        description: 'Always responds if the Node.js process is running. No DB or Redis calls.',
        responses: {
          '200': {
            description: 'Process is alive',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', example: 'ok' },
                    uptime: { type: 'number', description: 'Process uptime in seconds', example: 42.7 },
                  },
                },
              },
            },
          },
        },
      },
    },

    '/ready': {
      get: {
        tags: ['Health'],
        summary: 'Readiness probe',
        description: 'Checks PostgreSQL (`SELECT 1`) and Redis (`PING`). Returns 503 if either dependency is unreachable.',
        responses: {
          '200': {
            description: 'All dependencies healthy',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', example: 'ready' },
                    db: { type: 'string', example: 'ok' },
                    redis: { type: 'string', example: 'ok' },
                  },
                },
              },
            },
          },
          '503': {
            description: 'PostgreSQL or Redis is unreachable',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: { success: false, message: 'Service not ready', code: 'NOT_READY' },
              },
            },
          },
        },
      },
    },
  },
}

export default spec
