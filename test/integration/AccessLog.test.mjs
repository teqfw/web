import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {once} from 'node:events';
import Container from '@teqfw/di';
import NamespaceRegistry from '@teqfw/di/node/registry/namespace';

test('real HTTP responses produce structured access records through the console writer', {timeout: 5000}, async (t) => {
    const calls = [];
    const originalInfo = console.info;
    const prefix = 'TeqFw_Web_Back_AccessLog: HTTP access ';
    console.info = (...args) => {
        if (typeof args[0] === 'string' && args[0].includes(prefix)) calls.push(args);
    };
    t.after(() => { console.info = originalInfo; });

    const registry = new NamespaceRegistry({fs, path, appRoot: path.resolve(import.meta.dirname, '../..')});
    const namespaces = (await registry.build()).map(({prefix, dirAbs, ext}) => ({prefix, target: dirAbs, defaultExt: ext}));
    const container = new Container({namespaces});
    container.enableTestMode();
    const loader = await container.get('TeqFw_Cfg_Loader$');
    const source = await container.get('TeqFw_Cfg_Source_Object$');
    await loader.load([source.create({})]);
    const factory = await container.get('TeqFw_Web_Back_Config_Runtime__Factory$');
    factory.configure({port: 0, accessLog: {enabled: true}});
    factory.freeze();
    const pipeline = await container.get('TeqFw_Web_Back_PipelineEngine$');
    const stage = await container.get('TeqFw_Web_Back_Enum_Stage$');
    pipeline.addHandler({getRegistrationInfo: () => ({name: 'access-test-routes', stage: stage.PROCESS}), handle: async (ctx) => {
        const res = /** @type {*} */ (ctx.response);
        const path = new URL(ctx.request.url, 'http://localhost').pathname;
        if (path === '/ok') {
            res.writeHead(200, {'content-type': 'text/plain'});
            res.end('hello');
            ctx.completed = true;
        } else if (path === '/redirect') {
            res.writeHead(302, 'Found', {'content-type': 'text/plain', location: '/ok'});
            res.end();
            ctx.completed = true;
        } else if (path === '/error') {
            throw new Error('test handler failure');
        } else if (path === '/stream') {
            res.writeHead(200, {'content-type': 'text/event-stream'});
            res.write('partial');
            ctx.completed = true;
        }
    }});
    const server = await container.get('TeqFw_Web_Back_Server$');
    t.after(async () => {
        console.info = originalInfo;
        await server.stop();
    });
    await server.start();
    const address = /** @type {import('node:net').AddressInfo} */ (server.getInstance().address());

    /** @param {string} resource */
    const get = async (resource) => {
        const request = http.get({host: '127.0.0.1', port: address.port, path: resource, headers: {
            'user-agent': 'integration-test-agent', referer: 'https://user:secret@example.test/from?token=secret',
        }});
        const [response] = /** @type {[import('node:http').IncomingMessage]} */ (await once(request, 'response'));
        response.resume();
        await once(response, 'end');
        return response;
    };
    await get('/ok?token=secret');
    await get('/redirect');
    await get('/missing');
    await get('/error');

    const streamingRequest = http.get({host: '127.0.0.1', port: address.port, path: '/stream'});
    const [streamingResponse] = /** @type {[import('node:http').IncomingMessage]} */ (await once(streamingRequest, 'response'));
    streamingResponse.on('error', () => {});
    await once(streamingResponse, 'data');
    streamingResponse.destroy();

    const deadline = performance.now() + 1000;
    while (calls.length < 5) {
        if (performance.now() > deadline) throw new Error(`Expected five access records, got ${calls.length}`);
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    const records = calls.map(args => {
        assert.equal(args.length, 1);
        assert.doesNotMatch(args[0], /[\r\n]/);
        return JSON.parse(args[0].slice(args[0].indexOf(prefix) + prefix.length));
    });
    assert.deepEqual(records.map(record => [record.path, record.status, record.outcome]), [
        ['/ok', 200, 'finished'], ['/redirect', 302, 'finished'], ['/missing', 404, 'finished'],
        ['/error', 500, 'finished'], ['/stream', 200, 'terminated'],
    ]);
    assert.equal(records[0].responseBodyBytes, 5);
    assert.equal(records[0].contentType, 'text/plain');
    assert.equal(records[1].contentType, 'text/plain');
    assert.equal(records[0].clientIp, '127.0.0.1');
    assert.equal(records[0].userAgent, 'integration-test-agent');
    assert.equal(records[0].referer, 'https://example.test/from');
    assert.match(records[0].timestamp, /Z$/);
    assert.ok(records[0].durationMs >= 0);
    assert.equal(records[4].responseBodyBytes, 7);
    assert.equal(records[4].contentType, 'text/event-stream');
    assert.equal(records[4].status, 200);
    assert.equal(records.filter(record => record.path === '/stream').length, 1);
});
