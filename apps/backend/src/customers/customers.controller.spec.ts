import 'reflect-metadata';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ROLES_KEY } from '../auth/roles.decorator.js';
import { CustomersController } from './customers.controller.js';

describe('CustomersController', () => {
  it('rejects invalid customer status filters', () => {
    const controller = new CustomersController({ list: vi.fn() } as never);

    expect(() => controller.list(undefined, 'deleted')).toThrow(BadRequestException);
  });

  it('validates and trims customer fields before creating a customer', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'customer-1' });
    const controller = new CustomersController({ create } as never);

    await expect(controller.create({
      code: '  ACME  ',
      name: '  Acme Wholesale  ',
      email: ' sales@acme.example ',
      phone: ' 555-0100 ',
    }, { user: { role: 'ADMIN' } })).resolves.toEqual({ id: 'customer-1' });

    expect(create).toHaveBeenCalledWith({
      code: 'ACME',
      name: 'Acme Wholesale',
      email: 'sales@acme.example',
      phone: '555-0100',
    });
  });

  it('rejects invalid email and unsupported fields before writing', () => {
    const create = vi.fn();
    const controller = new CustomersController({ create } as never);

    expect(() => controller.create({ code: 'ACME', name: 'Acme', email: 'invalid' }, { user: { role: 'ADMIN' } }))
      .toThrow('email must be valid');
    expect(() => controller.create({ code: 'ACME', name: 'Acme', internalNote: 'unexpected' }, { user: { role: 'ADMIN' } }))
      .toThrow('Unsupported customer field');
    expect(create).not.toHaveBeenCalled();
  });

  it('prevents supervisors from changing customer active status', () => {
    const create = vi.fn();
    const update = vi.fn();
    const controller = new CustomersController({ create, update } as never);
    const supervisor = { user: { role: 'SUPERVISOR' } };

    expect(() => controller.create(
      { code: 'ACME', name: 'Acme', isActive: false },
      supervisor,
    )).toThrow(ForbiddenException);
    expect(() => controller.update(
      'customer-1',
      { isActive: true },
      supervisor,
    )).toThrow(ForbiddenException);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('restricts creation/update to existing customer editor roles and deactivation to managers', () => {
    const roles = (method: keyof CustomersController) =>
      Reflect.getMetadata(ROLES_KEY, CustomersController.prototype[method]);

    expect(roles('create')).toEqual(['ADMIN', 'MANAGER', 'SUPERVISOR']);
    expect(roles('update')).toEqual(['ADMIN', 'MANAGER', 'SUPERVISOR']);
    expect(roles('deactivate')).toEqual(['ADMIN', 'MANAGER']);
  });
});
