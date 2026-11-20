import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';
import { ForbiddenException, Injectable, OnModuleDestroy } from '@nestjs/common';

import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import type { RateLimitRule, RateLimiter } from '../../../common/security/rate-limit';
import { WriteRateLimitException } from '../../../common/security/user-write-rate-limiter';
import { UserRole } from '../../auth/entities/user.entity';
import { RequestAuthContextService } from '../../auth/services/request-auth-context.service';
import { AdminMcpTools } from './admin-mcp-tools';
import { CustomerMcpTools } from './customer-mcp-tools';

const MCP_TOOL_RULE: RateLimitRule = {
  method: 'tools/call',
  path: '/mcp',
  limit: 240,
  windowMs: 60_000,
};
const MCP_WRITE_RULE: RateLimitRule = { ...MCP_TOOL_RULE, limit: 30 };

export interface McpExecutionResult {
  readonly text: string;
  readonly structuredContent?: Record<string, unknown>;
  readonly isError?: boolean;
}

/**
 * MCP is a standalone entry point. Write-tool approval belongs to the MCP host,
 * not to an untrusted model-supplied "confirmed" parameter or the removed chat UI.
 */
@Injectable()
export class McpService implements OnModuleDestroy {
  private readonly toolLimiter: RateLimiter;
  private readonly handler = createMcpHandler(() => this.buildServer(), {
    responseMode: 'json',
  });

  readonly nodeHandler = toNodeHandler(this.handler);

  constructor(
    private readonly authContext: RequestAuthContextService,
    private readonly adminTools: AdminMcpTools,
    private readonly customerTools: CustomerMcpTools,
    rateLimiter: NestRateLimiter,
  ) {
    this.toolLimiter = rateLimiter;
  }

  async executeTool(name: string, rawInput: unknown): Promise<McpExecutionResult> {
    const isAdminTool = this.adminTools.has(name);
    const isWriteTool = isAdminTool
      ? this.adminTools.isWrite(name)
      : this.customerTools.isWrite(name);
    this.authContext.requireScope(isWriteTool ? 'mcp:write' : 'mcp:read');
    const user = this.authContext.getRequired();
    if (isAdminTool && user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Admin MCP tools are available only to administrators');
    }
    if (!isAdminTool && user.role !== UserRole.CUSTOMER) {
      throw new ForbiddenException('Customer MCP tools are available only to customers');
    }
    // Count actual tool executions, independently of REST, transport handshakes,
    // IP addresses and OAuth token rotation. All clients of one account share a budget.
    let decision = await this.toolLimiter.consume(`tools:${user.id}`, MCP_TOOL_RULE, Date.now());
    if (decision.status === 'allowed' && isWriteTool) {
      decision = await this.toolLimiter.consume(`writes:${user.id}`, MCP_WRITE_RULE, Date.now());
    }
    if (decision.status === 'throttled') {
      return {
        text: `Too many MCP tool calls. Wait ${decision.retryAfterSeconds} seconds before retrying.`,
        structuredContent: { code: 'RATE_LIMITED', retryAfterSeconds: decision.retryAfterSeconds },
        isError: true,
      };
    }
    try {
      if (isAdminTool) return await this.adminTools.execute(name, rawInput, user.id);
      return await this.customerTools.execute(name, rawInput, user);
    } catch (error: unknown) {
      if (!(error instanceof WriteRateLimitException)) throw error;
      return {
        text: error.message,
        structuredContent: { code: 'RATE_LIMITED', retryAfterSeconds: error.retryAfterSeconds },
        isError: true,
      };
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.handler.close();
  }

  // The handler builds a server per request inside the authenticated context, so each
  // account lists only the tools its role may call.
  private buildServer(): McpServer {
    const invokeTool = async (name: string, input: unknown) =>
      this.toProtocolResult(await this.executeTool(name, input));
    if (this.authContext.getRequired().role === UserRole.ADMIN) {
      return this.adminTools.buildServer(invokeTool);
    }
    return this.customerTools.buildServer(invokeTool);
  }

  private toProtocolResult(result: McpExecutionResult) {
    return {
      content: [{ type: 'text' as const, text: result.text }],
      structuredContent: result.structuredContent,
      isError: result.isError,
    };
  }
}
