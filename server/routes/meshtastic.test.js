// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import express from 'express';

const require = createRequire(import.meta.url);

function fakeMqtt() {
  const calls = [];
  return {
    calls,
    connect: vi.fn((broker, opts) => {
      const client = new EventEmitter();
      client.connected = false;
      client.subscribe = vi.fn();
      client.end = vi.fn();
      client.publish = vi.fn();
      calls.push({ broker, opts, client });
      return client;
    }),
  };
}

async function withServer({ hosted = false, writeKey = '', mqttLib } = {}, fn) {
  const prevHosted = process.env.OHC_HOSTED;
  process.env.OHC_HOSTED = hosted ? 'true' : '';
  delete require.cache[require.resolve('./meshtastic.js')];
  const routes = require('./meshtastic.js');

  const app = express();
  app.use(express.json());
  routes(app, {
    logDebug() {},
    logInfo() {},
    logWarn() {},
    logErrorOnce() {},
    writeLimiter: (_req, _res, next) => next(),
    requireWriteAuth: (_req, _res, next) => next(),
    ROOT_DIR: '/tmp',
    API_WRITE_KEY: writeKey,
    mqttLib,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevHosted === undefined) delete process.env.OHC_HOSTED;
    else process.env.OHC_HOSTED = prevHosted;
    delete require.cache[require.resolve('./meshtastic.js')];
  }
}

async function configure(base, body, { session = 'session01', auth } = {}) {
  const headers = { 'content-type': 'application/json', 'x-mesh-session': session };
  if (auth) headers.authorization = `Bearer ${auth}`;
  const res = await fetch(`${base}/api/meshtastic/configure`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ enabled: true, mode: 'mqtt', mqttTopic: 'msh/#', ...body }),
  });
  return { status: res.status, body: await res.json() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Meshtastic MQTT broker SSRF / protocol checks', () => {
  it('rejects non-mqtt protocols in self-hosted and hosted modes', async () => {
    for (const hosted of [false, true]) {
      const mqttLib = fakeMqtt();
      await withServer({ hosted, mqttLib }, async (base) => {
        const bad = await configure(base, { mqttBroker: 'http://example.com' });
        expect(bad.status).toBe(400);
        expect(bad.body.error).toMatch(/mqtt/i);
        expect(mqttLib.connect).not.toHaveBeenCalled();
      });
    }
  });

  it('rejects private/loopback brokers when API_WRITE_KEY is set and the caller is unauthenticated', async () => {
    const mqttLib = fakeMqtt();
    await withServer({ hosted: false, writeKey: 'secret-key', mqttLib }, async (base) => {
      for (const mqttBroker of ['mqtt://127.0.0.1:1883', 'mqtt://192.168.1.20:1883', 'mqtt://169.254.1.1:1883']) {
        const res = await configure(base, { mqttBroker });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/rejected/i);
      }
      expect(mqttLib.connect).not.toHaveBeenCalled();
    });
  });

  it('allows private/LAN brokers on self-hosted installs with valid write auth', async () => {
    const mqttLib = fakeMqtt();
    await withServer({ hosted: false, writeKey: 'secret-key', mqttLib }, async (base) => {
      const res = await configure(base, { mqttBroker: 'mqtt://192.168.1.20:1883' }, { auth: 'secret-key' });
      expect(res.status).toBe(200);
      expect(mqttLib.connect).toHaveBeenCalledTimes(1);
      expect(mqttLib.calls[0].opts.lookup).toEqual(expect.any(Function));
    });
  });

  it('allows private/LAN brokers on self-hosted installs when API_WRITE_KEY is unset', async () => {
    const mqttLib = fakeMqtt();
    await withServer({ hosted: false, writeKey: '', mqttLib }, async (base) => {
      const res = await configure(base, { mqttBroker: 'mqtt://10.0.0.5:1883' });
      expect(res.status).toBe(200);
      expect(mqttLib.connect).toHaveBeenCalledTimes(1);
    });
  });

  it('rejects private/loopback brokers when OHC_HOSTED=true even with write auth', async () => {
    const mqttLib = fakeMqtt();
    await withServer({ hosted: true, writeKey: 'secret-key', mqttLib }, async (base) => {
      const res = await configure(base, { mqttBroker: 'mqtt://127.0.0.1:1883' }, { auth: 'secret-key' });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/rejected/i);
      expect(mqttLib.connect).not.toHaveBeenCalled();
    });
  });

  it('pins resolvedIP on opts.lookup and opts.wsOptions with followRedirects disabled', async () => {
    const mqttLib = fakeMqtt();
    await withServer({ hosted: true, mqttLib }, async (base) => {
      const res = await configure(base, { mqttBroker: 'mqtts://8.8.8.8:8883' });
      expect(res.status).toBe(200);
      const { opts } = mqttLib.calls[0];
      expect(opts.lookup).toEqual(expect.any(Function));
      expect(opts.wsOptions).toMatchObject({ followRedirects: false });
      expect(opts.wsOptions.lookup).toBe(opts.lookup);
      expect(opts.servername).toBe('8.8.8.8');

      const pinned = await new Promise((resolve, reject) => {
        opts.lookup('mqtt.example', {}, (err, address, family) => {
          if (err) reject(err);
          else resolve({ address, family });
        });
      });
      expect(pinned).toEqual({ address: '8.8.8.8', family: 4 });
    });
  });
});
