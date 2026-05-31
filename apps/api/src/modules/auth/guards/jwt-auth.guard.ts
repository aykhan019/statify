import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { AppError, COOKIE_NAMES, ErrorCode } from '@statify/shared';
import type { Request } from 'express';
import { toAuthUser } from '../auth.mapper';
import { AuthRepository } from '../auth.repository';
import { AuthTokenService } from '../auth-token.service';
import type { RequestWithUser } from '../auth.types';
import { getCookie } from '../cookie.utils';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokenService: AuthTokenService,
    private readonly repository: AuthRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & RequestWithUser>();
    const accessToken = getCookie(request, COOKIE_NAMES.ACCESS);

    if (accessToken === undefined) {
      throw unauthenticatedError();
    }

    let userId: number;
    try {
      const payload = await this.tokenService.verifyAccessToken(accessToken);
      userId = payload.sub;
    } catch {
      throw unauthenticatedError();
    }

    // Re-check the account on every request so a banned, soft-deleted, or
    // role-changed user cannot keep acting on a still-valid access token
    // (findUserById filters out deletedAt/bannedAt rows).
    const user = await this.repository.findUserById(userId);
    if (user === null) {
      throw unauthenticatedError();
    }

    request.user = toAuthUser(user);

    return true;
  }
}

function unauthenticatedError(): AppError {
  return new AppError({
    code: ErrorCode.UNAUTHENTICATED,
    message: 'Authentication required',
    httpStatus: HttpStatus.UNAUTHORIZED,
  });
}
