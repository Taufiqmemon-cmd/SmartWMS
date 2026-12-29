import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'smartwms_roles';
export const READ_ONLY_POST_KEY = 'smartwms_read_only_post';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
export const ReadOnlyPost = () => SetMetadata(READ_ONLY_POST_KEY, true);
