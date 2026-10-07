# ADR 0001: Modular monolith

## Status

Accepted.

## Context

The project needs several visible use cases, an external service and AI/MCP control, but it is still a student project maintained by a small team. Independent microservices would add deployment, observability and consistency overhead without a concrete scaling need.

## Decision

Use one pnpm repository with a NestJS modular monolith and a React SPA. Backend modules are split by business feature and expose only services as their public API. REST controllers and MCP tools call the same services.

## Consequences

The code remains easy to run locally and easy to explain at the defense, while module boundaries make later extraction possible if a module genuinely needs independent deployment.
