import { describe, expect, it } from 'vitest';
import { authenticate } from '../src/ui/auth';

describe('authenticate', () => {
  it('accepts the admin demo account', () => {
    expect(authenticate('admin@infrashape.dev', 'admin-demo')).toEqual({
      email: 'admin@infrashape.dev',
      name: 'Admin demo',
      role: 'admin',
    });
  });

  it('accepts the viewer demo account with a different letter case', () => {
    expect(authenticate(' Viewer@InfraShape.dev ', 'viewer-demo')?.role).toBe('viewer');
  });

  it('rejects a wrong password', () => {
    expect(authenticate('admin@infrashape.dev', 'nope')).toBeNull();
  });
});
