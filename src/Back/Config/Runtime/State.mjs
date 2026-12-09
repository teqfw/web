// @ts-check

/**
 * @namespace TeqFw_Web_Back_Config_Runtime_State
 * @description Container-local runtime configuration transaction.
 */

const tlsFields = ['ca', 'cert', 'key'];
/** @param {unknown} input @returns {{enabled: boolean, clientIp?: (request: import('node:http').IncomingMessage) => string|undefined}} */
function accessLogValues(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid access log configuration');
    const p = /** @type {Record<string, unknown>} */ (input);
    for (const key of Object.keys(p)) if (key !== 'enabled' && key !== 'clientIp') throw new TypeError(`Invalid access log field ${key}`);
    if (p.enabled !== undefined && typeof p.enabled !== 'boolean') throw new TypeError('Invalid access log enabled: expected a boolean');
    if (p.clientIp !== undefined && typeof p.clientIp !== 'function') throw new TypeError('Invalid access log clientIp: expected a function');
    const clientIp = p.clientIp ? /** @type {(request: import('node:http').IncomingMessage) => string|undefined} */ (p.clientIp) : undefined;
    return Object.freeze({enabled: p.enabled ?? true, ...(clientIp ? {clientIp} : {})});
}
/**
 * @param {unknown} value
 * @param {string} name
 * @returns {string}
 */
function string(value, name) {
    if (typeof value !== 'string' || !value.length) throw new TypeError(`Invalid ${name}: expected a non-empty string`);
    return value;
}
/**
 * @param {unknown} value
 * @param {string} name
 * @param {number} max
 * @returns {number}
 */
function integer(value, name, max) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\s*\d+\s*$/.test(value))) throw new TypeError(`Invalid ${name}: expected an integer`);
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > max) throw new RangeError(`Invalid ${name}: out of range`);
    return n;
}
/**
 * @param {unknown} value
 * @param {string} name
 * @returns {string}
 */
function tlsString(value, name) {
    if (typeof value !== 'string') throw new TypeError(`Invalid ${name}: expected a string`);
    return value;
}
/**
 * @param {unknown} input
 * @returns {Record<string, any>}
 */
function tlsValues(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid TLS configuration');
    /** @type {Record<string, any>} */
    const result = {};
    for (const [key, value] of Object.entries(input)) {
        if (!tlsFields.includes(key)) throw new TypeError(`Invalid TLS field ${key}`);
        if (value !== undefined) result[key] = tlsString(value, `TLS ${key}`);
    }
    return result;
}
/**
 * @param {unknown} input
 * @returns {Record<string, any>}
 */
function runtimeValues(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid runtime configuration');
    const p = /** @type {Record<string, unknown>} */ (input);
    /** @type {Record<string, any>} */
    const result = {};
    for (const [key, value] of Object.entries(p)) {
        if (value === undefined) continue;
        if (key === 'host') result[key] = string(value, key);
        else if (key === 'port') result[key] = integer(value, key, 65535);
        else if (key === 'shutdownTimeout') result[key] = integer(value, key, 2147483647);
        else if (key === 'type') {
            const type = string(value, key).toLowerCase();
            if (!['http', 'http2', 'https'].includes(type)) throw new TypeError('Invalid server type');
            result[key] = type;
        } else if (key === 'tls') result[key] = tlsValues(value);
        else if (key === 'accessLog') result[key] = accessLogValues(value);
        else throw new TypeError(`Invalid runtime field ${key}`);
    }
    return result;
}

const transportNames = new Set(['http', 'http2', 'https']);
const reservedOptions = new Set(['allowHTTP1', 'key', 'cert', 'ca', 'pfx', 'passphrase', 'secureContext', 'SNICallback', 'ALPNProtocols', 'ALPNCallback']);

/**
 * Copy the supported native option graph without preserving mutable references.
 * Functions retain their identity and remain owned by the application.
 * @param {any} value
 * @param {any} path
 * @returns {any}
 */
function copyOption(value, path = new Set()) {
    if (value === null || typeof value !== 'object') return value;
    if (Buffer.isBuffer(value)) return Buffer.from(value);
    if (path.has(value)) throw new TypeError('Cyclic transport option');
    const proto = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) throw new TypeError('Unsupported transport option object');
    if (Object.getOwnPropertySymbols(value).length) throw new TypeError('Symbol transport option keys are unsupported');
    path.add(value);
    const result = Array.isArray(value) ? [] : {};
    for (const key of Object.getOwnPropertyNames(value)) {
        if (Array.isArray(value) && key === 'length') continue;
        const desc = Object.getOwnPropertyDescriptor(value, key);
        if (!desc || !('value' in desc)) throw new TypeError('Transport option accessors are unsupported');
        if (!desc.enumerable) continue;
        Object.defineProperty(result, key, {value: copyOption(desc.value, path), enumerable: true, writable: true, configurable: true});
    }
    if (Array.isArray(value)) /** @type {any[]} */ (result).length = value.length;
    path.delete(value);
    return result;
}

/**
 * @param {unknown} input
 * @returns {Record<string, Record<string, any>>}
 */
function transportValues(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid transport options');
    const copied = copyOption(input, new Set());
    for (const [name, set] of Object.entries(copied)) {
        if (!transportNames.has(name)) throw new TypeError(`Unknown transport option set: ${name}`);
        if (!set || typeof set !== 'object' || Array.isArray(set) || Buffer.isBuffer(set)) throw new TypeError(`Invalid transport option set: ${name}`);
        for (const key of Object.keys(set)) {
            if (reservedOptions.has(key)) throw new TypeError(`Reserved transport option: ${key}`);
            if (set[key] === undefined) delete set[key];
        }
    }
    return copied;
}

/** One draft and publication transaction per DI container. */
export default class State {
    /**
     * @param {object} deps
     * @param {TeqFw_Cfg_Reader} deps.reader
     */
    constructor({reader}) {
        /** @type {Record<string, any>} */
        let draft = {};
        /** @type {Record<string, any>} */
        let tls = {};
        /** @type {Record<string, Record<string, any>>} */
        let transport = {};
        /** @type {Record<string, any>|undefined} */
        let published;
        /** @type {Record<string, any>|undefined} */
        let publishedTls;
        /** @param {boolean} nested @returns {object} */
        const facade = (nested) => new Proxy({}, {
            get(_target, prop) {
                if (prop === 'then' || typeof prop === 'symbol') return undefined;
                if (!published) throw new Error('Runtime configuration is not initialized.');
                const result = /** @type {Record<string, any>} */ (nested ? publishedTls : published)[prop];
                return !nested && prop === 'transport' ? copyOption(result, new Set()) : result;
            },
            set() { throw new Error('Runtime configuration is immutable.'); },
            deleteProperty() { throw new Error('Runtime configuration is immutable.'); },
        });
        this.runtime = /** @type {TeqFw_Web_Back_Config_Runtime} */ (facade(false));
        this.tls = /** @type {TeqFw_Web_Back_Config_Runtime_Tls} */ (facade(true));
        /** @returns {void} */
        const ensureDraft = () => { if (published) throw new Error('Runtime configuration is frozen.'); };
        /** @param {unknown} [values] @returns {void} */
        this.configure = (values = {}) => {
            ensureDraft();
            const parsed = /** @type {Record<string, any>} */ (runtimeValues(values));
            for (const [key, value] of Object.entries(parsed)) {
                if (key === 'tls') { for (const [k, v] of Object.entries(value)) if (tls[k] === undefined) tls[k] = v; }
                else if (draft[key] === undefined) draft[key] = value;
            }
        };
        /** @param {TeqFw_Web_Back_Config_Runtime_TransportOptions} [values] @returns {void} */
        this.configureTransport = (values = {}) => {
            ensureDraft();
            const parsed = transportValues(values);
            for (const [name, set] of Object.entries(parsed)) {
                transport[name] ??= {};
                for (const [key, value] of Object.entries(set)) {
                    if (!Object.hasOwn(transport[name], key)) Object.defineProperty(transport[name], key, {value, enumerable: true, writable: true, configurable: true});
                }
            }
        };
        /** @returns {void} */
        this.reset = () => { ensureDraft(); draft = {}; tls = {}; transport = {}; };
        /** @returns {TeqFw_Web_Back_Config_Runtime} */
        this.freeze = () => {
            if (published) return this.runtime;
            const values = /** @type {Record<string, any>} */ (reader.get('TEQFW_WEB'));
            const candidate = {...draft};
            const selectedTls = {...tls};
            for (const [field, key] of [['host', 'HOST'], ['port', 'PORT'], ['type', 'TYPE'], ['shutdownTimeout', 'SHUTDOWN_TIMEOUT'], ['accessLog', 'ACCESS_LOG']]) {
                if (candidate[field] === undefined && values[key] !== undefined) {
                    const value = field === 'accessLog' && typeof values[key] === 'boolean' ? {enabled: values[key]} : values[key];
                    Object.assign(candidate, runtimeValues({[field]: value}));
                }
            }
            if (candidate.accessLog === undefined) candidate.accessLog = Object.freeze({enabled: false});
            if (tlsFields.some(key => selectedTls[key] === undefined) && values.TLS !== undefined) {
                const raw = values.TLS;
                if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('Invalid TLS configuration');
                for (const key of Object.keys(raw)) if (!tlsFields.includes(key)) throw new TypeError(`Invalid TLS field ${key}`);
                for (const key of tlsFields) if (selectedTls[key] === undefined && raw[key] !== undefined) selectedTls[key] = tlsString(raw[key], `TLS ${key}`);
            }
            for (const key of tlsFields) if (selectedTls[key] === undefined && values[`TLS_${key.toUpperCase()}`] !== undefined) selectedTls[key] = tlsString(values[`TLS_${key.toUpperCase()}`], `TLS ${key}`);
            candidate.host ??= '127.0.0.1';
            candidate.port ??= 3000;
            candidate.type ??= 'http';
            candidate.shutdownTimeout ??= 5000;
            if (candidate.type === 'https' && (!selectedTls.key || !selectedTls.cert)) throw new Error('TLS key and certificate are required for HTTPS');
            publishedTls = Object.freeze(selectedTls);
            candidate.tls = this.tls;
            candidate.transport = copyOption(transport, new Set());
            published = Object.freeze(candidate);
            return this.runtime;
        };
    }
}
export const __deps__ = Object.freeze({default: {reader: 'TeqFw_Cfg_Reader$'}});
