// @vitest-environment node
import { describe, expect, it } from 'vitest';
import net from 'node:net';
import plugin, { buildJs8CallApiLine, buildJs8CallReplyLine, sendJs8CallMessage } from './js8call.js';

describe('JS8Call API free text (issue #1281)', () => {
  it('builds the JSON message JS8Call parses', () => {
    expect(JSON.parse(buildJs8CallApiLine('CQ DE KE9BPB', true))).toEqual({
      type: 'TX.SEND_MESSAGE',
      value: 'CQ DE KE9BPB',
      params: {},
    });
    expect(JSON.parse(buildJs8CallApiLine('draft', false)).type).toBe('TX.SET_TEXT');
    expect(JSON.parse(buildJs8CallReplyLine('KE9BPB SNR -10'))).toEqual({
      type: 'TX.SEND_MESSAGE',
      value: 'KE9BPB SNR -10',
      params: {},
    });
  });

  it('sends a newline-framed JSON line to the API port, not a WSJT-X packet', async () => {
    const received = await new Promise((resolve, reject) => {
      const server = net.createServer((socket) => {
        let buf = '';
        socket.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          if (buf.includes('\n')) {
            socket.end();
            server.close();
            resolve(buf);
          }
        });
      });
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        sendJs8CallMessage({ host: '127.0.0.1', port, transport: 'tcp' }, 'hello', true).catch(reject);
      });
      server.on('error', reject);
    });
    expect(received.endsWith('\n')).toBe(true);
    expect(JSON.parse(received.trim())).toMatchObject({ type: 'TX.SEND_MESSAGE', value: 'hello' });
  });

  it('registers transmit routes behind requireAuth', () => {
    const routes = {};
    const app = {
      get: (path) => {
        routes[path] = 'open';
      },
      post: (path, guard) => {
        routes[path] = guard === requireAuth ? 'auth' : 'open';
      },
    };
    function requireAuth(_req, _res, next) {
      next();
    }
    plugin.registerRoutes(app);
    plugin.registerAuthRoutes(app, requireAuth);
    expect(routes['/api/js8call/status']).toBe('open');
    expect(routes['/api/js8call/freetext']).toBe('auth');
    expect(routes['/api/js8call/halt']).toBe('auth');
  });

  it('sends a reply as TX.SEND_MESSAGE and keeps halt on the binary path', async () => {
    const received = await new Promise((resolve, reject) => {
      const server = net.createServer((socket) => {
        let buf = '';
        socket.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          if (buf.includes('\n')) {
            socket.end();
            server.close();
            resolve(buf);
          }
        });
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        plugin.create({ js8call: { apiHost: '127.0.0.1', apiPort: port, apiTransport: 'tcp' } }, {});
        const handlers = {};
        plugin.registerAuthRoutes(
          {
            post: (path, _guard, fn) => {
              handlers[path] = fn;
            },
          },
          (_req, _res, next) => next(),
        );
        const haltRes = {
          code: 200,
          body: null,
          status(code) {
            this.code = code;
            return this;
          },
          json(body) {
            this.body = body;
          },
        };
        Promise.resolve(handlers['/api/js8call/halt']({ body: {} }, haltRes))
          .then(async () => {
            if (haltRes.code !== 503) {
              throw new Error(`halt status ${haltRes.code}, expected 503 (binary path, no API peer)`);
            }
            const replyRes = {
              code: 200,
              body: null,
              status(code) {
                this.code = code;
                return this;
              },
              json(body) {
                this.body = body;
              },
            };
            await handlers['/api/js8call/reply']({ body: { message: 'KE9BPB SNR -10' } }, replyRes);
            if (replyRes.code !== 200)
              throw new Error(`reply status ${replyRes.code} ${JSON.stringify(replyRes.body)}`);
          })
          .catch(reject);
      });
    });
    expect(JSON.parse(received.trim())).toEqual({
      type: 'TX.SEND_MESSAGE',
      value: 'KE9BPB SNR -10',
      params: {},
    });
  });
});
