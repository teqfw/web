import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'node:http';
import * as http2 from 'node:http2';
import {once} from 'node:events';
import Server from '../../../src/Back/Server.mjs';

function make({accessLog = undefined, handleRequest = undefined, onAccess = undefined} = {}) {
    const controller = new AbortController();
    const lifecycle = {shutdownSignal: controller.signal};
    const config = {host: '127.0.0.1', port: 0, type: 'http', shutdownTimeout: 30, ...(accessLog ? {accessLog} : {})};
    const server = new Server({http, http2, config: /** @type {*} */ (config),
        logger: /** @type {*} */ ({forSource: (source) => source === 'TeqFw_Web_Back_AccessLog' ? {info: onAccess ?? (() => {})} : {info() {}, error() {}, warn() {}}}),
        pipelineEngine: /** @type {*} */ ({lockHandlers() {}, handleRequest: handleRequest ?? (() => {})}),
        SERVER_TYPE: /** @type {*} */ ({HTTP: 'http', HTTP2: 'http2', HTTPS: 'https'}), lifecycle: {beginShutdown: () => controller.abort()}});
    return {server, lifecycle};
}

test('access log records a safe structured completion record', async (t) => {
    /** @type {any[]} */ const records = [];
    const {server} = make({accessLog: {enabled: true, clientIp: () => 'client-pseudonym'},
        handleRequest: (_req, res) => { res.writeHead(201, {'content-type': 'text/plain'}); res.end('hello'); },
        onAccess: (_message, data) => records.push(data)});
    t.after(() => server.stop());
    await server.start();
    const address = /** @type {import('node:net').AddressInfo} */ (server.getInstance().address());
    const request = http.get({host: '127.0.0.1', port: address.port, path: '/page?token=secret', headers: {
        'user-agent': 'test-agent', referer: 'https://user:password@example.test/from?token=secret#fragment',
    }});
    const [response] = /** @type {[import('node:http').IncomingMessage]} */ (await once(request, 'response'));
    response.resume();
    await once(response, 'end');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(records.length, 1);
    assert.deepEqual(records[0], {
        event: 'http.access', timestamp: records[0].timestamp, clientIp: 'client-pseudonym', method: 'GET', path: '/page', status: 201,
        userAgent: 'test-agent', referer: 'https://example.test/from', contentType: 'text/plain', responseBodyBytes: 5,
        durationMs: records[0].durationMs, outcome: 'finished',
    });
    assert.match(records[0].timestamp, /Z$/);
    assert.ok(records[0].durationMs >= 0);
});

test('access log marks a disconnected streaming response as terminated once', async (t) => {
    /** @type {any[]} */ const records = [];
    const {server} = make({accessLog: {enabled: true},
        handleRequest: (_req, res) => { res.writeHead(200, {'content-type': 'text/plain'}); res.write('partial'); },
        onAccess: (_message, data) => records.push(data)});
    t.after(() => server.stop());
    await server.start();
    const address = /** @type {import('node:net').AddressInfo} */ (server.getInstance().address());
    const request = http.get({host: '127.0.0.1', port: address.port, headers: {'x-forwarded-for': '203.0.113.99'}});
    const [response] = /** @type {[import('node:http').IncomingMessage]} */ (await once(request, 'response'));
    response.on('error', () => {});
    response.destroy();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(records.length, 1);
    assert.equal(records[0].clientIp, '127.0.0.1');
    assert.equal(records[0].status, 200);
    assert.equal(records[0].responseBodyBytes, 7);
    assert.equal(records[0].outcome, 'terminated');
});

test('stopping before start announces shutdown and prevents start', async () => {
    const {server, lifecycle} = make();
    await server.stop();
    assert.equal(lifecycle.shutdownSignal.aborted, true);
    await server.stop();
    await assert.rejects(server.start(), /once/);
});

test('awaits readiness, rejects a second start and shares stop', async () => {
    const {server, lifecycle} = make();
    await server.start();
    assert.equal(server.getInstance()?.listening, true);
    await assert.rejects(server.start(), /once/);
    assert.equal(lifecycle.shutdownSignal.aborted, false);
    await Promise.all([server.stop(), server.stop()]);
    assert.equal(lifecycle.shutdownSignal.aborted, true);
    await assert.rejects(server.start(), /once/);
});

test('stop racing startup cancels readiness without leaving a listener', async () => {
    const {server, lifecycle} = make();
    const starting = server.start();
    const stopping = server.stop();
    await assert.rejects(starting, /cancelled/);
    await stopping;
    assert.equal(lifecycle.shutdownSignal.aborted, true);
    assert.equal(server.getInstance(), undefined);
});

test('bind failure rejects start and activates the lifecycle signal', async () => {
    const occupied = http.createServer();
    await new Promise(resolve => occupied.listen(0, '127.0.0.1', () => resolve(undefined)));
    const address = /** @type {import('node:net').AddressInfo} */ (occupied.address());
    const {server, lifecycle} = make();
    try {
        await assert.rejects(server.start(/** @type {*} */ ({port: address.port})), /EADDRINUSE/);
        assert.equal(lifecycle.shutdownSignal.aborted, true);
        await server.stop();
        await assert.rejects(server.start(), /once/);
    } finally {
        await new Promise(resolve => occupied.close(resolve));
    }
});

test('secure transport receives TLS values from a configuration facade', async () => {
    const controller = new AbortController();
    let options;
    const facade = new Proxy({}, {get: (_target, key) => ({key: 'test-key', cert: 'test-cert', ca: 'test-ca'})[/** @type {'key'|'cert'|'ca'} */ (key)]});
    const fakeHttp2 = /** @type {*} */ ({createSecureServer: (/** @type {*} */ params) => { options = params; throw new Error('captured'); }});
    const server = new Server({http, http2: fakeHttp2, config: /** @type {*} */ ({host: '127.0.0.1', port: 0, type: 'https', tls: facade}),
        logger: /** @type {*} */ ({forSource: () => ({info() {}, error() {}, warn() {}})}),
        pipelineEngine: /** @type {*} */ ({lockHandlers() {}, handleRequest() {}}),
        SERVER_TYPE: /** @type {*} */ ({HTTP: 'http', HTTP2: 'http2', HTTPS: 'https'}), lifecycle: {beginShutdown: () => controller.abort()}});
    await assert.rejects(server.start(), /captured/);
    assert.deepEqual(options, {key: 'test-key', cert: 'test-cert', ca: 'test-ca', allowHTTP1: true});
});

test('close failure is retained across concurrent and later stop calls', async () => {
    const {EventEmitter} = await import('node:events');
    const native = /** @type {*} */ (new EventEmitter());
    native.listen = () => queueMicrotask(() => native.emit('listening'));
    let attempts = 0;
    native.close = (/** @type {(err: Error) => void} */ callback) => { attempts++; queueMicrotask(() => callback(new Error('close failed'))); };
    const transport = /** @type {*} */ ({createServer: () => native});
    const controller = new AbortController();
    const server = new Server({http: transport, http2, config: /** @type {*} */ ({port: 0, type: 'http', shutdownTimeout: 10}),
        logger: /** @type {*} */ ({forSource: () => ({info() {}, error() {}, warn() {}})}),
        pipelineEngine: /** @type {*} */ ({lockHandlers() {}, handleRequest() {}}),
        SERVER_TYPE: /** @type {*} */ ({HTTP: 'http', HTTP2: 'http2', HTTPS: 'https'}), lifecycle: {beginShutdown: () => controller.abort()}});
    await server.start();
    const first = server.stop();
    const second = server.stop();
    assert.equal(first, second);
    await assert.rejects(first, /close failed/);
    await assert.rejects(server.stop(), /close failed/);
    assert.equal(attempts, 1);
});

test('request admission stops before shutdown listeners run', async () => {
    const {EventEmitter} = await import('node:events');
    const native = /** @type {*} */ (new EventEmitter());
    native.listen = () => queueMicrotask(() => native.emit('listening'));
    /** @type {(() => void)|undefined} */
    let finishClose;
    native.close = (/** @type {() => void} */ cb) => { finishClose = cb; };
    let handled = 0;
    let status = 0;
    const response = {writeHead: (/** @type {number} */ value) => { status = value; }, end() {}};
    const server = new Server({http: /** @type {*} */ ({createServer: () => native}), http2,
        config: /** @type {*} */ ({port: 0, type: 'http', shutdownTimeout: 500}),
        logger: /** @type {*} */ ({forSource: () => ({info() {}, error() {}, warn() {}})}),
        pipelineEngine: /** @type {*} */ ({lockHandlers() {}, handleRequest() { handled++; }}),
        SERVER_TYPE: /** @type {*} */ ({HTTP: 'http', HTTP2: 'http2', HTTPS: 'https'}),
        lifecycle: {beginShutdown: () => native.emit('request', {}, response)}});
    await server.start();
    const stopping = server.stop();
    assert.equal(status, 503);
    assert.equal(handled, 0);
    finishClose?.();
    await stopping;
});
