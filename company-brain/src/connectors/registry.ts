import type { Connector } from './interface.js';

export class ConnectorRegistry {
  private map = new Map<string, Connector>();

  register(connector: Connector): void {
    const name = connector.describe().name;
    if (this.map.has(name)) {
      throw new Error(`connector "${name}" already registered`);
    }
    this.map.set(name, connector);
  }

  get(name: string): Connector | undefined {
    return this.map.get(name);
  }

  list(): Connector[] {
    return [...this.map.values()];
  }
}
