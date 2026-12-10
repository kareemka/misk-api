import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

import { UserRole } from '../enums';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';

/** Route needs no access token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Route is restricted to the given roles. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

/** Payload stored in the access token and attached to `request.user`. */
export interface AuthUser {
  sub: string;
  role: UserRole;
  phone: string;
}

/** Injects the authenticated user (or one of its fields). */
export const CurrentUser = createParamDecorator(
  (field: keyof AuthUser | undefined, ctx: ExecutionContext) => {
    const user = ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
    return field ? user?.[field] : user;
  },
);
