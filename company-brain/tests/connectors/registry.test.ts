import { describe, it, expect, beforeEach } from 'vitest';
import { ConnectorRegistry } from '../../src/connectors/registry.js';
import type { Connector } from '../../src/connectors/interface.js';

function stubConnector(name: string): Connector {
  return {
    describe: () => ({ name, authType: 'auto-detect', scopeQuestion: null }),
    init: async () => ({}),
    pull: async () => ({ facts: [] }),
  };
}

describe('ConnectorRegistry', () => {
  let registry: ConnectorRegistry;

  beforeEach(() => {
    registry = new ConnectorRegistry();
  });

  it('registers a connector and retrieves it by name', () => {
    const c = stubConnector('github');
    registry.register(c);
    expect(registry.get('github')).toBe(c);
  });

  it('returns undefined for unknown connector', () => {
    expect(registry.get('mystery')).toBeUndefined();
  });

  it('lists all registered connectors', () => {
    registry.register(stubConnector('github'));
    registry.register(stubConnector('sentry'));
    const names = registry.list().map((c) => c.describe().name).sort();
    expect(names).toEqual(['github', 'sentry']);
  });

  it('throws on duplicate registration', () => {
    registry.register(stubConnector('github'));
    expect(() => registry.register(stubConnector('github'))).toThrow(/already registered/);
  });
});
