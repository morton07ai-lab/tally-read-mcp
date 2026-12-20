import { createServer as httpServer } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './server.js';
const host = process.env.HOST ?? '127.0.0.1', port = Number(process.env.PORT ?? 3001), token = process.env.MCP_BEARER_TOKEN;
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !token)
    throw new Error('MCP_BEARER_TOKEN is required for a non-loopback bind');
httpServer(async (req, res) => { if (req.url !== '/mcp') {
    res.writeHead(404).end();
    return;
} if (token && req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(401).end();
    return;
} if (req.headers.origin) {
    res.writeHead(403).end('Browser origins are not accepted');
    return;
} const server = createServer(); const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); res.on('close', () => { void transport.close(); void server.close(); }); try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
}
catch {
    if (!res.headersSent)
        res.writeHead(500).end('MCP transport error');
} }).listen(port, host, () => console.error(`Tally read MCP listening on ${host}:${port}/mcp`));
