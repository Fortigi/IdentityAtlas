// createMcpServer: what a client sees when it connects (serverInfo on initialize).
// Connects a real MCP client over the SDK's in-memory transport, so the version
// asserted is the one the protocol actually sends, not an internal field.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../db/connection.js');

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer, FALLBACK_VERSION } from './server.js';

async function serverVersionFor(options) {
  const server = createMcpServer({ user: { permissions: new Set() } }, { tools: [], ...options });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 't', version: '1' });
  await client.connect(clientSide);
  const version = client.getServerVersion()?.version;
  await client.close();
  return version;
}

describe('createMcpServer serverInfo.version', () => {
  it('reports the build version when there is one', async () => {
    expect(await serverVersionFor({ version: '6.3.20261215.1200' })).toBe('6.3.20261215.1200');
  });

  // A build without MODULE_VERSION resolves its version to null; a default
  // parameter only catches undefined, and MCP clients reject a null version.
  it.each([[null], [undefined], ['']])('falls back to %j -> FALLBACK_VERSION', async (version) => {
    expect(FALLBACK_VERSION).toBe('0.0.0');
    expect(await serverVersionFor({ version })).toBe('0.0.0');
  });
});
