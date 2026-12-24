'use strict';
/**
 * JS8Call plugin — bidirectional control for JS8Call messaging software.
 *
 * Decodes arrive on the WSJT-X-compatible UDP port (default 2242). Transmit
 * does not: JS8Call's MessageClient ignores the binary FREE_TEXT packet
 * (disabled since 2018) and accepts JSON instead, with "Accept UDP/TCP
 * Requests" enabled under Settings → Reporting → API.
 *
 *   {"type":"TX.SEND_MESSAGE","value":"…","params":{}}
 *
 * Reply uses that same command. Official js8call/js8call main
 * (MainWindow::networkMessage) enqueues TX.SEND_MESSAGE and transmits it.
 * There is no REPLY type.
 *
 * Halt stays the WSJT-X binary packet. The official source lists
 * `// TODO: MAIN.HALT - Halt` and has no handler (checked main, 2026-12).
 * RIG.TX_HALT exists only in the JS8Call-improved fork, not in the tree
 * operators run from 2.2 through official main, so sending it would be a no-op.
 *
 * Config section: config.js8call
 *   enabled:       boolean  (default: false)
 *   udpPort:       number   (default: 2242)  inbound WSJT-X-compatible UDP
 *   bindAddress:   string   (default: '127.0.0.1')
 *   verbose:       boolean  (default: false)
 *   apiHost:       string   (default: '127.0.0.1')  JS8Call API
 *   apiPort:       number   (default: 2442)
 *   apiTransport:  string   'tcp' (default) or 'udp'
 *
 * API endpoints:
 *   GET  /api/js8call/status
 *   POST /api/js8call/reply        JSON TX.SEND_MESSAGE (API token, when set)
 *   POST /api/js8call/halt         WSJT-X HALT_TX — official API has no halt
 *   POST /api/js8call/freetext     JSON TX.SEND_MESSAGE / TX.SET_TEXT
 *   POST /api/js8call/highlight
 */

const net = require('net');
const dgram = require('dgram');
const { createDigitalModePlugin } = require('./digital-mode-base');

/** One JSON object the official API parses. `params` is required in both directions. */
function buildJs8CallApiMessage(type, value, params = {}) {
  return JSON.stringify({ type, value: value == null ? '' : String(value), params });
}

/** Free-text line. `sendNow === false` loads the box (TX.SET_TEXT) only. */
function buildJs8CallApiLine(text, sendNow) {
  const type = sendNow === false ? 'TX.SET_TEXT' : 'TX.SEND_MESSAGE';
  return buildJs8CallApiMessage(type, text);
}

/** Reply text. Stock JS8Call transmits TX.SEND_MESSAGE; it has no REPLY type. */
function buildJs8CallReplyLine(message) {
  return buildJs8CallApiMessage('TX.SEND_MESSAGE', message);
}

/**
 * Deliver one API message. TCP is newline-framed; UDP is a single datagram.
 * Resolves true, or rejects when the API isn't listening.
 */
function sendJs8CallApi({ host = '127.0.0.1', port = 2442, transport = 'tcp' } = {}, line) {
  const destPort = Number(port) || 2442;
  const destHost = host || '127.0.0.1';
  if (String(transport).toLowerCase() === 'udp') {
    return new Promise((resolve, reject) => {
      const sock = dgram.createSocket('udp4');
      sock.send(Buffer.from(line), destPort, destHost, (err) => {
        sock.close();
        if (err) reject(err);
        else resolve(true);
      });
    });
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(true);
    };
    const socket = net.connect({ host: destHost, port: destPort }, () => {
      socket.end(`${line}\n`);
    });
    socket.setTimeout(2000, () => {
      socket.destroy();
      done(new Error(`JS8Call API timed out at ${destHost}:${destPort}`));
    });
    socket.on('error', (err) => {
      socket.destroy();
      done(err);
    });
    socket.on('close', () => done());
  });
}

function apiTarget(cfg) {
  return {
    host: cfg.apiHost || '127.0.0.1',
    port: cfg.apiPort || 2442,
    transport: cfg.apiTransport || 'tcp',
  };
}

function sendJs8CallMessage(target, text, sendNow) {
  return sendJs8CallApi(target, buildJs8CallApiLine(text, sendNow));
}

function sendFreeText(cfg, text, sendNow) {
  return sendJs8CallApi(apiTarget(cfg), buildJs8CallApiLine(text, sendNow));
}

function sendReply(cfg, body) {
  return sendJs8CallApi(apiTarget(cfg), buildJs8CallReplyLine(body?.message || ''));
}

module.exports = createDigitalModePlugin({
  id: 'js8call',
  name: 'JS8Call',
  configKey: 'js8call',
  defaultPort: 2242,
  tag: 'JS8Call',
  sendFreeText,
  sendReply,
});

module.exports.buildJs8CallApiLine = buildJs8CallApiLine;
module.exports.buildJs8CallReplyLine = buildJs8CallReplyLine;
module.exports.sendJs8CallMessage = sendJs8CallMessage;
module.exports.sendJs8CallApi = sendJs8CallApi;
