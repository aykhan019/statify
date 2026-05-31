import { ErrorCode } from '@statify/shared';
import type { ExecutionContext } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { AuthRepository } from '../auth.repository';
import type { AuthTokenService } from '../auth-token.service';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  it('attaches the authenticated user from the current account record', async () => {
    const tokenService = {
      verifyAccessToken: vi.fn().mockResolvedValue({
        sub: 1,
        email: 'stale@example.com',
        displayName: 'Stale Name',
        role: 'user',
      }),
    } as unknown as AuthTokenService;
    const repository = {
      findUserById: vi.fn().mockResolvedValue({
        id: 1,
        email: 'user@example.com',
        displayName: 'Admin User',
        role: 'admin',
      } as User),
    } as unknown as AuthRepository;
    const guard = new JwtAuthGuard(tokenService, repository);
    const request = {
      headers: { cookie: 'sf_access=access-token' },
    } as Request & { user?: unknown };

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    // Identity comes from the DB row, not the (possibly stale) token payload.
    expect(request.user).toEqual({
      id: 1,
      email: 'user@example.com',
      displayName: 'Admin User',
      role: 'admin',
    });
  });

  it('rejects a token whose account no longer exists (banned or deleted)', async () => {
    const tokenService = {
      verifyAccessToken: vi.fn().mockResolvedValue({ sub: 1, role: 'user' }),
    } as unknown as AuthTokenService;
    const repository = {
      findUserById: vi.fn().mockResolvedValue(null),
    } as unknown as AuthRepository;
    const guard = new JwtAuthGuard(tokenService, repository);
    const request = { headers: { cookie: 'sf_access=access-token' } } as Request;

    await expect(guard.canActivate(createContext(request))).rejects.toMatchObject({
      code: ErrorCode.UNAUTHENTICATED,
    });
  });

  it('rejects requests without an access token', async () => {
    const guard = new JwtAuthGuard(
      { verifyAccessToken: vi.fn() } as unknown as AuthTokenService,
      { findUserById: vi.fn() } as unknown as AuthRepository,
    );

    await expect(
      guard.canActivate(createContext({ headers: {} } as Request)),
    ).rejects.toMatchObject({
      code: ErrorCode.UNAUTHENTICATED,
    });
  });
});

function createContext(request: Request): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as ExecutionContext;
}
