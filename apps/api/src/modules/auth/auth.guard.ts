import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  createParamDecorator,
} from '@nestjs/common';
import { DomainException } from '../../common/errors/domain.exception.js';
import type { AuthenticatedActor, RequestWithContext } from '../../common/http/request-context.js';
import { AuthService } from './auth.service.js';

@Injectable()
export class RequireAuthGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithContext>();
    await this.authService.requireActor(req);
    return true;
  }
}

export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedActor => {
    const req = ctx.switchToHttp().getRequest<RequestWithContext>();
    if (!req.actor) {
      throw new DomainException(
        'AUTH_REQUIRED',
        'Chưa xác thực danh tính.',
        HttpStatus.UNAUTHORIZED,
      );
    }
    return req.actor;
  },
);
